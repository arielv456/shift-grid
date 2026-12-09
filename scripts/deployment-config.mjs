#!/usr/bin/env node
// The project's Firebase values live only in config/firebase-web.local.json (gitignored).
//   node scripts/deployment-config.mjs ensure  — run by `npm install`: copies the emulator example when the
//                                               local file is missing, so a fresh clone builds and tests.
//   node scripts/deployment-config.mjs deploy  — run before every deploy build: refuses the example values,
//                                               so a bundle pointing at the emulator project never ships.
import { copyFileSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(fileURLToPath(import.meta.url), '../..');
export const LOCAL = join(ROOT, 'config/firebase-web.local.json');
export const EXAMPLE = join(ROOT, 'config/firebase-web.example.json');

/** Returns a problem when the config can't be deployed, or null. */
export function deployProblem(config, example) {
  if (config.projectId.startsWith('demo-') || config.projectId === example.projectId) {
    return `config/firebase-web.local.json still holds the emulator example (${config.projectId}): fill it with the project's values before deploying.`;
  }
  return null;
}

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));

function main(command) {
  if (command === 'ensure') {
    if (!existsSync(LOCAL)) copyFileSync(EXAMPLE, LOCAL);
    return;
  }
  const problem = existsSync(LOCAL)
    ? deployProblem(readJson(LOCAL), readJson(EXAMPLE))
    : 'config/firebase-web.local.json is missing.';
  if (problem) {
    console.error(problem);
    process.exit(1);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main(process.argv[2]);
