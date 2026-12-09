// A mark, kept on the device, that the server reported this device gone. While it is set, the next
// registration starts over with FCM even without a tap; otherwise the refresh on the next visit would hand
// the server the same installation ID FCM has forgotten.
const START_OVER_KEY = 'sg.pushStartOver';

export function startOverNextTime(): void {
  try {
    localStorage.setItem(START_OVER_KEY, '1');
  } catch {
    // Storage can be off (private mode); a tap on "turn on" still starts over.
  }
}

export function isStartOverDue(): boolean {
  try {
    return localStorage.getItem(START_OVER_KEY) !== null;
  } catch {
    return false;
  }
}

export function clearStartOver(): void {
  try {
    localStorage.removeItem(START_OVER_KEY);
  } catch {
    // As above: without storage there is no mark to clear.
  }
}
