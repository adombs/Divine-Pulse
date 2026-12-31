/**
 * Phone companion, the phone's side: the app opened from the PC's local network address (not this computer's own)
 * keeps the token it got by pairing and sends it with every request. Without one, or once the PC stops accepting it,
 * the app shows the pairing page instead (CompanionPair.tsx).
 */

export const TOKEN_HEADER = "X-Divine-Pulse-Token";
const TOKEN_KEY = "divine-pulse-companion-token";
const LOOPBACK = new Set(["127.0.0.1", "localhost", "[::1]", "::1"]);

/** Whether this page was opened from another device, over the local network. */
export function isCompanion(hostname: string = globalThis.location?.hostname ?? "localhost"): boolean {
  return !LOOPBACK.has(hostname.toLowerCase());
}

/** Whether the active run is open. The PC asks for it to be loaded first; a phone can't load one (that is a change on
 * the PC), so it follows whichever run the PC has active. */
export function runIsOpen(activeRunId: string | null, loadedRunId: string | null, phone: boolean = isCompanion()): boolean {
  return activeRunId !== null && (phone || loadedRunId === activeRunId);
}

export function companionToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setCompanionToken(token: string | null): void {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch { /* private mode: pairing lasts this visit */ }
  listeners.forEach((listener) => listener());
}

/** The token header for a request from a paired phone; nothing on the PC. */
export function companionHeaders(): Record<string, string> {
  const token = isCompanion() ? companionToken() : null;
  return token ? { [TOKEN_HEADER]: token } : {};
}

const listeners = new Set<() => void>();

/** Told when the token is set or dropped. */
export function onCompanionTokenChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** A 401 on a phone: the PC no longer knows this device (unpaired, or the companion turned off). Back to pairing. */
export function companionRefused(status: number): void {
  if (status === 401 && isCompanion() && companionToken()) setCompanionToken(null);
}
