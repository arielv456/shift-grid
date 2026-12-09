// gitleaks still catches a secret — including inside the allowlisted web-config path,
// where only the public browser API key is exempt. Requires the gitleaks binary (CI and the pre-commit hook do).
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';

const CONFIG = join(fileURLToPath(import.meta.url), '../../.gitleaks.toml');
const dir = mkdtempSync(join(tmpdir(), 'gitleaks-check-'));
// Invented values that only look like credentials.
const FAKE_STRIPE = [
  'sk',
  'live',
  '51HxQzLKa8bC2dE3fG4hJ5kL6mN7pQ8rS9tU0vW1xY2zA3bC4dE5fG6hJ7k',
].join('_');
const FAKE_BROWSER_KEY = `AIza${'Sy'}AbCdEfGhIjKlMnOpQrStUvWxYz012345`;

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

/** Runs gitleaks on one file at `relativePath` inside a temp dir; returns the exit status. */
function scan(relativePath, content) {
  const target = join(dir, relativePath);
  mkdirSync(join(target, '..'), { recursive: true });
  writeFileSync(target, content);
  const result = spawnSync(
    'gitleaks',
    ['dir', dir, '--config', CONFIG, '--no-banner', '--redact', '--exit-code', '1'],
    { encoding: 'utf8' },
  );
  rmSync(target);
  return result.status;
}

describe('gitleaks', () => {
  it('is installed (the pre-commit hook and CI require it)', () => {
    expect(spawnSync('gitleaks', ['version']).status).toBe(0);
  });

  it('fails on a secret in an ordinary file', () => {
    expect(scan('src/keys.js', `const key = '${FAKE_STRIPE}';\n`)).toBe(1);
  });

  it('allows only the browser API key in the web config', () => {
    expect(scan('config/firebase-web.example.json', `{ "apiKey": "${FAKE_BROWSER_KEY}" }\n`)).toBe(
      0,
    );
    expect(scan('config/firebase-web.example.json', `{ "x": "${FAKE_STRIPE}" }\n`)).toBe(1);
  });
});
