import test from "node:test";
import assert from "node:assert/strict";
import { addTrack, customPlan, mixPiece, soundPlan } from "../src/exporting/soundtrack.ts";

// A theme of 10 samples at 1 Hz, looping samples 4 to 8 (4 long): the audio is its own index.
const audio = { sampleRate: 1, length: 10, duration: 10 };
const theme = { id: "a", file: "a.ogg", rate: 1, channels: 1, samples: 10, loop_start: 4, loop_length: 4 };
const input = [Array.from({ length: 10 }, (_, i) => i + 1)];
const render = (seconds, volume) => {
  const plan = soundPlan(theme, audio, seconds, volume);
  const out = [new Float32Array(plan.total)];
  mixPiece(input, out, 0, plan);
  return Array.from(out[0]);
};

test("the theme plays from its start, then round its loop", () => {
  assert.deepEqual(render(20, 1).slice(0, 14), [1, 2, 3, 4, 5, 6, 7, 8, 5, 6, 7, 8, 5, 6]);
});

test("the end fades out to silence, from the volume set", () => {
  const out = render(9, 0.5); // fades over the last 2.5 s, from sample 6.5
  assert.equal(out[5], input[0][5] * 0.5);
  assert.ok(out[7] < out[6] && out[8] < out[7] && out[8] >= 0);
  assert.ok(Math.abs(out[8] - 5 * 0.5 * 0.4) < 1e-6); // the last sample (the loop's 5), 1.5 of the 2.5 s into the fade
});

test("a theme without a loop ends in silence", () => {
  const plan = soundPlan({ ...theme, loop_length: 0 }, audio, 12, 1);
  const out = [new Float32Array(plan.total)];
  mixPiece(input, out, 0, plan);
  assert.equal(out[0][9], 10);
  assert.deepEqual(Array.from(out[0].slice(10)), [0, 0]);
});

test("a piece in the middle is the same as that part of the whole", () => {
  const plan = soundPlan(theme, audio, 20, 0.8);
  const whole = [new Float32Array(plan.total)];
  mixPiece(input, whole, 0, plan);
  const piece = [new Float32Array(5)];
  mixPiece(input, piece, 7, plan);
  assert.deepEqual(Array.from(piece[0]), Array.from(whole[0].slice(7, 12)));
});

// --- The player's own audio ---

const mixCustom = (length, seconds, volume = 1) => {
  const plan = customPlan({ sampleRate: 1, length }, seconds, volume);
  const out = [new Float32Array(plan.total)];
  mixPiece([Array.from({ length }, (_, i) => i + 1)], out, 0, plan);
  return Array.from(out[0]);
};

test("your own audio shorter than the video loops from its start", () => {
  assert.deepEqual(mixCustom(4, 12).slice(0, 9), [1, 2, 3, 4, 1, 2, 3, 4, 1]);
});

