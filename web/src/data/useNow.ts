// The time the member screens judge by: the stage that is running and the self-cancel cutoff move
// with the clock, so the screen re-reads it every half minute instead of waiting for the dispatcher.
// The server decides with its own clock; this only keeps what the screen offers current.
import { useEffect, useState } from 'react';

const TICK_MS = 30_000;

export function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(Date.now());
    }, TICK_MS);
    return () => {
      window.clearInterval(timer);
    };
  }, []);
  return now;
}
