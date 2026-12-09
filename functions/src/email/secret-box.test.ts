import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { open, seal } from './secret-box.ts';

const KEY = randomBytes(32).toString('base64');
const PASSWORD = 'abcdefghijklmnop';

describe('secret box', () => {
  it('opens what it sealed, and the stored box holds no readable password', () => {
    const box = seal(PASSWORD, 'org-a', KEY);
    expect(JSON.stringify(box)).not.toContain(PASSWORD);
    expect(open(box, 'org-a', KEY)).toBe(PASSWORD);
  });

  it('uses a fresh IV each time', () => {
    expect(seal(PASSWORD, 'org-a', KEY).iv).not.toBe(seal(PASSWORD, 'org-a', KEY).iv);
  });

  it('does not open in another org', () => {
    expect(() => open(seal(PASSWORD, 'org-a', KEY), 'org-b', KEY)).toThrow();
  });

  it('does not open with another key or a changed byte', () => {
    const box = seal(PASSWORD, 'org-a', KEY);
    expect(() => open(box, 'org-a', randomBytes(32).toString('base64'))).toThrow();
    const data = Buffer.from(box.data, 'base64');
    data[0] = (data[0] ?? 0) ^ 1;
    expect(() => open({ ...box, data: data.toString('base64') }, 'org-a', KEY)).toThrow();
  });

  it('refuses a key that is not 32 bytes', () => {
    expect(() => seal(PASSWORD, 'org-a', randomBytes(16).toString('base64'))).toThrow();
  });
});
