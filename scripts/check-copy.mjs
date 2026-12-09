#!/usr/bin/env node
// check:copy — gender-neutral Hebrew copy and no hard-coded user text.
// 1. Translation files: no masculine/feminine singular forms — imperatives, and future forms found in review
//    (whole words). Extend FORBIDDEN when a new form is found.
// 2. Source files: no Hebrew letters outside the translation files.
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

export const FORBIDDEN = [
  'בחר',
  'בחרי',
  'לחץ',
  'לחצי',
  'הזן',
  'הזיני',
  'שלח',
  'שלחי',
  'הוסף',
  'הוסיפי',
  'בטל',
  'בטלי',
  'אשר',
  'אשרי',
  // Masculine singular future ("who will hand over / take").
  'ימסור',
  'ייקח',
  // Audit UI review: masculine singular for "whoever joins / comes in".
  'שמצטרף',
  'שנכנס',
  // First-period guide review: masculine singular past ("whoever has not joined yet").
  'הצטרף',
];
export const TRANSLATION_FILES = ['web/src/i18n/he.json', 'functions/src/i18n/he.json'];
const SOURCE_DIRS = ['web/src', 'functions/src', 'packages/rules/src'];
const SOURCE_EXT = /\.(ts|tsx|js|mjs|html|css)$/;
const HEBREW = /[֐-׿]/;

/** Flattens nested message objects into [key, value] pairs. */
export function flatten(messages, prefix = '') {
  return Object.entries(messages).flatMap(([key, value]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    return typeof value === 'string' ? [[path, value]] : flatten(value, path);
  });
}

/** Returns one problem per forbidden whole word found in a message. */
export function findGenderedForms(messages) {
  const problems = [];
  for (const [key, text] of flatten(messages)) {
    const words = text.split(/[^א-ת]+/).filter(Boolean);
    for (const word of words) {
      if (FORBIDDEN.includes(word)) problems.push(`${key}: singular form "${word}"`);
    }
  }
  return problems;
}

/** Returns one problem per source line that contains Hebrew. */
export function findHardcodedHebrew(path, source) {
  return source
    .split('\n')
    .flatMap((line, index) =>
      HEBREW.test(line)
        ? [`${path}:${String(index + 1)}: Hebrew outside the translation files`]
        : [],
    );
}

function walk(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (name === 'node_modules' || name === 'i18n') return [];
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

function translationProblems(root) {
  return TRANSLATION_FILES.map((file) => join(root, file))
    .filter((full) => existsSync(full))
    .flatMap((full) => findGenderedForms(JSON.parse(readFileSync(full, 'utf8'))));
}

const isSource = (file) => SOURCE_EXT.test(file) && !/\.test\./.test(file);

function sourceProblems(root) {
  return SOURCE_DIRS.flatMap((dir) => walk(join(root, dir)).filter(isSource)).flatMap((file) =>
    findHardcodedHebrew(relative(root, file), readFileSync(file, 'utf8')),
  );
}

function report(problems) {
  if (problems.length) {
    console.error(problems.join('\n'));
    console.error(`check:copy failed (${String(problems.length)})`);
    process.exit(1);
  }
  console.log('check:copy passed');
}

function main(root) {
  report([...translationProblems(root), ...sourceProblems(root)]);
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  main(join(fileURLToPath(import.meta.url), '../..'));
