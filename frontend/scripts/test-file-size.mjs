import test from "node:test";
import assert from "node:assert/strict";
import { fileSize } from "../src/format.ts";

test("sizes on disk read as file managers show them", () => {
  assert.equal(fileSize(0), "0 KB");
  assert.equal(fileSize(200), "1 KB");
  assert.equal(fileSize(812 * 1024), "812 KB");
  assert.equal(fileSize(4.2 * 1024 * 1024), "4.2 MB");
  assert.equal(fileSize(21 * 1024 * 1024), "21 MB");
  assert.equal(fileSize(1.25 * 1024 ** 3), "1.3 GB");
  assert.equal(fileSize(Number.NaN), "0 KB");
});
