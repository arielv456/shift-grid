import { NavigationType } from 'react-router';
import { describe, expect, it } from 'vitest';
import { BACK_STATE, isBackState, scrollTarget } from './scrollMemory.ts';

const memory = new Map([['/o/org1/admin', 340]]);
const arrival = (navigationType: NavigationType, isBack = false) => ({
  navigationType,
  isBack,
  pathname: '/o/org1/admin',
});

describe('scrollTarget', () => {
  it('opens a page reached by a link at its top, even one scrolled before', () => {
    expect(scrollTarget(arrival(NavigationType.Push), memory)).toBe(0);
    expect(scrollTarget(arrival(NavigationType.Replace), memory)).toBe(0);
  });

  it('opens a page returned to by back or forward where it was left', () => {
    expect(scrollTarget(arrival(NavigationType.Pop), memory)).toBe(340);
  });

  it('opens a page returned to by an in-app back link where it was left', () => {
    expect(scrollTarget(arrival(NavigationType.Push, true), memory)).toBe(340);
  });

  it('opens a page returned to but never scrolled at its top', () => {
    expect(scrollTarget(arrival(NavigationType.Pop), new Map())).toBe(0);
  });
});

describe('isBackState', () => {
  it('recognises the back links state and nothing else', () => {
    expect(isBackState(BACK_STATE)).toBe(true);
    expect(isBackState(null)).toBe(false);
    expect(isBackState({ isBack: 'yes' })).toBe(false);
    expect(isBackState({ shiftGridSheet: true })).toBe(false);
  });
});
