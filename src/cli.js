#!/usr/bin/env node
// reflex — deterministic BM25 skill router & pre-commit gate for AI coding agents.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';
import { scanSkills, scanRuleFiles } from './scan.js';
import { compile } from './compile.js';
import { scoreAll, route } from './route.js';
import { report } from './report.js';
import { loadIndex, saveIndex, loadSession, saveSession, readLog, reflexHome, indexPath } from './state.js';
import * as claudeCode from './adapters/claude-code.js';
import { loadCheckFiles, validateCheck, checkFile, formatFindings } from './checks.js';
import { generateChecks, writeCheckFile } from './generate.js';
import { serve } from './mcp.js';

const VERSION = '0.3.0';
const SELF_FILE = fileURLToPath(import.meta.url);
const PKG_ROOT = path.resolve(path.dirname(SELF_FILE), '..');

const [cmd, ...args] = process.argv.slice(2);
const flag = (name, def) => {
  const i = args.indexOf(`--${name}`);
  if (i < 0) return def;
  const v = args[i + 1];
  return v === undefined || v.startsWith('--') ? true : v;
};

function checkDirs(cwd) {
  let installs = [];
  try { installs = fs.readdirSync(path.join(cwd, '.abilities')).map((d) => path.join(cwd, '.abilities', d, 'checks')); } catch {}
  return [
    path.join(PKG_ROOT, 'checks'),
    path.join(reflexHome(), 'checks'),
    path.join(cwd, '.reflex', 'checks'),
    path.join(cwd, 'reflexes', 'checks'),
    path.join(cwd, '.claude', 'reflexes', 'checks'),
    ...installs,
  ];
}

function doCompile({ quiet = false, cwd = process.cwd(), home = os.homedir() } = {}) {
  const t0 = performance.now();
  const skills = scanSkills({ cwd, home });
  const rules = scanRuleFiles({ cwd, home, reflexHome: reflexHome() });
  let overrides = {};
  try { overrides = YAML.parse(fs.readFileSync(path.join(reflexHome(), 'overrides.yaml'), 'utf8')) || {}; } catch {}
  const index = compile(skills, rules, { overrides });
  index.cwd = cwd;
  const allChecks = loadCheckFiles(checkDirs(cwd));
  index.checks = allChecks.filter((c) => validateCheck(c).ok);
  index.checksRejected = allChecks.length - index.checks.length;
  saveIndex(index);
  if (!quiet) {
    const by = (k) => index.entries.reduce((m, e) => ((m[e[k]] = (m[e[k]] || 0) + 1), m), {});
    console.log(`compiled ${index.count} skills (${rules.length} rule files) in ${(performance.now() - t0).toFixed(0)}ms -> ${indexPath()}`);
    console.log('  by level: ', JSON.stringify(by('level')));
    console.log('  by source:', JSON.stringify(by('source')));
    console.log(`  checks:    ${index.checks.length} loaded, ${index.checksRejected} rejected (failed their examples)`);
  }
  return index;
}

// Recompile when plugins or skill directories changed since the index was built.
function isStale(index, cwd = process.cwd(), home = os.homedir()) {
  if (!index) return true;
  const built = Date.parse(index.compiledAt);
  const watched = [
    path.join(home, '.claude', 'plugins', 'installed_plugins.json'),
    path.join(home, '.claude', 'skills'),
    path.join(home, '.agents', 'skills'),
    path.join(home, '.codex', 'skills'),
    path.join(cwd, '.claude', 'skills'),
    path.join(cwd, '.agents', 'skills'),
    path.join(cwd, '.codex', 'skills'),
  ];
  for (const p of watched) {
    try { if (fs.statSync(p).mtimeMs > built) return true; } catch {}
  }
  return false;
}

function mergeHooksConfig(existing, incoming, markerSubstring = 'hook claude-code') {
  const out = { ...(existing && typeof existing === 'object' ? existing : {}) };
  const hooks = { ...(out.hooks && typeof out.hooks === 'object' ? out.hooks : {}) };
  for (const [eventName, groups] of Object.entries(incoming.hooks)) {
    const prevGroups = Array.isArray(hooks[eventName]) ? hooks[eventName] : [];
    const cleaned = prevGroups
      .map((g) => {
        if (!g || !Array.isArray(g.hooks)) return g;
        const kept = g.hooks.filter((h) => !String(h?.command || '').includes(markerSubstring) || !String(h?.command || '').includes('reflex'));
        return kept.length ? { ...g, hooks: kept } : null;
      })
      .filter(Boolean);
    hooks[eventName] = [...cleaned, ...groups];
  }
  out.hooks = hooks;
  return out;
}

