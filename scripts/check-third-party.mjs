#!/usr/bin/env node
// check:third-party — no third-party scripts or origins in the web app except config/web-origins.json,
// and the Content-Security-Policy in firebase.json is exactly the one built from that file.
//   node scripts/check-third-party.mjs          check
//   node scripts/check-third-party.mjs --show-csp  print the expected CSP
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(fileURLToPath(import.meta.url), '../..');
// Our own source: every URL. The built output: only what the HTML loads (src/href) — bundled libraries
// carry documentation URLs as strings that never load; the CSP blocks anything else at runtime.
const SCAN = ['web/index.html', 'web/src', 'web/public'];
const SCAN_BUILT_HTML = 'web/dist';
const SCAN_EXT = /\.(html|ts|tsx|js|mjs|css|json|webmanifest)$/;
const URL_RE = /https?:\/\/[^\s"'`)<>]+/g;
const LOADED_RE = /\b(?:src|href)\s*=\s*["']?(https?:\/\/[^\s"'<>]+)/g;
// URLs that appear in source but are not loaded remotely: XML namespaces, docs links, local emulators.
const INERT = [
  /^http:\/\/www\.w3\.org\//,
  // The Firebase console is a link the super-admin follows, never a loaded resource.
  /^https:\/\/((console\.)?firebase\.google\.com|developer\.mozilla\.org)\//,
  /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/,
];

/** The CSP directives, in order, from the origins config. */
const cspDirectives = (origins) => [
  ['default-src', ["'self'"]],
  ['script-src', ["'self'", ...origins.thirdPartyScripts]],
  ['style-src', ["'self'", "'unsafe-inline'"]],
  ['img-src', ["'self'", 'data:', 'blob:']],
  ['font-src', ["'self'"]],
  ['connect-src', ["'self'", ...origins.connect]],
  ['frame-src', ["'self'", ...origins.frames]],
  ['worker-src', ["'self'"]],
  ['manifest-src', ["'self'"]],
  ['object-src', ["'none'"]],
  ['base-uri', ["'self'"]],
  ['form-action', ["'self'"]],
  ['frame-ancestors', ["'none'"]],
];

/** Builds the CSP string from the origins config. */
export function buildCsp(origins) {
  return cspDirectives(origins)
    .map(([name, values]) => `${name} ${values.join(' ')}`)
    .join('; ');
}

/** Returns true when the URL is covered by an allowed origin or prefix (supports `*.` subdomains). */
export function isAllowed(url, allowed) {
  return allowed.some((entry) => {
    if (entry.includes('*.')) {
      const [scheme, host] = entry.split('*.');
      return url.startsWith(scheme) && new URL(url).hostname.endsWith(`.${host}`);
    }
    return url === entry || url.startsWith(entry.endsWith('/') ? entry : `${entry}/`);
  });
}

/**
 * Returns one problem per external URL in `text` that is not allowed. `links` (outbound links the user
 * follows) are allowed in source but never enter the CSP, since the app loads nothing from them.
 */
export function findThirdPartyUrls(path, text, origins) {
  const allowed = [
    ...origins.thirdPartyScripts,
    ...origins.frames,
    ...origins.connect,
    ...(origins.links ?? []),
  ];
  return [...text.matchAll(URL_RE)]
    .map((match) => match[0])
    .filter((url) => !INERT.some((re) => re.test(url)) && !isAllowed(url, allowed))
    .map((url) => `${path}: third-party URL not in config/web-origins.json: ${url}`);
}

/** Returns the CSP header value from firebase.json hosting headers (one site or several), or null. */
export function cspFromFirebaseJson(firebaseJson) {
  const sites = [firebaseJson.hosting ?? []].flat();
  for (const rule of sites.flatMap((site) => site.headers ?? [])) {
    for (const header of rule.headers ?? []) {
      if (header.key === 'Content-Security-Policy') return header.value;
    }
  }
  return null;
}

function walk(path) {
  if (!existsSync(path)) return [];
  if (!statSync(path).isDirectory()) return [path];
  return readdirSync(path).flatMap((name) => walk(join(path, name)));
}

const isScanned = (file) => SCAN_EXT.test(file) && !/\.test\./.test(file);

function sourceProblems(origins) {
  return SCAN.flatMap((target) => walk(join(ROOT, target)).filter(isScanned)).flatMap((file) =>
    findThirdPartyUrls(relative(ROOT, file), readFileSync(file, 'utf8'), origins),
  );
}

function builtProblems(origins) {
  const pages = walk(join(ROOT, SCAN_BUILT_HTML)).filter((f) => f.endsWith('.html'));
  return pages.flatMap((file) => {
    const loaded = [...readFileSync(file, 'utf8').matchAll(LOADED_RE)].map((m) => m[1]).join('\n');
    return findThirdPartyUrls(relative(ROOT, file), loaded, origins);
  });
}

function cspProblems(expected) {
  const actual = cspFromFirebaseJson(JSON.parse(readFileSync(join(ROOT, 'firebase.json'), 'utf8')));
  if (actual === expected) return [];
  return [`firebase.json CSP differs from config/web-origins.json. Expected:\n${expected}`];
}

function report(problems) {
  if (problems.length) {
    console.error(problems.join('\n'));
    console.error(`check:third-party failed (${String(problems.length)})`);
    process.exit(1);
  }
  console.log('check:third-party passed');
}

function main() {
  const origins = JSON.parse(readFileSync(join(ROOT, 'config/web-origins.json'), 'utf8'));
  const expected = buildCsp(origins);
  if (process.argv.includes('--show-csp')) {
    console.log(expected);
    return;
  }
  report([...sourceProblems(origins), ...builtProblems(origins), ...cspProblems(expected)]);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
