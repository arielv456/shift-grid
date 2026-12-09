import { describe, expect, it } from 'vitest';
import {
  buildCsp,
  cspFromFirebaseJson,
  findThirdPartyUrls,
  isAllowed,
} from './check-third-party.mjs';

const origins = {
  thirdPartyScripts: ['https://apis.google.com', 'https://www.gstatic.com/recaptcha/'],
  frames: ['https://accounts.google.com'],
  connect: ['https://firestore.googleapis.com', 'https://*.run.app'],
  links: ['https://wa.me/'],
};

describe('check:third-party', () => {
  it('fails on an analytics script in index.html', () => {
    const html = '<script src="https://www.googletagmanager.com/gtag/js?id=G-1"></script>';
    expect(findThirdPartyUrls('web/index.html', html, origins)).toHaveLength(1);
  });

  it('allows the Google sign-in and reCAPTCHA origins', () => {
    const text =
      'https://apis.google.com/js/api.js https://www.gstatic.com/recaptcha/releases/x.js';
    expect(findThirdPartyUrls('web/src/a.ts', text, origins)).toEqual([]);
  });

  it('allows an outbound link but keeps it out of the CSP', () => {
    expect(findThirdPartyUrls('web/src/a.ts', 'https://wa.me/?text=hi', origins)).toEqual([]);
    expect(findThirdPartyUrls('web/src/a.ts', 'https://wa.me.evil.io/x', origins)).toHaveLength(1);
    expect(buildCsp(origins)).not.toContain('wa.me');
  });

  it('matches wildcard subdomains but not look-alikes', () => {
    expect(isAllowed('https://pick-abc.a.run.app/x', ['https://*.run.app'])).toBe(true);
    expect(isAllowed('https://evil-run.app/x', ['https://*.run.app'])).toBe(false);
    expect(isAllowed('https://apis.google.com.evil.io/', ['https://apis.google.com'])).toBe(false);
  });

  it('builds a CSP that forbids framing and reads it back from firebase.json', () => {
    const csp = buildCsp(origins);
    expect(csp).toContain("frame-ancestors 'none'");
    const firebaseJson = {
      hosting: {
        headers: [{ source: '**', headers: [{ key: 'Content-Security-Policy', value: csp }] }],
      },
    };
    expect(cspFromFirebaseJson(firebaseJson)).toBe(csp);
  });

  it('reads the CSP when firebase.json lists several Hosting sites', () => {
    const csp = buildCsp(origins);
    const firebaseJson = {
      hosting: [
        {
          site: 'app',
          headers: [{ source: '**', headers: [{ key: 'Content-Security-Policy', value: csp }] }],
        },
        { site: 'old', redirects: [] },
      ],
    };
    expect(cspFromFirebaseJson(firebaseJson)).toBe(csp);
  });
});
