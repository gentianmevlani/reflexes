// Rank skills for a prompt (BM25) and match file/command triggers.
import { tokenize } from './text.js';
import { detectStacks } from './stack.js';

const K1 = 1.2;
const B = 0.75;
const SYNONYM_WEIGHT = 0.5;
const OFF_STACK = 0.25; // score multiplier for a skill written for a stack the repo doesn't use
const ON_STACK = 1.25; // a skill written for the repo's stack beats a generic one on the same words

// Shorthand users type -> words skill descriptions use. Values are tokenized (stemmed) once.
const SYNONYMS = Object.fromEntries(Object.entries({
  pr: 'pull request review', prs: 'pull request review', mr: 'merge request review',
  login: 'auth', signin: 'auth', signup: 'auth', password: 'auth', oauth: 'auth',
  fail: 'debug error', failure: 'debug error', broken: 'debug error', bug: 'debug', crash: 'debug error', flaky: 'debug',
  slow: 'performance', perf: 'performance', laggy: 'performance',
  db: 'database', postgres: 'postgresql sql', pg: 'postgresql sql', k8s: 'kubernetes',
  ui: 'frontend', css: 'style', a11y: 'accessibility', ci: 'pipeline',
}).map(([k, v]) => [tokenize(k)[0] ?? k, tokenize(v)]));

/** Query terms with weights: the prompt's own tokens (1), joined adjacent pairs (1), synonyms (0.5). */
export function queryTerms(prompt) {
  const toks = tokenize(prompt);
  const terms = new Map(); // term -> { w, origin }
  const add = (t, w, origin) => { if (!terms.has(t) || terms.get(t).w < w) terms.set(t, { w, origin }); };
  toks.forEach((t, i) => {
    add(t, 1, t);
    if (i + 1 < toks.length) add(t + toks[i + 1], 1, t); // "spring boot" -> "springboot"
    for (const s of SYNONYMS[t] || []) add(s, SYNONYM_WEIGHT, t);
  });
  return terms;
}

export function scoreAll(index, prompt, { stacks = detectStacks() } = {}) {
  const q = queryTerms(prompt);
  if (!q.size) return [];
  const N = index.count;
  const repo = new Set(stacks);
  const out = [];
  for (const e of index.entries) {
    if (e.level === 'off') continue;
    const tf = {};
    for (const t of e.tokens) tf[t] = (tf[t] || 0) + 1;
    let score = 0;
    const matched = new Set();
    for (const [t, { w, origin }] of q) {
      const f = tf[t];
      if (!f) continue;
      const n = index.df[t] || 0;
      const idf = Math.log(1 + (N - n + 0.5) / (n + 0.5));
      score += w * idf * ((f * (K1 + 1)) / (f + K1 * (1 - B + (B * e.tokens.length) / index.avgLen)));
      matched.add(origin);
    }
    // Author prompt keywords / phrases are explicit triggers: strong boost.
    const lowered = String(prompt).toLowerCase();
    let explicit = false;
    for (const p of e.when.prompt) {
      if (p && lowered.includes(String(p).toLowerCase())) { explicit = true; score += 4; }
    }
    const offStack = repo.size > 0 && (e.stacks || []).length > 0 && !e.stacks.some((s) => repo.has(s));
    const onStack = repo.size > 0 && (e.stacks || []).some((s) => repo.has(s));
    if (offStack && !explicit) score *= OFF_STACK;
    else if (onStack) score *= ON_STACK;
    if (score > 0) out.push({ id: e.id, score, matched: [...matched], explicit, offStack, entry: e });
  }
  return out.sort((a, b) => b.score - a.score);
}

/**
 * Pick skills to surface for a prompt.
 * A result must clear an absolute score floor AND match >=2 distinct prompt terms
 * (or one explicit author trigger), and be within `ratio` of the best.
 * `stacks` defaults to the stacks detected in the current directory.
 */
export function route(index, prompt, { top = 3, minScore = 6, ratio = 0.6, stacks } = {}) {
  const ranked = scoreAll(index, prompt, stacks ? { stacks } : undefined);
  if (!ranked.length) return [];
  const best = ranked[0].score;
  return ranked
    .filter((r) => r.explicit || (r.score >= minScore && r.matched.length >= 2 && r.score >= best * ratio))
    .slice(0, top);
}

// Minimal glob → RegExp: supports **, *, ?, {a,b}.
export function globToRegExp(glob) {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*') {
      if (glob[i + 1] === '*') { re += '.*'; i++; if (glob[i + 1] === '/') i++; }
      else re += '[^/]*';
    } else if (c === '?') re += '[^/]';
    else if (c === '{') {
      const end = glob.indexOf('}', i);
      re += '(' + glob.slice(i + 1, end).split(',').map(escape).join('|') + ')';
      i = end;
    } else re += escape(c);
  }
  return new RegExp('(^|/)' + re + '$');
}
function escape(s) { return s.replace(/[.+^$()|[\]\\]/g, '\\$&'); }

export function matchFile(entry, filePath) {
  return entry.when.files.some((g) => globToRegExp(g).test(filePath));
}

export function matchCommand(patterns, command) {
  return patterns.some((p) => { try { return new RegExp(p).test(command); } catch { return false; } });
}
