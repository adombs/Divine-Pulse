import test from "node:test";
import assert from "node:assert/strict";
import { fetchEventSource, parseEvents, RETRY_MS, SILENT_MS, STALE_MS } from "../src/fetchEventSource.ts";
import { fileURLToPath } from "node:url";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";
import { companionHeaders, isCompanion, runIsOpen, TOKEN_HEADER } from "../src/companion.ts";

test("the page is a phone's when it wasn't opened from this computer", () => {
  for (const host of ["localhost", "127.0.0.1", "[::1]", "LOCALHOST"]) assert.equal(isCompanion(host), false);
  assert.equal(isCompanion("192.168.1.50"), true);
  // On the PC (and in this test, with no page address) no token goes out.
  assert.deepEqual(companionHeaders(), {});
  assert.equal(TOKEN_HEADER, "X-Divine-Pulse-Token");
});

test("a phone has the PC's active run open without loading it", () => {
  assert.equal(runIsOpen("a", null, true), true);
  assert.equal(runIsOpen(null, null, true), false);
  // On the PC a run is open once it was loaded, and until another becomes active.
  assert.equal(runIsOpen("a", null, false), false);
  assert.equal(runIsOpen("a", "a", false), true);
  assert.equal(runIsOpen("b", "a", false), false);
});

test("Home on a phone shows the run open on the PC, and nothing to load or start", async () => {
  const server = await createServer({
    root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, watch: null }, esbuild: { jsx: "automatic" },
  });
  const run = (id, updated_at) => ({ id, name: `Run ${id}`, unit_count: 3, route: null, created_at: updated_at, updated_at, battle_count: 0, last_chapter: null, best_unit: null });
  const runs = [run("new", "2026-12-20T10:00:00Z"), run("active", "2026-12-01T10:00:00Z")];
  try {
    const { NavProvider } = await server.ssrLoadModule("/src/nav.tsx");
    const { Home } = await server.ssrLoadModule("/src/components/Home.tsx");
    const nav = { route: { page: "home" }, go() {}, back() {}, canBack: false };
    const render = (hostname, activeRunId, list = runs) => {
      globalThis.location = { hostname };
      try {
        return renderToStaticMarkup(h(NavProvider, { nav }, h(Home, { ready: true, runs: list, activeRunId, loaded: true, battleVersion: 0, toasts: { push() {} }, onSwitchRun: async () => {}, onRunsChanged() {} })));
      } finally { delete globalThis.location; }
    };
    const phone = render("192.168.1.50", "active");
    assert.match(phone, /Run active/);
    assert.doesNotMatch(phone, /Run new|LOAD A RUN|START A NEW RUN/);
    const none = render("192.168.1.50", null, []);
    assert.match(none, /Load a run on the PC/);
    assert.doesNotMatch(none, /new-run-name|START A NEW RUN/);
    const pc = render("127.0.0.1", "active");
    assert.match(pc, /Run new/);
    assert.match(pc, /LOAD A RUN/);
    assert.doesNotMatch(pc, /Load a run on the PC/);
  } finally { await server.close(); }
});

test("SSE text splits into named events, keeping a partial one for later", () => {
  const { events, rest } = parseEvents("event: hello\ndata: {\"notices\":[]}\n\n: keep-alive\n\nevent: battle\ndata: 1\r\ndata: 2\r\n\r\nevent: units_ch");
  assert.deepEqual(events, [{ name: "hello", data: "{\"notices\":[]}" }, { name: "battle", data: "1\n2" }]);
  assert.equal(rest, "event: units_ch");
});

function streamOf(chunks) {
  const encoder = new TextEncoder();
  return new ReadableStream({ start(controller) { chunks.forEach((c) => controller.enqueue(encoder.encode(c))); controller.close(); } });
}

