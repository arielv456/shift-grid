// The emulator's stand-in Gmail and its fixed key must never be reachable in the cloud.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { openGmail } from './gmail.ts';
import { mailDeps } from './mail-deps.ts';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('mailDeps', () => {
  it('uses the stand-in only under the emulator with a demo- project', () => {
    vi.stubEnv('FUNCTIONS_EMULATOR', 'true');
    vi.stubEnv('GCLOUD_PROJECT', 'demo-shift-grid');
    expect(mailDeps().openGmail).not.toBe(openGmail);
  });

  it('uses the real Gmail under the emulator with a real project', () => {
    vi.stubEnv('FUNCTIONS_EMULATOR', 'true');
    vi.stubEnv('GCLOUD_PROJECT', 'shift-grid-test');
    expect(mailDeps().openGmail).toBe(openGmail);
  });

  it('uses the real Gmail outside the emulator, whatever the project', () => {
    vi.stubEnv('FUNCTIONS_EMULATOR', '');
    vi.stubEnv('GCLOUD_PROJECT', 'demo-shift-grid');
    expect(mailDeps().openGmail).toBe(openGmail);
  });
});
