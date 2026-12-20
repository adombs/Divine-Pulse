import test from "node:test";
import assert from "node:assert/strict";
import { companionHeaders, isCompanion, TOKEN_HEADER } from "../src/companion.ts";
import { fetchEventSource, parseEvents } from "../src/fetchEventSource.ts";

test("the page is a phone's when it wasn't opened from this computer", () => {
  for (const host of ["localhost", "127.0.0.1", "[::1]", "LOCALHOST"]) assert.equal(isCompanion(host), false);
  assert.equal(isCompanion("192.168.1.50"), true);
  // On the PC (and in this test, with no page address) no token goes out.
  assert.deepEqual(companionHeaders(), {});
  assert.equal(TOKEN_HEADER, "X-Divine-Pulse-Token");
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
  assert.equal(timers.length, 1);
  assert.equal(timers[0][1], 3000);
  timers[0][0]();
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
    setTimer: (run) => { timers.push(run); return 1; },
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
    setTimer: (run) => { timers.push(run); return timers.length; },
    clearTimer: () => {},
  });
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(timers.length, 1);
  source.close();
  timers[0]();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(calls, 1);
});
