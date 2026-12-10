# Changelog

## 0.3.0 (2026-12-10)

- `reflex mcp`: stdio MCP server with `reflex_route`, `reflex_check`, `reflex_compile` and `reflex_report`.
- Routing knows your repo's stack, read from marker files such as `package.json`, `pyproject.toml`, `go.mod` and `Cargo.toml`. Skills for other stacks rank lower, so `cpp-testing` no longer wins in a Node repo.
- Common shorthand matches the words skills use: "PR" finds review skills, "failing" finds debugging skills, "login" finds auth skills. "spring boot" matches `springboot`.
- Stemmer fixes: "spring" stays "spring", and "debugging" matches "debug". "build" now counts as a search word.
- `npm run eval` scores routing on 30 prompts. On held-out prompts against a real ~400-skill install, top-1 accuracy went from 14/20 to 17/20.

## 0.2.0 (2026-12-02)

First public release.
