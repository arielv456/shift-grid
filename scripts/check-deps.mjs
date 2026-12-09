#!/usr/bin/env node
// check:deps — every direct dependency is on allow-list.
// Companions that are part of an allowed tool (its plugin, peer or types) are listed with that tool.
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ALLOWED = new Set([
  // UI
  'react',
  'react-dom',
  '@types/react',
  '@types/react-dom',
  'vite',
  '@vitejs/plugin-react',
  'vite-plugin-pwa',
  'workbox-window',
  '@mantine/core',
  '@mantine/hooks',
  'react-router',
  '@tanstack/react-query',
  'lucide-react',
  '@fontsource/rubik',
  '@fontsource/karantina',
  '@formatjs/intl',
  // Server
  'firebase-functions',
  'firebase-admin',
  'nodemailer',
  '@types/nodemailer',
  'ics',
  // Data / auth / push
  'firebase',
  'firebase-tools',
  // Rules and auto-assign
  'highs',
  '@hebcal/core',
  // Testing
  'vitest',
  '@vitest/eslint-plugin',
  '@vitest/coverage-v8',
  '@firebase/rules-unit-testing',
  '@playwright/test',
  '@axe-core/playwright',
  // Code quality
  'prettier',
  'eslint',
  '@eslint/js',
  'typescript-eslint',
  'eslint-plugin-react-hooks',
  'eslint-plugin-jsx-a11y',
  'eslint-config-prettier',
  '@eslint-community/eslint-plugin-eslint-comments',
  'husky',
  'lint-staged',
  'license-checker',
  // Language
  'typescript',
  '@types/node',
  // Companions of vite-plugin-pwa for the custom service worker
  'workbox-precaching',
  'workbox-routing',
  // Validation
  'zod',
]);
export const MANIFESTS = [
  'package.json',
  'packages/rules/package.json',
  'functions/package.json',
  'web/package.json',
  'e2e/package.json',
];

/** Returns one problem per dependency of a manifest that is not allowed. */
export function findDisallowed(path, manifest) {
  const names = [
    'dependencies',
    'devDependencies',
    'optionalDependencies',
    'peerDependencies',
  ].flatMap((field) => Object.keys(manifest[field] ?? {}));
  return names
    .filter((name) => !name.startsWith('@shift-grid/') && !ALLOWED.has(name))
    .map((name) => `${path}: "${name}" is not on the dependency allow-list`);
}

function main(root) {
  const problems = MANIFESTS.filter((m) => existsSync(join(root, m))).flatMap((m) =>
    findDisallowed(m, JSON.parse(readFileSync(join(root, m), 'utf8'))),
  );
  if (problems.length) {
    console.error(problems.join('\n'));
    console.error(`check:deps failed (${String(problems.length)})`);
    process.exit(1);
  }
  console.log('check:deps passed');
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  main(join(fileURLToPath(import.meta.url), '../..'));