test("your own audio longer than the video is cut at the video's end, with a one second fade-out", () => {
  const out = mixCustom(100, 10);
  assert.equal(out.length, 10);
  assert.deepEqual(out.slice(0, 9), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assert.equal(customPlan({ sampleRate: 1, length: 100 }, 10, 1).fadeStart, 9);
});

test("your own audio follows the volume set, and a very short video still fades", () => {
  assert.equal(mixCustom(4, 3, 0.5)[0], 0.5);
  const plan = customPlan({ sampleRate: 1, length: 4 }, 2, 1);
  assert.ok(plan.fadeStart < 2 && plan.fadeStart > 0);
});

test("the fade-out takes the last second to reach silence", () => {
  const plan = customPlan({ sampleRate: 10, length: 1000 }, 4, 1);
  const out = [new Float32Array(plan.total)];
  mixPiece([new Float32Array(1000).fill(1)], out, 0, plan);
  assert.equal(out[0][29], 1);
  assert.ok(out[0][35] < 0.6 && out[0][35] > 0.4);
  assert.ok(out[0][39] < 0.2);
});

test("music and uploaded audio mix with independent volume and looping", () => {
  const music = [new Float32Array(6)];
  const own = [new Float32Array(6)];
  mixPiece([[1, 1, 1, 1]], music, 0, customPlan({ sampleRate: 1, length: 4 }, 6, 0.25));
  mixPiece([[1, 0]], own, 0, customPlan({ sampleRate: 1, length: 2 }, 6, 0.5));
  addTrack(music, own);
  assert.deepEqual(Array.from(music[0].slice(0, 4)), [0.75, 0.25, 0.75, 0.25]);
});

test("an export's file name drops what Windows refuses and is never empty", async () => {
  const { safeFilename } = await import("../src/exporting/save.ts");
  assert.equal(safeFilename("Ironman: run #3"), "Ironman run #3");
  assert.equal(safeFilename('a<b>c"d/e\\f|g?h*i'), "a b c d e f g h i");
  assert.equal(safeFilename("tab\there\nnewline"), "tab here newline");
  assert.equal(safeFilename("Blue Lions..."), "Blue Lions");
  assert.equal(safeFilename("  spaced   out  . "), "spaced out");
  for (const empty of ["", "   ", "...", "???", ":"]) assert.equal(safeFilename(empty), "Divine Pulse", JSON.stringify(empty));
  assert.equal(safeFilename("Byleth's Ashen Wolves"), "Byleth's Ashen Wolves");
});

// music.ts: which theme plays, the imported music list, and a player's own audio file. Its imports have no extension,
// so it is loaded from its source with them pointed at the real modules; fetch and Web Audio are stubbed. Made-up data.
const { readFileSync } = await import("node:fs");
const { stripTypeScriptTypes } = await import("./strip-types.mjs");
const assetsUrl = new URL("../src/gameAssets.ts", import.meta.url).href;
const assets = await import(assetsUrl);
const musicSource = readFileSync(new URL("../src/exporting/music.ts", import.meta.url), "utf8")
  .replace('"../gameAssets"', JSON.stringify(assetsUrl))
  .replace('"./soundtrack"', JSON.stringify(new URL("../src/exporting/soundtrack.ts", import.meta.url).href));
const music = await import(`data:text/javascript,${encodeURIComponent(stripTypeScriptTypes(musicSource))}`);

/** Stands in for Web Audio's AudioBuffer: one Float32Array a channel. */
class FakeBuffer {
  constructor({ length, numberOfChannels, sampleRate }) {
    Object.assign(this, { length, numberOfChannels, sampleRate, duration: length / sampleRate });
    this.channels = Array.from({ length: numberOfChannels }, () => new Float32Array(length));
  }
  getChannelData(c) { return this.channels[c]; }
  copyToChannel(source, c) { this.channels[c].set(source); }
}
const counting = (fill = (i) => i + 1, length = 8, sampleRate = 4) => {
  const buffer = new FakeBuffer({ length, numberOfChannels: 1, sampleRate });
  buffer.channels[0].forEach((_, i) => { buffer.channels[0][i] = fill(i); });
  return buffer;
};

/** Runs `body` with fetch, OfflineAudioContext, AudioBuffer and object URLs replaced, and puts them back after. */
async function withStubs({ fetch, decode = async () => counting() }, body) {
  const saved = { fetch: globalThis.fetch, context: globalThis.OfflineAudioContext, buffer: globalThis.AudioBuffer, create: URL.createObjectURL, revoke: URL.revokeObjectURL };
  const revoked = [];
  globalThis.fetch = fetch;
  globalThis.OfflineAudioContext = class { decodeAudioData(bytes) { return decode(bytes); } };
  globalThis.AudioBuffer = FakeBuffer;
  URL.createObjectURL = (file) => `blob:${file.name}`;
  URL.revokeObjectURL = (url) => revoked.push(url);
  try { return await body(revoked); } finally {
    globalThis.fetch = saved.fetch;
    globalThis.OfflineAudioContext = saved.context;
    globalThis.AudioBuffer = saved.buffer;
    URL.createObjectURL = saved.create;
    URL.revokeObjectURL = saved.revoke;
  }
}

/** The game files' status as the backend reports it, then music.json's reply (or a function of the requested URL). */
async function imported(available, musicJson, created = String(Math.random())) {
  const requests = [];
  globalThis.fetch = async (url) => {
    requests.push(url);
    if (url === "/api/game-assets/status") return { ok: true, json: async () => ({ available, created }) };
    return { ok: true, json: async () => musicJson };
  };
  await assets.loadGameAssetsStatus(true);
  return requests;
}

const rain = { id: "t1", file: "audio/bgm/t1.ogg", rate: 4, channels: 1, samples: 8, loop_start: 0, loop_length: 8, title: "One", group: "Part I" };
const stormy = { ...rain, id: "t2", title: "Two", thunder: { ...rain, id: "t2-thunder", file: "audio/bgm/t2-thunder.ogg" } };

test("the Thunder version plays only when the theme has one", () => {
  assert.equal(music.recording(stormy, "thunder").id, "t2-thunder");
  assert.equal(music.recording(stormy, "rain"), stormy);
  assert.equal(music.recording(rain, "thunder"), rain);
});

test("a battle plays its own theme, and the first theme when the battle isn't known", () => {
  const list = { themes: [rain, stormy], scenarios: { 12: "t2", 13: "gone" } };
  assert.equal(music.defaultTheme(list, 12).id, "t2");
  assert.equal(music.defaultTheme(list, 0).id, "t1");
  assert.equal(music.defaultTheme(list, 13).id, "t1");
  assert.equal(music.defaultTheme(list, null).id, "t1");
  assert.equal(music.defaultTheme(list, undefined).id, "t1");
});

test("the music list is read from the imported game files, and is absent when they aren't there or it is damaged", async () => {
  const original = globalThis.fetch;
  try {
    let requests = await imported(false, { tracks: [rain] });
    assert.equal(await music.loadMusic(), null);
    assert.deepEqual(requests, ["/api/game-assets/status"], "no request for music.json without imported files");

    requests = await imported(true, { tracks: [rain, stormy], scenarios: { 5: "t2" } });
    assert.deepEqual(await music.loadMusic(), { themes: [rain, stormy], scenarios: { 5: "t2" } });
    assert.equal(requests.at(-1), "/game-assets/data/music.json");

    await imported(true, { tracks: [rain] });
    assert.deepEqual(await music.loadMusic(), { themes: [rain], scenarios: {} }, "an import without scenarios plays the first theme everywhere");
    for (const damaged of [{}, { tracks: [] }, { tracks: "t1" }, [rain]]) {
      await imported(true, damaged);
      assert.equal(await music.loadMusic(), null, JSON.stringify(damaged));
    }
  } finally {
    globalThis.fetch = original;
  }
});

test("a theme's audio is fetched once, said by name when it can't be read, and tried again next time", async () => {
  let fetches = 0, ok = false;
  await withStubs({ fetch: async (url) => { fetches++; return ok ? { ok: true, arrayBuffer: async () => new ArrayBuffer(1) } : { ok: false, status: 404, url }; } }, async () => {
    await assert.rejects(music.themeAudio(rain), /audio\/bgm\/t1\.ogg couldn't be read \(404\)\. Reprocess your game files\./);
    ok = true;
    const [first, second] = await Promise.all([music.themeAudio(rain), music.themeAudio(rain)]);
    assert.equal(first, second);
    assert.equal(fetches, 2, "the failed attempt isn't kept, and the good one is shared");
  });
});

test("a theme's soundtrack comes a second at a time, and its decoded audio is let go at the end", async () => {
  let fetches = 0;
  await withStubs({ fetch: async () => { fetches++; return { ok: true, arrayBuffer: async () => new ArrayBuffer(1) }; } }, async () => {
    const pieces = [];
    for await (const piece of music.soundtrack({ ...rain, id: "t3" }, 3, 1)) pieces.push(piece);
    assert.deepEqual(pieces.map((p) => p.length), [4, 4, 4], "3 s at 4 Hz, in pieces of 4 samples");
    assert.deepEqual(Array.from(pieces[0].getChannelData(0)), [1, 2, 3, 4], "the theme from its start, at full volume before the fade");
    await music.themeAudio({ ...rain, id: "t3" });
    assert.equal(fetches, 2, "fetched again after the soundtrack finished");
  });
});

test("a player's own audio file is refused when too big, unreadable or silent, and cut to 20 minutes when longer", async () => {
  const file = (name, size = 10) => ({ name, size, arrayBuffer: async () => new ArrayBuffer(size) });
  let decoded = null;
  await withStubs({ fetch: async () => assert.fail("no fetch"), decode: async () => { if (!decoded) throw new Error("bad"); return decoded; } }, async (revoked) => {
    await assert.rejects(music.loadCustomAudio(file("huge.wav", music.CUSTOM_MAX_BYTES + 1)), { message: "huge.wav is bigger than 150 MB. Choose a shorter recording." });
    await assert.rejects(music.loadCustomAudio(file("notes.txt")), { message: "notes.txt couldn't be read as audio. Try an MP3, M4A, OGG, WAV or FLAC file." });
    decoded = new FakeBuffer({ length: 0, numberOfChannels: 2, sampleRate: 48000 });
    await assert.rejects(music.loadCustomAudio(file("empty.mp3")), { message: "empty.mp3 has no sound in it." });

    decoded = counting((i) => i % 7, 30, 4);
    const short = await music.loadCustomAudio(file("short.ogg"));
    assert.equal(short.buffer, decoded, "a short file is kept as decoded");
    assert.deepEqual({ name: short.name, duration: short.duration, url: short.url }, { name: "short.ogg", duration: 7.5, url: "blob:short.ogg" });

    decoded = counting((i) => i % 5, music.CUSTOM_KEEP + 3, 1);
    const long = await music.loadCustomAudio(file("long.flac"));
    assert.equal(long.buffer.length, music.CUSTOM_KEEP);
    assert.equal(long.duration, music.CUSTOM_KEEP + 3, "the file's own length is still reported");
    assert.deepEqual(Array.from(long.buffer.getChannelData(0).subarray(0, 6)), [0, 1, 2, 3, 4, 0]);

    music.releaseCustomAudio(null);
    music.releaseCustomAudio(long);
    assert.deepEqual(revoked, ["blob:long.flac"]);
  });
});
