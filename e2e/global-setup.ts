// The functions emulator listens on its port before it has loaded the functions; a call in that gap gets a
// 404 without CORS headers, which the browser reports as a failed call. The
// tests start only once the emulator lists the callables.
const BACKENDS = 'http://127.0.0.1:5001/backends';
const WAIT_MS = 120_000;
const POLL_MS = 500;

type Backends = { backends?: { functionTriggers?: unknown[] }[] };

async function triggerCount(): Promise<number> {
  try {
    const response = await fetch(BACKENDS);
    if (!response.ok) return 0;
    const body = (await response.json()) as Backends;
    return (body.backends ?? []).reduce(
      (sum, backend) => sum + (backend.functionTriggers?.length ?? 0),
      0,
    );
  } catch {
    // Not listening yet: keep waiting.
    return 0;
  }
}

export default async function waitForFunctions(): Promise<void> {
  const deadline = Date.now() + WAIT_MS;
  while (Date.now() < deadline) {
    if ((await triggerCount()) > 0) return;
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
  throw new Error('The functions emulator did not load the functions in time');
}
