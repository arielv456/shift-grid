import { describe, expect, it } from 'vitest';
import { ADMIN_SECTIONS, adminParent } from './adminSections.tsx';

const base = '/o/org1/admin';

describe('adminParent', () => {
  it('leads from a section screen to the dashboard', () => {
    expect(adminParent(`${base}/periods`, base)).toEqual({ to: base, key: 'dashboard' });
    expect(adminParent(`${base}/settings/`, base)).toEqual({ to: base, key: 'dashboard' });
  });

  it('treats reports as the log section own screen, not a screen below it', () => {
    expect(adminParent(`${base}/log/reports`, base)).toEqual({ to: base, key: 'dashboard' });
  });

  it('leads from a screen below a section to that section', () => {
    expect(adminParent(`${base}/periods/p1`, base)).toEqual({
      to: `${base}/periods`,
      key: 'periods',
    });
    expect(adminParent(`${base}/periods/p1/shift/s1`, base)).toEqual({
      to: `${base}/periods`,
      key: 'periods',
    });
    expect(adminParent(`${base}/members/m1`, base)).toEqual({
      to: `${base}/members`,
      key: 'members',
    });
  });

  it('has nothing above the dashboard or outside the admin screens', () => {
    expect(adminParent(base, base)).toBeNull();
    expect(adminParent(`${base}/`, base)).toBeNull();
    expect(adminParent('/o/org1/board', base)).toBeNull();
    expect(adminParent(`${base}/periodsx`, base)).toBeNull();
  });
});

describe('ADMIN_SECTIONS', () => {
  it('marks the dashboard current only on its own address', () => {
    expect(ADMIN_SECTIONS.find((item) => item.key === 'dashboard')).toMatchObject({
      path: '',
      end: true,
    });
  });

  it('keeps "log and reports" current on the reports screen', () => {
    expect(ADMIN_SECTIONS.find((item) => item.key === 'log')).toMatchObject({ end: false });
  });
});
