import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const BIN = path.resolve(new URL('../dist/reflex.mjs', import.meta.url).pathname);

test('reflex mcp: initialize, tools/list, reflex_route and reflex_compile over stdio', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'reflex-mcp-home-'));
  fs.mkdirSync(path.join(home, '.claude', 'skills', 'rate-limit'), { recursive: true });
  fs.writeFileSync(path.join(home, '.claude', 'skills', 'rate-limit', 'SKILL.md'),
    '---\nname: rate-limit\ndescription: Add rate limiting to API endpoints with a sliding window limiter.\n---\nUse a sliding window.');
  const msgs = [
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '0' } } },
    { jsonrpc: '2.0', method: 'notifications/initialized' },
    { jsonrpc: '2.0', id: 2, method: 'tools/list' },
    { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'reflex_compile', arguments: { cwd: home } } },
    { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'reflex_route', arguments: { prompt: 'add rate limiting to the api endpoints', explain: true } } },
    { jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'reflex_route', arguments: {} } },
  ];
  const r = spawnSync(process.execPath, [BIN, 'mcp'], {
    input: msgs.map((m) => JSON.stringify(m)).join('\n') + '\n',
    env: { ...process.env, HOME: home, REFLEX_HOME: path.join(home, '.reflex') },
    cwd: home, encoding: 'utf8', timeout: 20000,
  });
  const out = r.stdout.trim().split('\n').map((l) => JSON.parse(l));
  const byId = Object.fromEntries(out.map((m) => [m.id, m]));
  assert.equal(byId[1].result.serverInfo.name, 'reflexes');
  assert.deepEqual(byId[2].result.tools.map((t) => t.name), ['reflex_route', 'reflex_check', 'reflex_compile', 'reflex_report']);
  assert.equal(byId[3].result.structuredContent.skills, 1);
  assert.equal(byId[4].result.structuredContent.scores[0].id, 'rate-limit');
  assert.equal(byId[5].result.isError, true);
});
