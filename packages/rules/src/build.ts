// An old cached app must not talk to a newer server as if nothing changed. Every call carries the
// client's build number; the server answers `STALE_CLIENT` below its minimum and the app asks to refresh.
// Raise CLIENT_BUILD with every change to a callable's input or answer; raise MIN_CLIENT_BUILD to the same
// number only when older clients would misbehave.

/** The build number this code sends when it runs as the web app. */
export const CLIENT_BUILD = 3;
/** The oldest client build the functions still serve. */
export const MIN_CLIENT_BUILD = 2;
