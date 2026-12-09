// Where a page opens: a page reached forward starts at its top; a page returned to (the
// browser's or phone's back and forward, or an in-app back link) opens where the person left it.
// Positions are remembered per path for the session.
import { NavigationType } from 'react-router';

/** The `state` an in-app back link sends, so its page counts as returned to. */
export const BACK_STATE = { isBack: true } as const;

export function isBackState(state: unknown): boolean {
  return typeof state === 'object' && state !== null && 'isBack' in state && state.isBack === true;
}

export type Arrival = { navigationType: NavigationType; isBack: boolean; pathname: string };

/** The scroll position a page opens at. */
export function scrollTarget(arrival: Arrival, memory: ReadonlyMap<string, number>): number {
  const isReturn = arrival.navigationType === NavigationType.Pop || arrival.isBack;
  return isReturn ? (memory.get(arrival.pathname) ?? 0) : 0;
}