test("the fetch reader sends the token, delivers events, and reconnects after a drop", async () => {
  const calls = [];
  const timers = [];
  const responses = [
    new Response(streamOf(["event: hello\ndata: {}\n\nevent: bat", "tle\ndata: 7\n\n"]), { status: 200 }),
    new Response(streamOf([]), { status: 200 }),
  ];
  const seen = [];
  let opened = 0, errors = 0;
  const source = fetchEventSource("/api/events", () => ({ [TOKEN_HEADER]: "t0k" }), {
    fetch: async (url, init) => { calls.push([url, init.headers]); return responses.shift() ?? new Response(null, { status: 500 }); },
    setTimer: (run, ms) => { timers.push([run, ms]); return timers.length; },
    clearTimer: () => {},
  });
  source.onopen = () => { opened += 1; };
  source.onerror = () => { errors += 1; };
  source.addEventListener("hello", (e) => seen.push(["hello", e.data]));
  source.addEventListener("battle", (e) => seen.push(["battle", e.data]));
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(seen, [["hello", "{}"], ["battle", "7"]]);
  assert.equal(calls[0][1][TOKEN_HEADER], "t0k");
  assert.equal(opened, 1);
  assert.equal(errors, 1);
  const retries = timers.filter(([, ms]) => ms === RETRY_MS);
  assert.equal(retries.length, 1);
  retries[0][0]();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(calls.length, 2);
  source.close();
});

test("a refused token stops the reader for good and says so", async () => {
  const refused = [];
  const timers = [];
  fetchEventSource("/api/events", () => ({}), {
    fetch: async () => new Response(null, { status: 401 }),
    onRefused: (status) => refused.push(status),
    setTimer: (run, ms) => { if (ms !== SILENT_MS) timers.push(run); return 1; },
    clearTimer: () => {},
  });
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(refused, [401]);
  assert.equal(timers.length, 0);
});

test("a network failure retries; closing stops it", async () => {
  const timers = [];
  let calls = 0;
  const source = fetchEventSource("/api/events", () => ({}), {
    fetch: async () => { calls += 1; throw new TypeError("offline"); },
    setTimer: (run, ms) => { if (ms !== SILENT_MS) timers.push(run); return timers.length; },
    clearTimer: () => {},
  });
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(timers.length, 1);
  source.close();
  timers[0]();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(calls, 1);
});

/** A reader on fake timers whose connections stay open and silent, as when the PC sleeps, until they are aborted. */
function silentReader({ offline = false } = {}) {
  const state = { calls: 0, time: 0, timers: new Map(), wake: null, woken: true, errors: 0, offline };
  let id = 0;
  state.source = fetchEventSource("/api/events", () => ({}), {
    fetch: async (_url, { signal }) => {
      state.calls += 1;
      if (state.offline) throw new TypeError("offline");
      return new Response(new ReadableStream({
        start(controller) { signal.addEventListener("abort", () => controller.error(new Error("aborted"))); },
      }), { status: 200 });
    },
    setTimer: (run, ms) => { id += 1; state.timers.set(id, { run, ms }); return id; },
    clearTimer: (timer) => state.timers.delete(timer),
    now: () => state.time,
    onWake: (wake) => { state.wake = wake; return () => { state.woken = false; }; },
  });
  state.source.onerror = () => { state.errors += 1; };
  state.waits = () => [...state.timers.values()].map((t) => t.ms);
  state.run = (ms) => {
    const [key, timer] = [...state.timers].find(([, t]) => t.ms === ms);
    state.timers.delete(key);
    timer.run();
  };
  return state;
}
const settle = () => new Promise((r) => setTimeout(r, 20));

test("a connection gone silent counts as a drop and reconnects at once", async () => {
  const s = silentReader();
  await settle();
  assert.deepEqual(s.waits(), [SILENT_MS]);
  s.run(SILENT_MS);
  await settle();
  assert.equal(s.errors, 1);
  assert.deepEqual(s.waits(), [0]);
  s.run(0);
  await settle();
  assert.equal(s.calls, 2);
  assert.deepEqual(s.waits(), [SILENT_MS]);
  s.source.close();
  assert.deepEqual(s.waits(), []);
  assert.equal(s.woken, false);
});

test("picking the phone up reconnects a stale connection, and leaves a live one alone", async () => {
  const s = silentReader();
  await settle();
  s.time = STALE_MS;
  s.wake();
  await settle();
  assert.equal(s.errors, 0);
  s.time = STALE_MS + 1;
  s.wake();
  await settle();
  assert.deepEqual(s.waits(), [0]);
  s.source.close();
});

test("picking the phone up while it waits to retry connects straight away, once", async () => {
  const s = silentReader({ offline: true });
  await settle();
  assert.deepEqual(s.waits(), [RETRY_MS]);
  s.offline = false;
  s.wake();
  s.wake();
  await settle();
  assert.equal(s.calls, 2);
  assert.deepEqual(s.waits(), [SILENT_MS]);
  s.source.close();
});
