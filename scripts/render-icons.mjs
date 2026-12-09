#!/usr/bin/env node
// Renders the PWA icons from the design tokens: the brand mark of the side menu (a rounded square in the
// primary colour with the grid icon in the on-primary colour).
//   node scripts/render-icons.mjs        → web/public/icons/*.png
// Run it again and commit the pictures when the primary colours or the mark change.
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { COLORS, RADIUS, SIZE } from '../web/src/theme/tokens.ts';

const ROOT = join(fileURLToPath(import.meta.url), '../..');
const OUT = join(ROOT, 'web/public/icons');
// Playwright is installed in the e2e workspace.
const { chromium } = createRequire(join(ROOT, 'e2e/package.json'))('@playwright/test');

const { primary, onPrimary } = COLORS.light;
// The grid icon of the design (Lucide "layout-grid"), on a 24-unit canvas.
const GRID = [
  [3, 3],
  [14, 3],
  [14, 14],
  [3, 14],
]
  .map(([x, y]) => `<rect x="${String(x)}" y="${String(y)}" width="7" height="7" rx="1"/>`)
  .join('');

/**
 * `maskable` icons fill the whole square and keep the mark inside the middle 60%, because the system cuts
 * its own shape out of them; the others keep the rounded corners of the brand mark.
 */
function svg(size, maskable) {
  const radius = maskable ? 0 : Math.round((RADIUS.logo / SIZE.avatar) * size);
  const mark = Math.round(size * (maskable ? 0.44 : 0.56));
  const offset = (size - mark) / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${String(size)}" height="${String(size)}">
    <rect width="${String(size)}" height="${String(size)}" rx="${String(radius)}" fill="${primary}"/>
    <svg x="${String(offset)}" y="${String(offset)}" width="${String(mark)}" height="${String(mark)}"
      viewBox="0 0 24 24" fill="none" stroke="${onPrimary}" stroke-width="2"
      stroke-linecap="round" stroke-linejoin="round">${GRID}</svg>
  </svg>`;
}

const ICONS = [
  { file: 'icon-192.png', size: 192, maskable: false },
  { file: 'icon-512.png', size: 512, maskable: false },
  { file: 'icon-maskable-512.png', size: 512, maskable: true },
  // iOS draws its own rounded corners on the Home Screen icon, so it gets the full square.
  { file: 'apple-touch-icon.png', size: 180, maskable: true },
];

mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch();
try {
  for (const { file, size, maskable } of ICONS) {
    const page = await browser.newPage({ viewport: { width: size, height: size } });
    await page.setContent(
      `<body style="margin:0;background:transparent">${svg(size, maskable)}</body>`,
    );
    await page.screenshot({ path: join(OUT, file), omitBackground: true });
    await page.close();
    console.log(join('web/public/icons', file));
  }
} finally {
  await browser.close();
}
