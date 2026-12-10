import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { stem } from '../src/text.js';
import { detectStacks, skillStacks } from '../src/stack.js';
import { evaluate } from '../scripts/route-eval.mjs';

test('stemmer keeps short -ing words and undoubles consonants', () => {
  assert.equal(stem('spring'), 'spring');
  assert.equal(stem('string'), 'string');
  assert.equal(stem('debugging'), 'debug');
  assert.equal(stem('testing'), 'test');
  assert.equal(stem('failing'), 'fail');
});

test('stack detection reads repo marker files', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'reflex-stack-'));
  fs.writeFileSync(path.join(dir, 'package.json'), '{}');
  fs.writeFileSync(path.join(dir, 'pyproject.toml'), '');
  assert.deepEqual(detectStacks(dir).sort(), ['node', 'python']);
  assert.deepEqual(skillStacks(['cpp', 'test']), ['cpp']);
  assert.deepEqual(skillStacks(['react', 'performance']), []);
});

test('routing eval: no regression below the recorded hit rate, and no false positives', () => {
  const { rows, hits, total } = evaluate();
  assert.ok(hits >= 24, `route eval ${hits}/${total}, expected >= 24`);
  const wrong = rows.filter((r) => !r.ok && r.got !== null);
  assert.deepEqual(wrong.map((r) => `${r.prompt} -> ${r.got}`), [], 'misses should surface nothing, not a wrong skill');
});
