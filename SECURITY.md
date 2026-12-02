# Security Policy

## Scope & Guarantees

- **Offline Hook Execution**: `reflex hook`, `reflex compile`, `reflex route`, and `reflex check` make zero network requests and invoke zero external LLMs. (`reflex checks generate` invokes local `claude -p` explicitly when run by a developer.)
- **Non-Destructive Configuration**: `reflex install` never writes files; `reflex init` merges only Reflexes hook entries into `.claude/settings.json` (or `~/.claude/settings.json` with `--global`) and rejects malformed JSON rather than overwriting it.
- **Local State**: Session logs and compiled indexes are stored locally under `$REFLEX_HOME` (`~/.reflex` by default).

## Reporting a Vulnerability

Please report security issues via GitHub Security Advisories on [Ship-gate/reflexes](https://github.com/Ship-gate/reflexes/security) rather than opening a public issue.
