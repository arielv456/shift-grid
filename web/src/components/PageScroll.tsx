// Where a page opens: forward at its top, back where it was left (scrollMemory.ts). The app
// does this itself rather than leave back to the browser: a phone's browser restores before the returned
// page has its content, so the position falls to the top. A change of the search only (a tab, a guide
// step) and a sheet's own history entry keep the path and are left alone.
import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import { useLocation, useNavigationType } from 'react-router';
import { isBackState, scrollTarget } from './scrollMemory.ts';

/**
 * How long a returned page's position is held while its content arrives: a placeholder swapped for
 * the content shortens the page for a moment, and the browser drops the position to fit.
 */
const HOLD_MS = 3000;
/** The person's own scrolling, tapping or typing ends the hold at once. */
const INTERRUPTIONS = ['touchstart', 'pointerdown', 'wheel', 'keydown'] as const;
/**
 * When the shown page's position is noted: as it scrolls, and as it is left, by a tap (captured
 * before a link navigates) or by back. The scroll event comes on the next frame, so a tap right
 * after a scroll would otherwise leave the older position behind.
 */
const REMEMBER_ON = ['scroll', 'click', 'popstate'] as const;
const CAPTURE = { capture: true, passive: true } as const;

export function PageScroll(): null {
  const location = useLocation();
  const navigationType = useNavigationType();
  const memory = useRef(new Map<string, number>());
  const shownPath = useRef(location.pathname);
  useScrollMemory(memory, shownPath);
  useLayoutEffect(() => {
    if (shownPath.current === location.pathname) return;
    shownPath.current = location.pathname;
    const isBack = isBackState(location.state);
    const arrival = { navigationType, isBack, pathname: location.pathname };
    return holdScroll(scrollTarget(arrival, memory.current));
  }, [location.pathname, location.state, navigationType]);
  return null;
}

/** Remembers the shown page's position (REMEMBER_ON); the browser no longer restores on its own. */
function useScrollMemory(
  memory: RefObject<Map<string, number>>,
  shownPath: RefObject<string>,
): void {
  useEffect(() => {
    window.history.scrollRestoration = 'manual';
    const remember = (): void => {
      memory.current.set(shownPath.current, window.scrollY);
    };
    for (const type of REMEMBER_ON) window.addEventListener(type, remember, CAPTURE);
    return () => {
      for (const type of REMEMBER_ON) window.removeEventListener(type, remember, CAPTURE);
    };
  }, [memory, shownPath]);
}

/**
 * Scrolls to `target`. A position below the top is then held each frame (HOLD_MS), so a page whose
 * content is still arriving ends there; the returned function ends the hold.
 */
function holdScroll(target: number): () => void {
  window.scrollTo(0, target);
  return target === 0 ? () => undefined : startHold(target);
}

function startHold(target: number): () => void {
  const deadline = performance.now() + HOLD_MS;
  const stop = (): void => {
    cancelAnimationFrame(frame);
    listenForInterruption(stop, false);
  };
  const step = (): void => {
    scrollToward(target);
    if (performance.now() < deadline) frame = requestAnimationFrame(step);
    else stop();
  };
  // holdScroll has just scrolled; the hold starts from the next frame.
  let frame = requestAnimationFrame(step);
  listenForInterruption(stop, true);
  return stop;
}

/** Scrolls as near `target` as the page's height allows, when not there already. */
function scrollToward(target: number): void {
  const room = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
  const wanted = Math.min(target, room);
  // A phone's scroll position can be fractional; a pixel off is there.
  if (Math.abs(window.scrollY - wanted) > 1) window.scrollTo(0, wanted);
}

function listenForInterruption(stop: () => void, isOn: boolean): void {
  for (const type of INTERRUPTIONS) {
    if (isOn) window.addEventListener(type, stop, { passive: true });
    else window.removeEventListener(type, stop);
  }
}
