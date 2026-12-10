// Stack fit: which language ecosystem a repo uses, and which one a skill is written for.
// Used to rank down skills for a stack the repo doesn't use (cpp-testing in a Node repo).
import fs from 'node:fs';
import path from 'node:path';

// Marker file in the repo root -> stack.
const MARKERS = [
  ['package.json', 'node'], ['deno.json', 'node'], ['bun.lockb', 'node'],
  ['pyproject.toml', 'python'], ['requirements.txt', 'python'], ['setup.py', 'python'], ['Pipfile', 'python'],
  ['go.mod', 'go'], ['Cargo.toml', 'rust'],
  ['pom.xml', 'jvm'], ['build.gradle', 'jvm'], ['build.gradle.kts', 'jvm'],
  ['composer.json', 'php'], ['Gemfile', 'ruby'], ['pubspec.yaml', 'dart'], ['Package.swift', 'swift'],
  ['CMakeLists.txt', 'cpp'], ['cpanfile', 'perl'], ['Makefile.PL', 'perl'], ['mix.exs', 'elixir'],
];
const EXT_MARKERS = [[/\.(csproj|sln|fsproj)$/, 'dotnet'], [/\.xcodeproj$/, 'swift']];

export function detectStacks(cwd = process.cwd()) {
  const stacks = new Set();
  let names = [];
  try { names = fs.readdirSync(cwd); } catch { return []; }
  const have = new Set(names);
  for (const [file, stack] of MARKERS) if (have.has(file)) stacks.add(stack);
  for (const n of names) for (const [re, stack] of EXT_MARKERS) if (re.test(n)) stacks.add(stack);
  return [...stacks];
}

// Skill-name token -> stack. Only stack-specific words; generic web words (react, api) stay untagged.
const SKILL_STACKS = {
  cpp: 'cpp', cmake: 'cpp',
  java: 'jvm', springboot: 'jvm', spring: 'jvm', quarkus: 'jvm', jpa: 'jvm', gradle: 'jvm', kotlin: 'jvm', ktor: 'jvm', android: 'jvm',
  python: 'python', django: 'python', fastapi: 'python', flask: 'python', pytorch: 'python', pytest: 'python',
  golang: 'go', go: 'go', rust: 'rust', cargo: 'rust',
  php: 'php', laravel: 'php', ruby: 'ruby', rail: 'ruby',
  swift: 'swift', swiftui: 'swift', dart: 'dart', flutter: 'dart',
  csharp: 'dotnet', dotnet: 'dotnet', fsharp: 'dotnet', perl: 'perl', elixir: 'elixir', phoenix: 'elixir',
};

/** Stacks a skill targets, from its name tokens (already tokenized). Empty = stack-neutral. */
export function skillStacks(nameTokens) {
  return [...new Set(nameTokens.map((t) => SKILL_STACKS[t]).filter(Boolean))];
}
