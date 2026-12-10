// Routing eval: top-1 accuracy on test/fixtures/route-eval.json. Run: node scripts/route-eval.mjs
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { compile } from '../src/compile.js';
import { route } from '../src/route.js';

export function evaluate() {
  const { skills, cases } = JSON.parse(fs.readFileSync(new URL('../test/fixtures/route-eval.json', import.meta.url), 'utf8'));
  const index = compile(skills.map(([id, description]) => ({
    id, name: id.split(':').pop(), plugin: id.includes(':') ? id.split(':')[0] : null,
    description, file: '/nonexistent', bodyChars: 100, reflex: null,
  })));
  const rows = cases.map((c) => {
    const got = route(index, c.prompt, { stacks: c.stack })[0]?.id ?? null;
    const ok = c.expect.length ? c.expect.includes(got) : got === null;
    return { ...c, got, ok };
  });
  return { rows, hits: rows.filter((r) => r.ok).length, total: rows.length };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { rows, hits, total } = evaluate();
  for (const r of rows) console.log(`${r.ok ? 'ok  ' : 'MISS'} [${r.stack}] ${r.prompt.padEnd(48)} -> ${r.got ?? '(none)'}${r.ok ? '' : `   want ${r.expect.join(' | ') || '(none)'}`}`);
  console.log(`\n${hits}/${total} correct`);
}
