// Back closes the open sheet instead of leaving the page. While at least one sheet is
// open, one extra history entry with the same URL sits on top; the phone's back button pops it and
// the top sheet closes. A sheet closed any other way (a button, Escape, the overlay) removes the entry
// itself, so the next back leaves the page in one step. React Router keeps its index in
// `history.state`, so the entry copies that state and only adds a marker.
const MARKER = 'shiftGridSheet';

type Layer = { close: () => void };

const layers: Layer[] = [];
let ownPops = 0;
let isLeaving = false;
let isListening = false;
let isReconcileQueued = false;
let popWaiters: (() => void)[] = [];

function currentState(): Record<string, unknown> {
  const state: unknown = window.history.state;
  return typeof state === 'object' && state !== null ? (state as Record<string, unknown>) : {};
}

function isEntryOnTop(): boolean {
  return currentState()[MARKER] === true;
}

function popOwnEntry(): void {
  ownPops += 1;
  window.history.back();
}

// `history.back()` is asynchronous, so a push in the same tick would be popped by it: changes are
// settled once, after React has committed, and never while one of our own pops is on its way.
function reconcile(): void {
  isReconcileQueued = false;
  if (ownPops > 0) return;
  if (layers.length === 0) {
    isLeaving = false;
    if (isEntryOnTop()) popOwnEntry();
    return;
  }
  if (!isLeaving && !isEntryOnTop()) {
    window.history.pushState({ ...currentState(), [MARKER]: true }, '');
  }
}

function queueReconcile(): void {
  if (isReconcileQueued) return;
  isReconcileQueued = true;
  setTimeout(reconcile, 0);
}

/** One of our own pops arrived: whoever waited for it goes on. */
function settleOwnPop(): void {
  ownPops -= 1;
  const waiters = popWaiters;
  popWaiters = [];
  for (const resolve of waiters) resolve();
  queueReconcile();
}

function onPopState(): void {
  if (ownPops > 0) {
    settleOwnPop();
    return;
  }
  if (isEntryOnTop()) {
    // Forward onto an entry left by a sheet that is gone: step back over it.
    if (layers.length === 0) popOwnEntry();
    return;
  }
  layers.at(-1)?.close();
  // A sheet that stays open (its owner ignored the close) gets its entry back.
  queueReconcile();
}

/** Registers an open sheet; the returned function unregisters it when the sheet closes. */
export function openSheetLayer(close: () => void): () => void {
  if (!isListening) {
    window.addEventListener('popstate', onPopState);
    isListening = true;
  }
  const layer: Layer = { close };
  layers.push(layer);
  queueReconcile();
  return () => {
    const index = layers.indexOf(layer);
    if (index !== -1) layers.splice(index, 1);
    queueReconcile();
  };
}

/**
 * Removes the open sheet's history entry before a sheet's action moves to another page, so the
 * navigation (a `replace` especially) acts on the page's own entry, not on the sheet's.
 */
export function leaveSheet(): Promise<void> {
  // A pop already on its way still shows the entry on top; wait for it rather than pop twice.
  if (ownPops === 0 && !isEntryOnTop()) return Promise.resolve();
  isLeaving = true;
  return new Promise((resolve) => {
    popWaiters.push(resolve);
    if (ownPops === 0) popOwnEntry();
  });
}
