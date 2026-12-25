/**
 * The event stream read with fetch, for a paired phone: `EventSource` can't send the token header. It behaves like
 * one for eventStream.ts (`EventSourceLike`): onopen, onerror, named events, and reconnecting after a drop, a few
 * seconds later. A 401 (the PC no longer knows the device) stops it for good.
 */
import type { EventSourceLike } from "./eventStream";

export const RETRY_MS = 3000;

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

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
} = {}): EventSourceLike {
  const doFetch: Fetch = options.fetch ?? ((u, init) => fetch(u, init));
  const setTimer = options.setTimer ?? ((run, ms) => setTimeout(run, ms));
  const clearTimer = options.clearTimer ?? ((timer) => clearTimeout(timer as ReturnType<typeof setTimeout>));
  const listeners = new Map<string, Set<EventListener>>();
  let closed = false;
  let abort: AbortController | null = null;
  let timer: unknown = null;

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
      closed = true;
      abort?.abort();
      if (timer !== null) clearTimer(timer);
    },
  };

  const fail = () => {
    (source.onerror as ((e: Event) => void) | null)?.(new Event("error"));
    if (!closed) timer = setTimer(() => { timer = null; void connect(); }, options.retryMs ?? RETRY_MS);
  };

  async function connect(): Promise<void> {
    if (closed) return;
    abort = new AbortController();
    let response: Response;
    try {
      response = await doFetch(url, { headers: { Accept: "text/event-stream", ...headers() }, signal: abort.signal, cache: "no-store" });
    } catch {
      if (!closed) fail();
      return;
    }
    if (response.status === 401 || response.status === 403) {
      closed = true;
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
