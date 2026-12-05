import test from "node:test";
import assert from "node:assert/strict";
import { kindOfExport } from "../src/fileDrop.ts";

test("a dropped export is recognised by its format", () => {
  for (const kind of ["run", "battles", "ruleset", "plans"]) {
    assert.equal(kindOfExport({ format: `divine-pulse-${kind}`, version: 1 }), kind);
  }
  assert.equal(kindOfExport([]), "ruleset");
});

test("anything else is refused", () => {
  for (const payload of [null, 3, "run", {}, { format: "toString" }, { format: "other" }]) {
    assert.throws(() => kindOfExport(payload), /exported by Divine Pulse/);
  }
});
