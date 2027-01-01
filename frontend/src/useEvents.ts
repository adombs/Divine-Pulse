import { useEffect, useRef, useState } from "react";
import { createEventHub, EVENT_NAMES, EventHandlers } from "./eventStream";
import { gameAssetsChanged, loadGameAssetsStatus } from "./gameAssets";
import { companionHeaders, companionRefused, isCompanion } from "./companion";
import { fetchEventSource } from "./fetchEventSource";

// A paired phone reads the stream with fetch, which can send its token; the PC's window keeps EventSource.
const openStream = () => (isCompanion()
  ? fetchEventSource("/api/events", companionHeaders, { onRefused: companionRefused })
  : new EventSource("/api/events"));

const hub = createEventHub(openStream, {
  game_assets: (data) => { if (gameAssetsChanged(data)) void loadGameAssetsStatus(true); },
});

/** Subscribes to the backend's Server-Sent Events (one connection shared by every caller). Returns whether the
 * stream is connected. */
export function useEvents(handlers: EventHandlers): boolean {
  const ref = useRef(handlers);
  ref.current = handlers;
  const [connected, setConnected] = useState(false);

  useEffect(() => hub.subscribe(
    Object.fromEntries(EVENT_NAMES.map((name) => [name, (data: unknown) => ref.current[name]?.(data)])),
    setConnected,
  ), []);

  return connected;
}
