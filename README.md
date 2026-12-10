# Reflexes (`@reflexes/cli`)

**Skills are what an agent knows. Reflexes are when it acts on them—without having to remember.**

[![npm](https://img.shields.io/npm/v/@reflexes/cli.svg)](https://www.npmjs.com/package/@reflexes/cli) [![downloads](https://img.shields.io/npm/dw/@reflexes/cli.svg)](https://www.npmjs.com/package/@reflexes/cli)
[![License: Apache-2.0](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](./LICENSE)
[![Node >= 20](https://img.shields.io/badge/node-%3E%3D20-brightgreen.svg)](./package.json)

When you install 30+ `SKILL.md` files across `~/.agents/skills`, `~/.claude/skills`, and `~/.codex/skills`, each skill becomes a single-line hint competing for model attention. Long sessions and `/compact` push them out of context entirely.

`@reflexes/cli` moves skill triggering out of model memory and into deterministic **0-token BM25 hooks**, **example-proven AST checks**, and **pre-commit gates**.

![reflex route ranks installed SKILL.md files against a prompt with BM25 and picks stripe-webhooks for a webhook task and gsap-scrolltrigger for a scroll task.](docs/assets/route.gif)

---

## Install & Initialize

```sh
# Install into the current repository (writes self-contained .reflex/bin/reflex.mjs + merges .claude/settings.json hooks)
npx @reflexes/cli init

# Or install globally
npm install -g @reflexes/cli
reflex --version
```

Because `reflex init` copies a self-contained `.reflex/bin/reflex.mjs` router into your repository, teammates who pull the repo get working hooks immediately with zero global install step.

---

## MCP Server (`reflex mcp`)

Expose skill routing and validated checks to any MCP client (Claude Code, Codex, Cursor, Windsurf, Zed, Claude Desktop) over stdio:

```sh
# Claude Code
claude mcp add reflexes -- npx -y @reflexes/cli mcp
```

Or add to `.mcp.json` / `mcp.json`:

```json
{
  "mcpServers": {
    "reflexes": {
      "command": "npx",
      "args": ["-y", "@reflexes/cli", "mcp"]
    }
  }
}
```

| Tool | Description |
|---|---|
| `reflex_route` | Rank installed `SKILL.md` files against a task prompt with deterministic BM25 (0 model tokens) |
| `reflex_check` | Run example-proven AST/regex skill checks on edited files |
| `reflex_compile` | Rescan installed skills and plugins and rebuild `~/.reflex/index.json` |
| `reflex_report` | Show surfaced, used, forgotten, and organic skill usage across sessions |

---

## Quick Walkthrough

```sh
# 1. Index installed skills across ~/.claude, ~/.agents, ~/.codex, project folders, and Claude plugins
reflex compile

# 2. Inspect which skills surface for any prompt (with BM25 term breakdown)
reflex route "build a ScrollTrigger pinned section with GSAP" --explain

# 3. Validate that every AST/regex check fires on examples.bad and stays silent on examples.good
reflex checks validate

# 4. Check edited files against skill rules (exits 1 on error-severity findings)
reflex check src/app/page.tsx

# 5. Measure surfaced vs used vs forgotten skills across sessions
reflex report
```

Example `reflex route --explain` output:

```text
 16.27  gsap-god  [gsap, scrolltrigger]
 14.94  gsap-scrolltrigger-storytelling  [gsap, scrolltrigger, pin, section]
 11.82  cinematic-scroll-storytelling  [scrolltrigger, section]
---
-> gsap-god  (16.27)
-> gsap-scrolltrigger-storytelling  (14.94)
-> cinematic-scroll-storytelling  (11.82)
```

### Routing quality

Routing knows your repo's stack: in a Node repo, `cpp-testing` or `springboot-verification` rank below skills for your stack. When no skill clearly fits, nothing surfaces. Picking a wrong skill is treated as worse than picking none.

`npm run eval` scores top-1 routing on 30 prompts over a mixed-ecosystem skill set (`test/fixtures/route-eval.json`). Current: 24/30, and every miss surfaces nothing rather than a wrong skill. The test suite fails if that drops.

---

## Trigger Levels

Add an optional `reflex:` block directly to any `SKILL.md` frontmatter—or keep skills unmodified and let `reflex compile` infer `route` triggers automatically:

| Level | Behavior |
|---|---|
| `off` | Never surfaced by Reflexes |
| `route` | Default for inferred skills. Surfaced when BM25 ranks it top-k for the user's prompt |
| `nudge` | Surfaced whenever any `when` trigger (`prompt`, `files`, `commands`, `events`) matches, subject to `cooldown` |
| `require` | Like `nudge`, plus blocks `require_before` commands (e.g. `^git commit` or `@stop`) until the skill has been used in the session |
| `always` | Injected at session start and automatically re-injected after `/compact` or `/clear` |

### `SKILL.md` Frontmatter Example

```yaml
---
name: stripe-webhooks
description: Verify Stripe webhook signatures before parsing event payloads.
reflex:
  level: require
  when:
    prompt: [stripe, webhook, signature]
    files: ["**/webhooks/**/*.ts", "**/api/stripe/**"]
  require_before: ["^git commit"]
  inject: summary         # summary | full (for skills <= 6,000 chars)
  cooldown: 8             # turns before re-surfacing
---
```

### Cross-Skill Project Rules (`reflexes/*.yaml`)

```yaml
- id: verify-before-ship
  skill: verification-before-completion
  level: require
  require_before: ["^git (commit|push)", "@stop"]
  message: Run verification before committing or finishing the session.
```

---

## Example-Proven Code Checks (`after_edit` + CI)

Prose rules in `SKILL.md` can be compiled into deterministic `ast-grep` or regex checks in `checks/*.yaml`. Reflexes enforces a strict invariant at compile time: **a check is loaded into the index if and only if it fires on `examples.bad` and produces zero matches on `examples.good`.**

```yaml
skill: ecc:react-performance
checks:
  - id: barrel-import-lodash
    language: tsx
    severity: warn
    message: Import specific subpaths (lodash/debounce) instead of the entire lodash barrel.
    rule:
      pattern: "import $X from 'lodash'"
    examples:
      bad: "import _ from 'lodash';"
      good: "import debounce from 'lodash/debounce';"
```

Generate validated checks automatically from any installed skill:

```sh
reflex checks generate ecc:react-performance
```

---

## Documentation

- [CLI Reference](./docs/CLI.md) — every command, flag, exit code, and environment variable
- [Architecture & Hook Protocol](./docs/ARCHITECTURE.md) — BM25 scoring, multi-harness discovery, cooldown state, and hook safety
- [Reflexes Specification](./SPEC.md) — formal event, trigger, and precedence spec
- [Security Policy](./SECURITY.md) — threat boundaries and fail-open hook guarantees

## Related Tools

- **[exoskill](https://github.com/Ship-gate/exoskill)** — Repo-installed `.abilities/` contracts with mutation-proven behavior verification
- **[@jargonaut/volition](https://github.com/Ship-gate/volition)** — Pre-tool agent firewall, test-tamper guard, and Ed25519 mandate receipts
- **[@islx/crux](https://github.com/Ship-gate/crux)** — Silent-Decision X-Ray, 0-conflict semantic merge guard, and Behavioral PR Receipts
- **[jargonaut](https://github.com/Ship-gate/jargonaut-cli)** — Governed multi-agent worktree orchestrator & worktree storage care

## License

[Apache-2.0](./LICENSE)
