import assert from "node:assert/strict";
import test, { after } from "node:test";
import { safeFilename, saveFiles, savesNatively } from "../src/exporting/save.ts";

const MIB = 1024 * 1024;

// This file runs inside test-team-export-view.mjs: leave no stand-in window behind for the tests after it.
after(() => { delete globalThis.window; delete globalThis.document; });

/** A stand-in for the desktop window's bridge (desktop.py ExportDialogs): records what the page sends. */
function desktop({ token = "t1", failAt = -1 } = {}) {
  const calls = { begun: [], pieces: [], finished: [], cancelled: [] };
  const api = {
    begin_media_save: async (kind, names) => { calls.begun.push([kind, names]); return token; },
    write_media_chunk: async (tok, index, data) => {
      if (calls.pieces.length === failAt) throw new Error("disk full");
      calls.pieces.push([tok, index, data]);
      return true;
    },
    finish_media_save: async (tok) => { calls.finished.push(tok); return [`C:/out/${tok}`]; },
    cancel_media_save: async (tok) => { calls.cancelled.push(tok); return true; },
  };
  globalThis.window = { pywebview: { api }, setTimeout: () => 0 };
  return calls;
}

const bytesOf = (pieces, index) => Buffer.concat(pieces.filter(([, i]) => i === index).map(([, , data]) => Buffer.from(data, "base64")));
const blobOf = (bytes) => new Blob([bytes]);

test("a file over 3 MiB goes over in two pieces, in order, and arrives whole", async () => {
  const calls = desktop();
  // Every byte value, and runs far longer than the 32 KiB batches the base64 encoding works in.
  const video = new Uint8Array(3 * MIB + 70_000).map((_, i) => (i * 7 + (i >> 15)) & 0xff);
  assert.equal(savesNatively(), true);
  assert.deepEqual(await saveFiles("mp4", [{ name: "Replay.mp4", blob: blobOf(video) }]), ["C:/out/t1"]);
  assert.deepEqual(calls.begun, [["mp4", ["Replay.mp4"]]]);
  assert.equal(calls.pieces.length, 2);
  assert.equal(Buffer.from(calls.pieces[0][2], "base64").length, 3 * MIB);
  assert.ok(bytesOf(calls.pieces, 0).equals(Buffer.from(video)));
  assert.deepEqual(calls.finished, ["t1"]);
  assert.deepEqual(calls.cancelled, []);
});

test("several files keep their own index", async () => {
  const calls = desktop();
  const a = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1]), b = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 2, 3]);
  await saveFiles("png", [{ name: "Team loadouts.png", blob: blobOf(a) }, { name: "Team stats.png", blob: blobOf(b) }]);
  assert.deepEqual(calls.begun, [["png", ["Team loadouts.png", "Team stats.png"]]]);
  assert.ok(bytesOf(calls.pieces, 0).equals(Buffer.from(a)));
  assert.ok(bytesOf(calls.pieces, 1).equals(Buffer.from(b)));
});

test("a cancelled dialog returns null and sends nothing", async () => {
  const calls = desktop({ token: null });
  assert.equal(await saveFiles("png", [{ name: "x.png", blob: blobOf(new Uint8Array(10)) }]), null);
  assert.deepEqual(calls.pieces, []);
  assert.deepEqual(calls.finished, []);
});

test("a piece that fails cancels the save and passes the error on", async () => {
  const calls = desktop({ failAt: 1 });
  const video = new Uint8Array(3 * MIB + 10);
  await assert.rejects(saveFiles("mp4", [{ name: "Replay.mp4", blob: blobOf(video) }]), /disk full/);
  assert.equal(calls.pieces.length, 1);
  assert.deepEqual(calls.cancelled, ["t1"]);
  assert.deepEqual(calls.finished, []);
});

test("a failed cancel doesn't hide the first error", async () => {
  const calls = desktop({ failAt: 0 });
  globalThis.window.pywebview.api.cancel_media_save = async () => { calls.cancelled.push("tried"); throw new Error("gone"); };
  await assert.rejects(saveFiles("png", [{ name: "x.png", blob: blobOf(new Uint8Array(4)) }]), /disk full/);
  assert.deepEqual(calls.cancelled, ["tried"]);
});

test("without the desktop window, each file is downloaded through a link", async () => {
  const clicked = [];
  const revoke = [];
  globalThis.window = { setTimeout: (fn) => { revoke.push(fn); return 0; } };
  const body = { appendChild: () => undefined };
  globalThis.document = {
    body,
    createElement: () => ({ click() { clicked.push([this.download, this.href]); }, remove() {} }),
  };
  const created = [];
  const { createObjectURL, revokeObjectURL } = URL;
  URL.createObjectURL = () => { created.push(`blob:${created.length}`); return created.at(-1); };
  URL.revokeObjectURL = (url) => created.splice(created.indexOf(url), 1);
  try {
    assert.equal(savesNatively(), false);
    const saved = await saveFiles("png", [{ name: "a.png", blob: blobOf(new Uint8Array(1)) }, { name: "b.png", blob: blobOf(new Uint8Array(2)) }]);
    assert.deepEqual(saved, ["a.png", "b.png"]);
    assert.deepEqual(clicked, [["a.png", "blob:0"], ["b.png", "blob:1"]]);
    revoke.forEach((fn) => fn()); // the links' addresses are let go later, not while the download starts
    assert.deepEqual(created, []);
  } finally {
    URL.createObjectURL = createObjectURL;
    URL.revokeObjectURL = revokeObjectURL;
    delete globalThis.document;
  }
});

test("safeFilename takes out what Windows refuses", () => {
  assert.equal(safeFilename('Run: "Blue Lions" <Maddening>?'), "Run Blue Lions Maddening");
  assert.equal(safeFilename("a/b\\c|d*e"), "a b c d e");
  assert.equal(safeFilename("tab\there\u0001"), "tab here");
  assert.equal(safeFilename("Ends with dots... "), "Ends with dots");
  assert.equal(safeFilename("???"), "Divine Pulse");
  assert.equal(safeFilename("Edelgard's run (2)"), "Edelgard's run (2)");
});
