#!/usr/bin/env node
// check:licenses — no strong-copyleft licence in the installed tree except @hebcal/core,
// which is GPL and allowed only on the server, in one module.
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = join(fileURLToPath(import.meta.url), '../..');
const COPYLEFT = /\b(A?GPL|LGPL|SSPL|EUPL|OSL|CPAL|Sleepycat)\b/i;
export const GPL_EXCEPTIONS = [/^@hebcal\//];

/** Returns one problem per package whose licence is strong copyleft and not excepted. */
export function findCopyleft(packages) {
  return Object.entries(packages)
    .filter(([id, info]) => {
      const licenses = [info.licenses ?? 'UNKNOWN'].flat().join(' ');
      const name = id.slice(0, id.lastIndexOf('@'));
      return (
        COPYLEFT.test(licenses) &&
        !/\bOR\b/.test(licenses) &&
        !GPL_EXCEPTIONS.some((re) => re.test(name))
      );
    })
    .map(([id, info]) => `${id}: ${[info.licenses].flat().join(', ')}`);
}

function report(problems, count) {
  if (problems.length) {
    console.error(problems.join('\n'));
    console.error(`check:licenses failed (${String(problems.length)})`);
    process.exit(1);
  }
  console.log(`check:licenses passed (${String(count)} packages)`);
}

function main() {
  const checker = require('license-checker');
  checker.init({ start: ROOT, excludePrivatePackages: true }, (error, packages) => {
    if (error) {
      console.error(`check:licenses could not read the tree: ${String(error)}`);
      process.exit(1);
    }
    report(findCopyleft(packages), Object.keys(packages).length);
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
