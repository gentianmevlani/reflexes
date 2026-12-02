# Architecture

## Design Constraints

1. **Zero model calls inside hooks**: Hook execution happens on every prompt, edit, and shell command. Reflexes uses pre-compiled BM25 document frequencies so hook invocations finish in `< 5 ms` with zero network I/O and zero token spend during routing.
2. **Fail-open hook safety**: If `~/.reflex/index.json` is missing, stale, or unreadable, `reflex hook` recompiles quietly on `SessionStart` or returns empty output (`exit 0`). It never crashes the host agent.
3. **Self-verifying static checks**: No generated or hand-written AST check is trusted unless `runCheck(check, examples.bad).length > 0` and `runCheck(check, examples.good).length === 0`.

## Pipeline

```text
SKILL.md + reflexes/*.yaml + checks/*.yaml
                 │
                 ▼  (reflex compile)
       ~/.reflex/index.json
       ├─ BM25 df + weighted tokens (name ×3, keywords ×2, description ×1)
       ├─ Inferred file/command/event hints
       └─ Validated AST & regex checks
                 │
                 ▼  (reflex hook claude-code)
   Harness Event ─► Engine (src/engine.js) ─► Session State (~/.reflex/sessions/<id>.json)
                        ├─ surface / inline context
                        ├─ PreToolUse Bash gate (require_before)
                        ├─ PostToolUse Edit AST check findings
                        └─ Stop gate (@stop after edits)
```

## Session Lifecycle & Compaction Recovery

- **`SessionStart`**: Recompiles the index automatically if any watched skill directory (`~/.claude/skills`, `~/.agents/skills`, `~/.codex/skills`, or project skill folders) has a newer `mtime` than `compiledAt`. If `source` is `compact` or `clear`, `session.used` is cleared so `always` and `route` skills can resurface cleanly into the compacted context window.
- **`UserPromptSubmit`**: Increments `session.turn`, computes top-10 candidate IDs (used to rank downstream `after_edit` and `command_failed` nudges), and surfaces top-k `route` matches not currently on cooldown.
- **`PreToolUse` (`Skill` | `Bash`)**: Records `Skill` usage (`session.used[id] = turn`) and blocks `Bash` commands matching an unsatisfied `level: require` skill's `require_before` regexes.
- **`PostToolUse` (`Edit` | `Write` | `MultiEdit` | `Bash`)**: Surfaces file-matched or failure-matched skills and runs applicable AST/regex checks on edited files, deduplicating each `file|check|snippet` tuple per session.
- **`Stop` / `SubagentStop`**: When `session.edited` is true and `stop_hook_active` is false, blocks completion if any `level: require` skill with `@stop` in `require_before` has not been used yet.
