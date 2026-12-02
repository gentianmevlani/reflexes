import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { scanSkills } from '../src/scan.js';

const PKG_DIR = path.resolve(new URL('..', import.meta.url).pathname);
const DIST_BIN = path.join(PKG_DIR, 'dist', 'reflex.mjs');

test('scanSkills discovers .agents/skills and .codex/skills alongside .claude/skills', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'reflex-home-'));
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'reflex-cwd-'));
  fs.mkdirSync(path.join(home, '.agents', 'skills', 'gsap-scroll'), { recursive: true });
  fs.writeFileSync(
    path.join(home, '.agents', 'skills', 'gsap-scroll', 'SKILL.md'),
    '---\nname: gsap-scroll\ndescription: Smooth ScrollTrigger timelines.\n---\nUse GSAP.',
  );
  fs.mkdirSync(path.join(cwd, '.codex', 'skills', 'sql-safety'), { recursive: true });
  fs.writeFileSync(
    path.join(cwd, '.codex', 'skills', 'sql-safety', 'SKILL.md'),
    '---\nname: sql-safety\ndescription: Parameterized SQL queries.\n---\nNever interpolate.',
  );
  const found = scanSkills({ home, cwd });
  assert.deepEqual(found.map((s) => s.id).sort(), ['gsap-scroll', 'sql-safety']);
});

test('bundled dist/reflex.mjs supports --version, --help, route, and idempotent init', () => {
  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'reflex-cli-home-'));
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'reflex-cli-repo-'));
  const env = { ...process.env, HOME: tmpHome, REFLEX_HOME: path.join(tmpHome, '.reflex') };

  fs.mkdirSync(path.join(repo, '.agents', 'skills', 'stripe-webhooks'), { recursive: true });
  fs.writeFileSync(
    path.join(repo, '.agents', 'skills', 'stripe-webhooks', 'SKILL.md'),
    '---\nname: stripe-webhooks\ndescription: Verify Stripe webhook signatures before parsing events.\n---\nAlways check Stripe-Signature.',
  );

  const ver = execFileSync(process.execPath, [DIST_BIN, '--version'], { cwd: repo, env, encoding: 'utf8' }).trim();
  const pkgVer = JSON.parse(fs.readFileSync(path.join(PKG_DIR, 'package.json'), 'utf8')).version;
  assert.equal(ver, pkgVer);

  const help = execFileSync(process.execPath, [DIST_BIN, '--help'], { cwd: repo, env, encoding: 'utf8' });
  assert.match(help, /reflex init/);
  assert.match(help, /reflex route/);

  // Dry run writes nothing
  execFileSync(process.execPath, [DIST_BIN, 'init', '--dry-run'], { cwd: repo, env, encoding: 'utf8' });
  assert.equal(fs.existsSync(path.join(repo, '.claude', 'settings.json')), false);

  // First init writes .reflex/bin/reflex.mjs and .claude/settings.json
  execFileSync(process.execPath, [DIST_BIN, 'init'], { cwd: repo, env, encoding: 'utf8' });
  assert.equal(fs.existsSync(path.join(repo, '.reflex', 'bin', 'reflex.mjs')), true);
  const settings1 = JSON.parse(fs.readFileSync(path.join(repo, '.claude', 'settings.json'), 'utf8'));
  assert.equal(settings1.hooks.UserPromptSubmit.length, 1);

  // Second init is idempotent (does not duplicate hooks)
  execFileSync(process.execPath, [DIST_BIN, 'init'], { cwd: repo, env, encoding: 'utf8' });
  const settings2 = JSON.parse(fs.readFileSync(path.join(repo, '.claude', 'settings.json'), 'utf8'));
  assert.equal(settings2.hooks.UserPromptSubmit.length, 1);

  // Route finds the project .agents/skills entry via the copied repo binary
  const routed = execFileSync(
    process.execPath,
    [path.join(repo, '.reflex', 'bin', 'reflex.mjs'), 'route', 'verify stripe webhook signatures', '--explain'],
    { cwd: repo, env, encoding: 'utf8' },
  );
  assert.match(routed, /stripe-webhooks/);
});
