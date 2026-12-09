import { describe, expect, it } from 'vitest';
import { colorVariables, staticVariables } from './css-variables.ts';
import { COLORS } from './tokens.ts';

describe('theme CSS variables', () => {
  it('names colour variables in kebab case and keeps Mantine body colours in step', () => {
    const light = colorVariables('light');
    expect(light['--sg-bg']).toBe(COLORS.light.bg);
    expect(light['--sg-on-primary']).toBe(COLORS.light.onPrimary);
    expect(light['--sg-surface2']).toBeUndefined();
    expect(light['--sg-surface-2']).toBe(COLORS.light.surface2);
    expect(light['--mantine-color-body']).toBe(COLORS.light.bg);
    expect(colorVariables('dark')['--mantine-color-text']).toBe(COLORS.dark.text);
  });

  it('gives every colour a variable in both schemes', () => {
    const names = Object.keys(colorVariables('light'));
    expect(Object.keys(colorVariables('dark'))).toEqual(names);
    expect(names).toHaveLength(Object.keys(COLORS.light).length + 2);
  });

  it('exposes radii, sizes, borders and spacing in px and type sizes in rem', () => {
    expect(staticVariables()).toMatchObject({
      '--sg-radius-card': '12px',
      '--sg-radius-control': '12px',
      '--sg-size-button-primary': '52px',
      '--sg-size-touch': '44px',
      '--sg-font-body': '1rem',
      '--sg-font-nav': '0.8125rem',
      '--sg-border-strong': '1.5px',
      '--sg-space-18': '18px',
    });
  });
});
