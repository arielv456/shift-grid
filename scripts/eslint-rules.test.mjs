// The project ESLint rules fail on forbidden examples (AGENTS.md).
import { ESLint } from 'eslint';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = join(fileURLToPath(import.meta.url), '../..');
const eslint = new ESLint({ cwd: ROOT });

/** Lints `code` as if it lived at `filePath` and returns the rule IDs that fired. */
async function rulesFired(code, filePath) {
  const [result] = await eslint.lintText(code, { filePath: join(ROOT, filePath) });
  return result.messages.map((m) => m.ruleId);
}

describe('project ESLint rules', () => {
  it('blocks an email in a log call', async () => {
    const fired = await rulesFired(
      'const email = "x";\nconsole.error({ email });\n',
      'scripts/example.mjs',
    );
    expect(fired).toContain('no-restricted-syntax');
  });

  it('blocks a client write in web', async () => {
    const fired = await rulesFired(
      "import { setDoc } from 'firebase/firestore';\nexport const write = setDoc;\n",
      'web/src/example.mjs',
    );
    expect(fired).toContain('no-restricted-imports');
  });

  it('blocks a member-access name in a log call', async () => {
    const fired = await rulesFired(
      'const user = { name: "x" };\nconsole.error("joined", user.name);\n',
      'scripts/example.mjs',
    );
    expect(fired).toContain('no-restricted-syntax');
  });

  it('blocks a client write through a namespace import', async () => {
    const fired = await rulesFired(
      "import * as fs from 'firebase/firestore';\nexport const write = fs.setDoc;\n",
      'web/src/example.mjs',
    );
    expect(fired).toContain('no-restricted-syntax');
  });

  it('blocks a custom site origin outside the config module', async () => {
    const fired = await rulesFired(
      "export const origin = 'https://shiftgrid-example.web.app';\n",
      'web/src/example.mjs',
    );
    expect(fired).toContain('no-restricted-syntax');
  });

  it('blocks the project default site origin outside the config module', async () => {
    const fired = await rulesFired(
      "export const origin = 'https://shift-grid-a1b2c.web.app';\n",
      'functions/src/example.mjs',
    );
    expect(fired).toContain('no-restricted-syntax');
  });

  it('blocks a write imported from firebase/firestore/lite', async () => {
    const fired = await rulesFired(
      "import { addDoc } from 'firebase/firestore/lite';\nexport const write = addDoc;\n",
      'web/src/example.mjs',
    );
    expect(fired).toContain('no-restricted-imports');
  });

  it('blocks firebase-admin in web', async () => {
    const fired = await rulesFired(
      "import { getApp } from 'firebase-admin/app';\nexport const app = getApp;\n",
      'web/src/example.mjs',
    );
    expect(fired).toContain('no-restricted-imports');
  });

  it('blocks console in app code', async () => {
    expect(await rulesFired('console.log(1);\n', 'web/src/example.mjs')).toContain('no-console');
  });

  it('blocks an eslint-disable comment without a reason', async () => {
    const fired = await rulesFired(
      '// eslint-disable-next-line no-console\nconsole.log(1);\n',
      'web/src/example.mjs',
    );
    expect(fired).toContain('@eslint-community/eslint-comments/require-description');
  });

  it('blocks the database ID literal outside the config module', async () => {
    const fired = await rulesFired("export const db = '(default)';\n", 'functions/src/example.mjs');
    expect(fired).toContain('no-restricted-syntax');
  });

  it('blocks named logger imports so every log goes through logger.*', async () => {
    const fired = await rulesFired(
      "import { info } from 'firebase-functions/logger';\nexport const log = info;\n",
      'functions/src/example.mjs',
    );
    expect(fired).toContain('no-restricted-imports');
  });

  it('blocks a runtime import in packages/rules', async () => {
    const fired = await rulesFired(
      "import { getApp } from 'firebase/app';\nexport const app = getApp;\n",
      'packages/rules/src/example.mjs',
    );
    expect(fired).toContain('no-restricted-imports');
  });

  it('blocks the region literal outside the config module', async () => {
    const fired = await rulesFired(
      "export const region = 'me-west1';\n",
      'functions/src/example.mjs',
    );
    expect(fired).toContain('no-restricted-syntax');
  });

  it('blocks @hebcal outside functions/src/holidays', async () => {
    const fired = await rulesFired(
      "import { HDate } from '@hebcal/core';\nexport const d = HDate;\n",
      'functions/src/example.mjs',
    );
    expect(fired).toContain('no-restricted-imports');
  });
});
