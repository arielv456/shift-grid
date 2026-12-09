// First paint: the HTML carries the sign-in card's look (logo, product name, tagline) so the
// first and largest paint happen when the HTML and CSS arrive, not after the app's script (~340 KB) has
// downloaded and run. React replaces it on its first render. Built by the Vite config at build time, from
// the tokens and the translation file, so no colour, size or text is written here.
import { LayoutGrid } from 'lucide-react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import he from './i18n/he.json';
import { colorVariables, staticVariables } from './theme/css-variables.ts';
import { FONT_FAMILY, SIZE } from './theme/tokens.ts';

const declarations = (variables: Record<string, string>): string =>
  Object.entries(variables)
    .map(([name, value]) => `${name}:${value}`)
    .join(';');

/** The splash's own styles; its variables are scoped to it, so they never meet the app's. */
export function splashCss(): string {
  return [
    `.sg-splash{${declarations(staticVariables())};${declarations(colorVariables('light'))}}`,
    `@media (prefers-color-scheme: dark){.sg-splash{${declarations(colorVariables('dark'))}}}`,
    'body{margin:0}',
    `.sg-splash{min-block-size:100dvh;box-sizing:border-box;display:flex;align-items:center;justify-content:center;padding:var(--sg-space-24);background:var(--sg-bg);color:var(--sg-text);font-family:${FONT_FAMILY};line-height:normal}`,
    '.sg-splash-card{inline-size:100%;max-inline-size:var(--sg-size-auth-card);box-sizing:border-box;display:flex;flex-direction:column;align-items:center;gap:var(--sg-space-16);border:var(--sg-border-thin) solid var(--sg-line);border-radius:var(--sg-radius-auth-card);padding:var(--sg-space-28) var(--sg-space-24);background:var(--sg-surface);text-align:center}',
    '.sg-splash-logo{inline-size:var(--sg-size-auth-logo);block-size:var(--sg-size-auth-logo);display:flex;align-items:center;justify-content:center;border-radius:var(--sg-radius-banner);background:var(--sg-primary);color:var(--sg-on-primary)}',
    '.sg-splash-title{margin:0;font-size:var(--sg-font-figure);font-weight:800}',
    '.sg-splash-text{margin:0;font-size:var(--sg-font-body);line-height:1.5}',
  ].join('\n');
}

/** The card's markup: the same parts as AuthCard on the sign-in screen, without the button. */
export function splashHtml(): string {
  const logo = renderToStaticMarkup(
    createElement(LayoutGrid, { size: SIZE.iconAuth, 'aria-hidden': 'true' }),
  );
  return [
    '<main class="sg-splash"><section class="sg-splash-card">',
    `<span class="sg-splash-logo">${logo}</span>`,
    `<h1 class="sg-splash-title">${he.app.name}</h1>`,
    `<p class="sg-splash-text">${he.auth.tagline}</p>`,
    '</section></main>',
  ].join('');
}
