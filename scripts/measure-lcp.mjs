// Performance: the Largest Contentful Paint of a page on a cold load under Lighthouse's mobile "slow 4G"
// profile, measured in Chromium with Playwright, which the repo already has (Lighthouse is not on the
// allow-list). Throttling through DevTools works per request, not per packet, so Lighthouse's own DevTools
// mode scales the profile (150 ms round trip, 1.6 Mbit/s down, 750 kbit/s up) to 562.5 ms request latency
// and 0.9 × the throughput; the same figures are used here, with the CPU 4× slower.
// Usage: node scripts/measure-lcp.mjs <url> [runs]   — prints each run and the median, in milliseconds.
import { chromium } from '@playwright/test';

const KBIT = 1024 / 8;
const NETWORK = {
  offline: false,
  latency: 562.5,
  downloadThroughput: 1474.56 * KBIT,
  uploadThroughput: 675 * KBIT,
};
const CPU_SLOWDOWN = 4;
const PHONE = { width: 390, height: 844 };
/** How long to keep watching for a larger paint after the page settles. */
const SETTLE_MS = 3000;

const [url, runsArg = '5'] = process.argv.slice(2);
if (!url) {
  console.error('usage: node scripts/measure-lcp.mjs <url> [runs]');
  process.exit(2);
}

/** Throttles the page's network and CPU to the slow-4G phone profile. */
async function throttle(context, page) {
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', NETWORK);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU_SLOWDOWN });
}

function watchLcp() {
  globalThis.__lcp = 0;
  new globalThis.PerformanceObserver((list) => {
    for (const entry of list.getEntries()) globalThis.__lcp = entry.startTime;
  }).observe({ type: 'largest-contentful-paint', buffered: true });
}

const readResult = () => ({
  lcp: globalThis.__lcp,
  transferred: globalThis.performance
    .getEntriesByType('resource')
    .reduce((sum, entry) => sum + entry.transferSize, 0),
});

async function measureOnce(browser) {
  // A new context each run: an empty cache, like a first visit.
  const context = await browser.newContext({ viewport: PHONE, locale: 'he-IL' });
  const page = await context.newPage();
  await throttle(context, page);
  await page.addInitScript(watchLcp);
  await page.goto(url, { waitUntil: 'networkidle', timeout: 60_000 });
  await page.waitForTimeout(SETTLE_MS);
  const result = await page.evaluate(readResult);
  await context.close();
  return result;
}

const browser = await chromium.launch();
const results = [];
for (let run = 0; run < Number(runsArg); run += 1) {
  const result = await measureOnce(browser);
  results.push(result);
  console.log(
    `run ${String(run + 1)}: LCP ${String(Math.round(result.lcp))} ms, ${String(Math.round(result.transferred / 1024))} KiB`,
  );
}
await browser.close();
const sorted = results.map((item) => item.lcp).sort((a, b) => a - b);
console.log(`median LCP ${String(Math.round(sorted[Math.floor(sorted.length / 2)] ?? 0))} ms`);