function doInit({ cwd = process.cwd(), home = os.homedir(), isGlobal = false, dryRun = false } = {}) {
  const targetBin = isGlobal
    ? path.join(reflexHome(), 'bin', 'reflex.mjs')
    : path.join(cwd, '.reflex', 'bin', 'reflex.mjs');
  const settingsFile = isGlobal
    ? path.join(home, '.claude', 'settings.json')
    : path.join(cwd, '.claude', 'settings.json');
  const commandStr = isGlobal
    ? `node "${targetBin}" hook claude-code`
    : 'node ".reflex/bin/reflex.mjs" hook claude-code';
  const incoming = claudeCode.hooksConfig(commandStr);

  let currentSettings = {};
  if (fs.existsSync(settingsFile)) {
    const raw = fs.readFileSync(settingsFile, 'utf8').trim();
    if (raw) {
      try {
        currentSettings = JSON.parse(raw);
      } catch (err) {
        throw new Error(`Cannot merge hooks into invalid JSON at ${settingsFile}: ${err.message}`);
      }
    }
  }
  const merged = mergeHooksConfig(currentSettings, incoming);

  // Resolve bundled binary (dist/reflex.mjs if available, otherwise current file).
  const bundledCandidate = path.join(PKG_ROOT, 'dist', 'reflex.mjs');
  const binSource = fs.existsSync(bundledCandidate) ? bundledCandidate : SELF_FILE;

  if (dryRun) {
    console.log(`[dry-run] Would copy self-contained router -> ${targetBin}`);
    console.log(`[dry-run] Would merge Reflexes hooks -> ${settingsFile}`);
    console.log(JSON.stringify(incoming, null, 2));
    return;
  }

  fs.mkdirSync(path.dirname(targetBin), { recursive: true });
  fs.copyFileSync(binSource, targetBin);
  fs.chmodSync(targetBin, 0o755);

  // Copy shipped validated checks alongside .reflex/checks so repo hooks work with zero external install.
  const shippedChecksDir = path.join(PKG_ROOT, 'checks');
  const targetChecksDir = isGlobal ? path.join(reflexHome(), 'checks') : path.join(cwd, '.reflex', 'checks');
  if (fs.existsSync(shippedChecksDir)) {
    fs.mkdirSync(targetChecksDir, { recursive: true });
    for (const f of fs.readdirSync(shippedChecksDir)) {
      if (!/\.ya?ml$/.test(f)) continue;
      const dest = path.join(targetChecksDir, f);
      if (!fs.existsSync(dest)) fs.copyFileSync(path.join(shippedChecksDir, f), dest);
    }
  }

  fs.mkdirSync(path.dirname(settingsFile), { recursive: true });
  fs.writeFileSync(settingsFile, JSON.stringify(merged, null, 2) + '\n');

  const index = doCompile({ quiet: true, cwd, home });
  console.log(`Initialized Reflexes (${isGlobal ? 'global' : 'project'}):`);
  console.log(`  router:   ${targetBin}`);
  console.log(`  settings: ${settingsFile}`);
  console.log(`  indexed:  ${index.count} skills, ${index.checks.length} validated checks -> ${indexPath()}`);
}

async function readStdin() {
  const chunks = [];
  for await (const c of process.stdin) chunks.push(c);
  return Buffer.concat(chunks).toString('utf8');
}

function printHelp() {
  console.log(`reflex v${VERSION} — deterministic BM25 skill router & pre-commit gate (0 model tokens)

Usage:
  reflex init [--global] [--dry-run]    Install self-contained router + merge Claude Code hooks
  reflex compile [--cwd <dir>]          Scan ~/.claude, ~/.agents, ~/.codex + repo skills -> ~/.reflex/index.json
  reflex route "<prompt>" [--explain]   Show which skills surface for a prompt [--top N]
  reflex check <files...>               Run validated AST/regex skill checks (exits 1 on error findings)
  reflex checks validate                Verify every check fires on examples.bad and stays silent on examples.good
  reflex checks generate <skill-id>     Compile prose SKILL.md rules into example-proven checks [--out dir]
  reflex report [--top N]               Measure surfaced vs used vs forgotten skills across sessions
  reflex mcp                            Start the MCP server over stdio (route, check, compile, report)
  reflex install                        Print raw Claude Code hook JSON to stdout (never edits files)
  reflex hook claude-code               Hook entrypoint (reads hook event JSON on stdin)
  reflex --version | --help`);
}

