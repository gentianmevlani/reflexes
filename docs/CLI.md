# CLI Reference (`@reflexes/cli`)

Binaries: `reflex` and `reflexes` (identical entrypoints).

## Commands

### `reflex init [--global] [--dry-run] [--cwd <dir>]`
Installs a self-contained router binary and merges Claude Code lifecycle hooks non-destructively.

- **Project mode (default)**: Writes `.reflex/bin/reflex.mjs`, copies validated starter checks to `.reflex/checks/`, merges hooks into `.claude/settings.json`, and builds the skill index.
- **`--global`**: Writes `~/.reflex/bin/reflex.mjs` and merges hooks into `~/.claude/settings.json`.
- **`--dry-run`**: Prints planned paths and hook JSON without writing any files.
- **Idempotency**: Re-running `reflex init` replaces existing Reflexes hook entries in-place without duplicating groups or modifying unrelated settings.

### `reflex compile [--cwd <dir>]`
Scans all discovered skill directories, standalone `reflexes/*.yaml` rule files, `~/.reflex/overrides.yaml`, and example-validated check files, then writes `~/.reflex/index.json`.

Skill directories scanned (first match per skill ID wins):
1. `~/.claude/skills/<name>/SKILL.md`
2. `<cwd>/.claude/skills/<name>/SKILL.md`
3. `<cwd>/.agents/skills/<name>/SKILL.md`
4. `<cwd>/.codex/skills/<name>/SKILL.md`
5. `<cwd>/.agent/skills/<name>/SKILL.md`
6. `~/.agents/skills/<name>/SKILL.md`
7. `~/.codex/skills/<name>/SKILL.md`
8. `~/.gemini/config/skills/<name>/SKILL.md`
9. Enabled Claude Code plugins from `~/.claude/plugins/installed_plugins.json`

### `reflex route "<prompt>" [--explain] [--top <N>]`
Scores the compiled index against `<prompt>` using BM25 (`k1 = 1.5`, `b = 0.75`) and prints surfaced skills.
- `--explain`: Prints the top 10 scored candidates alongside matched tokens and explicit name hits.
- `--top <N>`: Maximum number of skills to surface (default `3`).

### `reflex check <files...>`
Runs all validated AST (`@ast-grep/napi`) and regex checks matching each file's glob.
- Exits `0` when no `error`-severity findings occur (`info` and `warn` are printed without failing CI).
- Exits `1` when one or more `error`-severity findings match.

### `reflex checks validate`
Validates every check YAML file across shipped, user (`~/.reflex/checks`), project (`.reflex/checks`, `reflexes/checks`), and installed `.abilities/*/checks` directories. Exits `1` if any check fails its own `examples.bad` / `examples.good` self-test.

### `reflex checks generate <skill-id> [--out <dir>] [--model <name>]`
Uses `claude -p` once at author time (never inside hooks) to extract AST checks from `<skill-id>`'s prose rules, running up to 2 repair rounds and keeping **only** checks that pass `validateCheck`.

### `reflex report [--top <N>]`
Aggregates `~/.reflex/log.jsonl` across sessions and prints per-skill counts:
- `surfaced`: Times Reflexes suggested or injected the skill
- `used`: Times the agent loaded the skill after Reflexes surfaced it
- `forgotten`: Times surfaced without being loaded in that session
- `organic`: Times loaded by the agent without prior surfacing
- `gated`: Times a `require_before` gate blocked a command or `@stop`

### `reflex mcp`
Starts the Model Context Protocol (MCP) server over stdio (newline-delimited JSON-RPC 2.0) exposing `reflex_route`, `reflex_check`, `reflex_compile`, and `reflex_report`.

### `reflex install`
Prints the raw Claude Code `hooks` JSON block to `stdout` without touching any file on disk.

### `reflex hook [claude-code]`
Hook entrypoint invoked by the agent harness. Reads hook event JSON on `stdin` and writes decision/context JSON on `stdout`. Always exits `0` on unexpected errors so a broken index or malformed payload never interrupts an active coding session.

## Environment Variables

| Variable | Default | Purpose |
|---|---|---|
| `REFLEX_HOME` | `~/.reflex` | Directory storing `index.json`, `sessions/`, `checks/`, `overrides.yaml`, and `log.jsonl` |
| `REFLEX_DEBUG` | unset | When set, writes unexpected hook errors to `stderr` |
