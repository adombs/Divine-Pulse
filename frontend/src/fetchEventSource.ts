/**
 * The event stream read with fetch, for a paired phone: `EventSource` can't send the token header. It behaves like
 * one for eventStream.ts (`EventSourceLike`): onopen, onerror, named events, and reconnecting after a drop, a few
 * seconds later. A 401 (the PC no longer knows the device) stops it for good.
 *
 * When the phone or the PC sleeps, a connection can be dead without anyone saying so. The PC sends something at least
 * every 15 seconds (`/api/events`'s keep-alive), so a longer silence counts as a drop; and picking the phone up again
 * reconnects at once instead of waiting for that.
 */
import type { EventSourceLike } from "./eventStream";

export const RETRY_MS = 3000;
/** Silence that counts as a drop: more than two keep-alives missed. */
export const SILENT_MS = 40_000;
/** Silence that is enough to reconnect when the phone wakes: one keep-alive missed. */
export const STALE_MS = 20_000;

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

/** Calls `wake` when the page is shown again or the network comes back. Returns how to stop. */
function onPageWake(wake: () => void): () => void {
  if (typeof document === "undefined" || typeof window === "undefined") return () => {};
  const shown = () => { if (document.visibilityState === "visible") wake(); };
  document.addEventListener("visibilitychange", shown);
  window.addEventListener("pageshow", wake);
  window.addEventListener("online", wake);
  return () => {
    document.removeEventListener("visibilitychange", shown);
    window.removeEventListener("pageshow", wake);
    window.removeEventListener("online", wake);
  };
}

/** Split SSE text into complete events, returning them and what is left over (a partial event). */
export function parseEvents(buffer: string): { events: { name: string; data: string }[]; rest: string } {
  const events: { name: string; data: string }[] = [];
  const blocks = buffer.replace(/\r\n?/g, "\n").split("\n\n");
  const rest = blocks.pop() ?? "";
  for (const block of blocks) {
    let name = "message";
    const data: string[] = [];
    for (const line of block.split("\n")) {
      if (!line || line.startsWith(":")) continue;
      const colon = line.indexOf(":");
      const field = colon < 0 ? line : line.slice(0, colon);
      const value = colon < 0 ? "" : line.slice(colon + 1).replace(/^ /, "");
      if (field === "event") name = value;
      else if (field === "data") data.push(value);
    }
    if (data.length || name !== "message") events.push({ name, data: data.join("\n") });
  }
  return { events, rest };
}

export function fetchEventSource(url: string, headers: () => Record<string, string>, options: {
  fetch?: Fetch;
  retryMs?: number;
  onRefused?: (status: number) => void;
  setTimer?: (run: () => void, ms: number) => unknown;
  clearTimer?: (timer: unknown) => void;
  now?: () => number;
  onWake?: (wake: () => void) => () => void;
} = {}): EventSourceLike {
  const doFetch: Fetch = options.fetch ?? ((u, init) => fetch(u, init));
  const setTimer = options.setTimer ?? ((run, ms) => setTimeout(run, ms));
  const clearTimer = options.clearTimer ?? ((timer) => clearTimeout(timer as ReturnType<typeof setTimeout>));
  const now = options.now ?? Date.now;
  const listeners = new Map<string, Set<EventListener>>();
  let closed = false;
  let abort: AbortController | null = null;
  let timer: unknown = null;
  let silence: unknown = null;
  let lastHeard = now();
  let hurry = false;  // this drop is ours, to reconnect at once

  const source: EventSourceLike = {
    onopen: null,
    onerror: null,
    addEventListener(name, listener) {
      if (!listeners.has(name)) listeners.set(name, new Set());
      listeners.get(name)!.add(listener);
    },
    removeEventListener(name, listener) {
      listeners.get(name)?.delete(listener);
    },
    close() {
      stop();
      abort?.abort();
      if (timer !== null) clearTimer(timer);
    },
  };

  const quiet = () => {
    if (silence !== null) clearTimer(silence);
    silence = null;
  };
  const stop = () => {
    closed = true;
    quiet();
    stopWaking();
  };
  const heard = () => {
    lastHeard = now();
    quiet();
    silence = setTimer(() => { silence = null; reconnectNow(); }, SILENT_MS);
  };
  /** Ends the current connection (a failed read); `fail` then opens the next one without the usual wait. */
  const reconnectNow = () => {
    hurry = true;
    abort?.abort();
  };
  const stopWaking = (options.onWake ?? onPageWake)(() => {
    if (closed) return;
    if (timer !== null) {
      clearTimer(timer);
      timer = null;
      void connect();
    } else if (now() - lastHeard > STALE_MS) reconnectNow();
  });

  const fail = () => {
    quiet();
    const wait = hurry ? 0 : options.retryMs ?? RETRY_MS;
    hurry = false;
    (source.onerror as ((e: Event) => void) | null)?.(new Event("error"));
    if (!closed) timer = setTimer(() => { timer = null; void connect(); }, wait);
  };

  async function connect(): Promise<void> {
    if (closed) return;
    abort = new AbortController();
    heard();
    let response: Response;
    try {
      response = await doFetch(url, { headers: { Accept: "text/event-stream", ...headers() }, signal: abort.signal, cache: "no-store" });
    } catch {
      if (!closed) fail();
      return;
    }
    if (response.status === 401 || response.status === 403) {
      stop();
      (source.onerror as ((e: Event) => void) | null)?.(new Event("error"));
      options.onRefused?.(response.status);
      return;
    }
    if (!response.ok || !response.body) {
      fail();
      return;
    }
    (source.onopen as ((e: Event) => void) | null)?.(new Event("open"));
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        heard();
        buffer += decoder.decode(value, { stream: true });
        const parsed = parseEvents(buffer);
        buffer = parsed.rest;
        for (const { name, data } of parsed.events) {
          const event = new MessageEvent(name, { data });
          listeners.get(name)?.forEach((listener) => listener(event));
        }
      }
    } catch { /* dropped, or closed by us */ }
    if (!closed) fail();
  }

  void connect();
  return source;
}