async function main() {
  if (cmd === '--version' || cmd === '-v' || cmd === '-V' || cmd === 'version') {
    console.log(VERSION);
    return;
  }
  if (!cmd || cmd === '--help' || cmd === '-h' || cmd === 'help') {
    printHelp();
    return;
  }

  switch (cmd) {
    case 'init':
      doInit({
        cwd: flag('cwd', process.cwd()),
        isGlobal: Boolean(flag('global', false)),
        dryRun: Boolean(flag('dry-run', false)),
      });
      break;

    case 'compile':
      doCompile({ cwd: flag('cwd', process.cwd()) });
      break;

    case 'route': {
      const prompt = args.filter((a) => !a.startsWith('--')).join(' ');
      const index = loadIndex() || doCompile({ quiet: true });
      if (flag('explain')) {
        for (const r of scoreAll(index, prompt).slice(0, 10)) {
          console.log(`${r.score.toFixed(2).padStart(6)}  ${r.id}  [${r.matched.join(', ')}]${r.explicit ? ' explicit' : ''}`);
        }
        console.log('---');
      }
      const picked = route(index, prompt, { top: Number(flag('top', 3)) });
      if (!picked.length) console.log('(no skill surfaced)');
      for (const r of picked) console.log(`-> ${r.id}  (${r.score.toFixed(2)})`);
      break;
    }

    case 'hook': {
      // Must never break the agent: any error -> no output, exit 0.
      try {
        const adapter = flag('harness', args[0] && !args[0].startsWith('--') ? args[0] : 'claude-code');
        if (adapter !== 'claude-code') return;
        const input = JSON.parse((await readStdin()) || '{}');
        let index = loadIndex();
        if (input.hook_event_name === 'SessionStart' && isStale(index, input.cwd || process.cwd())) {
          index = doCompile({ quiet: true, cwd: input.cwd || process.cwd() });
        }
        if (!index) index = doCompile({ quiet: true, cwd: input.cwd || process.cwd() });
        const session = loadSession(input.session_id || 'default');
        const out = claudeCode.run(index, session, input);
        saveSession(session);
        if (out) process.stdout.write(JSON.stringify(out));
      } catch (e) {
        if (process.env.REFLEX_DEBUG) console.error(e);
      }
      break;
    }

    case 'check': {
      const index = loadIndex() || doCompile({ quiet: true });
      const files = args.filter((a) => !a.startsWith('--'));
      if (!files.length) {
        console.error('Usage: reflex check <files...>');
        process.exitCode = 1;
        break;
      }
      const findings = files.flatMap((f) => checkFile(index.checks || [], path.resolve(f)));
      console.log(formatFindings(findings, { max: 200 }) || 'no findings');
      if (findings.some((f) => f.severity === 'error')) process.exitCode = 1;
      break;
    }

    case 'checks': {
      const sub = args[0];
      if (sub === 'validate') {
        let bad = 0;
        const loaded = loadCheckFiles(checkDirs(process.cwd()));
        if (!loaded.length) {
          console.log('(no check files found)');
          break;
        }
        for (const c of loaded) {
          const v = validateCheck(c);
          if (!v.ok) bad++;
          console.log(`${v.ok ? 'ok  ' : 'FAIL'}  ${c.skill} / ${c.id}${v.ok ? '' : '  — ' + v.reason}`);
        }
        if (bad) process.exitCode = 1;
      } else if (sub === 'generate') {
        const index = loadIndex() || doCompile({ quiet: true });
        const skill = index.entries.find((e) => e.id === args[1]);
        if (!skill) { console.error(`unknown skill: ${args[1]}`); process.exitCode = 1; break; }
        const { kept, dropped } = generateChecks(skill, { model: flag('model') === true ? undefined : flag('model') });
        const outDir = flag('out', path.join(reflexHome(), 'checks'));
        fs.mkdirSync(outDir, { recursive: true });
        const file = path.join(outDir, `${skill.id.replace(/[:/]/g, '__')}.yaml`);
        writeCheckFile(file, skill.id, kept, { dropped });
        console.log(`kept ${kept.length} validated checks -> ${file}`);
        for (const d of dropped) console.log(`  dropped ${d.id}: ${d.reason}`);
      } else {
        console.log('Usage: reflex checks validate | reflex checks generate <skill-id> [--out dir] [--model m]');
      }
      break;
    }

    case 'report': {
      const { totals, rows } = report(readLog());
      console.log(`surfaced ${totals.surfaced} · used after surfacing ${totals.usedAfterSurface} · used unprompted ${totals.usedOrganic} · gates ${totals.gated}`);
      console.log('\nskill'.padEnd(52) + 'surfaced  used  forgotten  organic  gated');
      for (const r of rows.slice(0, Number(flag('top', 25)))) {
        console.log(r.id.padEnd(51) + String(r.surfaced).padStart(8) + String(r.usedAfterSurface).padStart(6) + String(r.forgotten).padStart(11) + String(r.usedOrganic).padStart(9) + String(r.gated).padStart(7));
      }
      break;
    }

    case 'mcp':
      // stdout is the JSON-RPC channel: compile must stay quiet.
      serve({ compile: (cwd) => doCompile({ quiet: true, cwd }), version: VERSION });
      break;

    case 'install': {
      const conf = claudeCode.hooksConfig(`node "${SELF_FILE}" hook claude-code`);
      console.log(JSON.stringify(conf, null, 2));
      console.error('\nMerge the "hooks" block above into ~/.claude/settings.json, or run `reflex init` to install automatically.');
      break;
    }

    default:
      console.error(`Unknown command: ${cmd}\n`);
      printHelp();
      process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(`reflex: ${err.message}`);
  process.exitCode = 1;
});
