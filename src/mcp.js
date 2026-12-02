// MCP server (stdio, newline-delimited JSON-RPC 2.0) so any MCP client — Claude Code, Codex,
// Cursor, Windsurf, Zed — can route prompts to installed skills and run validated checks.
// Start with: reflex mcp
//
// Every tool is read-only except reflex_compile, which rewrites ~/.reflex/index.json (the same
// file `reflex compile` writes). Nothing here edits settings, hooks or project files.
import path from 'node:path';
import readline from 'node:readline';
import { scoreAll, route } from './route.js';
import { checkFile } from './checks.js';
import { report } from './report.js';
import { loadIndex, readLog, indexPath } from './state.js';

const PROTOCOL = '2025-06-18';
const str = { type: 'string' };
const num = { type: 'number' };

export const tools = [
  {
    name: 'reflex_route',
    description: 'Rank installed agent skills (SKILL.md files from ~/.claude, ~/.agents, ~/.codex and the repo) against a task prompt with deterministic BM25, using zero model tokens. Returns the skills worth loading before you start, with their SKILL.md path. Call this at the start of a task.',
    inputSchema: {
      type: 'object',
      properties: {
        prompt: { type: 'string', description: 'The task or user request to route.' },
        top: { ...num, description: 'Maximum skills to surface (default 3).' },
        explain: { type: 'boolean', description: 'Also return the top 10 raw scores and matched terms.' },
      },
      required: ['prompt'],
    },
  },
  {
    name: 'reflex_check',
    description: 'Run validated AST/regex skill checks on files you just edited. Each check has proven it fires on a bad example and stays silent on a good one. Returns findings; error severity means fix before committing.',
    inputSchema: {
      type: 'object',
      properties: {
        files: { type: 'array', items: str, description: 'File paths to check (relative to cwd or absolute).' },
        cwd: str,
      },
      required: ['files'],
    },
  },
  {
    name: 'reflex_compile',
    description: 'Rescan installed skills and plugins and rebuild the routing index (~/.reflex/index.json). Use after installing or editing skills.',
    inputSchema: { type: 'object', properties: { cwd: str } },
  },
  {
    name: 'reflex_report',
    description: 'Show which skills were surfaced, used after surfacing, forgotten, or used unprompted across recorded sessions.',
    inputSchema: { type: 'object', properties: { top: num } },
  },
];

const summarize = (r) => ({
  id: r.id,
  score: Number(r.score.toFixed(2)),
  matched: r.matched,
  explicit: r.explicit,
  description: r.entry.description ?? null,
  file: r.entry.file ?? null,
});

// deps.compile(cwd) rebuilds and saves the index; injected so this module stays free of CLI side effects.
export function createHandlers({ compile }) {
  const index = (cwd) => loadIndex() || compile(cwd);
  return {
    reflex_route({ prompt, top = 3, explain = false } = {}) {
      if (typeof prompt !== 'string' || !prompt.trim()) throw new Error('prompt must be a non-empty string');
      const idx = index(process.cwd());
      const out = { skills: route(idx, prompt, { top: Number(top) || 3 }).map(summarize), indexed: idx.count };
      if (explain) out.scores = scoreAll(idx, prompt).slice(0, 10).map(summarize);
      return out;
    },
    reflex_check({ files, cwd = process.cwd() } = {}) {
      if (!Array.isArray(files) || !files.length || files.some((f) => typeof f !== 'string')) throw new Error('files must be a non-empty array of paths');
      const idx = index(cwd);
      const findings = files.flatMap((f) => checkFile(idx.checks || [], path.resolve(cwd, f)));
      return { findings, errors: findings.filter((f) => f.severity === 'error').length, checksLoaded: (idx.checks || []).length };
    },
    reflex_compile({ cwd = process.cwd() } = {}) {
      const idx = compile(cwd);
      return { skills: idx.count, checks: (idx.checks || []).length, checksRejected: idx.checksRejected ?? 0, index: indexPath() };
    },
    reflex_report({ top = 25 } = {}) {
      const { totals, rows } = report(readLog());
      return { totals, rows: rows.slice(0, Number(top) || 25) };
    },
  };
}

export function handle(msg, { handlers, version }) {
  const { id, method, params = {} } = msg ?? {};
  const reply = (result) => ({ jsonrpc: '2.0', id, result });
  const fail = (code, message) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });
  switch (method) {
    case 'initialize':
      return reply({
        protocolVersion: params.protocolVersion || PROTOCOL,
        capabilities: { tools: {} },
        serverInfo: { name: 'reflexes', version },
        instructions: 'Call reflex_route with the user request before starting a task and read the SKILL.md files it returns. Call reflex_check on files you edited before committing.',
      });
    case 'notifications/initialized':
    case 'notifications/cancelled':
      return null;
    case 'ping':
      return reply({});
    case 'tools/list':
      return reply({ tools });
    case 'tools/call': {
      if (!Object.hasOwn(handlers, params.name)) return fail(-32602, `unknown tool: ${params.name}`);
      try {
        const out = handlers[params.name](params.arguments ?? {});
        return reply({ content: [{ type: 'text', text: JSON.stringify(out, null, 2) }], structuredContent: out });
      } catch (e) {
        return reply({ content: [{ type: 'text', text: String(e.message) }], isError: true });
      }
    }
    default:
      return id === undefined ? null : fail(-32601, `method not found: ${method}`);
  }
}

export function serve({ compile, version }, input = process.stdin, output = process.stdout) {
  const handlers = createHandlers({ compile });
  const rl = readline.createInterface({ input });
  rl.on('line', (line) => {
    if (!line.trim()) return;
    let msg;
    try { msg = JSON.parse(line); } catch {
      output.write(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'parse error' } }) + '\n');
      return;
    }
    const res = handle(msg, { handlers, version });
    if (res) output.write(JSON.stringify(res) + '\n');
  });
}
