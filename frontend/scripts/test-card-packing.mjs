import test from "node:test";
import assert from "node:assert/strict";
import { MAX_PACKS, packColumns, shouldPack } from "../src/components/cardPacking.ts";

// A card as the browser draws it: measure the pieces where they are, pack, draw again, until nothing changes. The
// battalion line (the last piece) is 8 px taller under another piece than at the top of a column: the layout that
// flipped Export Team for ever (#365) when its line sat right on the column's edge.
function settle(heightsIn) {
  const passes = { packed: [] };
  let columns = [[0, 1, 2, 3]];
  for (let render = 0; render < 50; render++) {
    const heights = heightsIn(columns);
    if (!shouldPack(passes, heights)) return { columns, renders: render + 1 };
    const next = packColumns(heights, [false, true, false, false], heights[0]);
    if (JSON.stringify(next) === JSON.stringify(columns)) return { columns, renders: render + 1 };
    columns = next;
  }
  return { columns, renders: Infinity };
}

test("a card whose last piece changes height with its column settles", () => {
  // head 100, a title 20, a line 30, then the battalion: 40 at a column's top, 48 under the line. Room is 100.
  const flipping = (columns) => {
    const top = columns.some((c) => c[0] === 3);
    return [100, 20, 30, top ? 40 : 48];
  };
  const { renders, columns } = settle(flipping);
  assert.ok(renders <= MAX_PACKS + 2, `took ${renders} renders`);
  assert.deepEqual(columns.flat(), [0, 1, 2, 3]);
});

test("a card whose heights don't move packs once and stays", () => {
  const { renders, columns } = settle(() => [100, 20, 30, 40]);
  assert.equal(renders, 2);
  assert.deepEqual(columns, [[0], [1, 2, 3]]);
});

test("after settling, new heights (another face, a font loading) pack again", () => {
  const passes = { packed: [] };
  assert.equal(shouldPack(passes, [100, 20]), true);
  assert.equal(shouldPack(passes, [100, 20]), false);
  assert.equal(shouldPack(passes, [120, 20]), true);
  assert.equal(shouldPack(passes, [120, 20]), false);
});

test("heights flipping back to ones already packed from stop the packing", () => {
  const passes = { packed: [] };
  assert.equal(shouldPack(passes, [1]), true);
  assert.equal(shouldPack(passes, [2]), true);
  assert.equal(shouldPack(passes, [1]), false);
});

test("never more than MAX_PACKS passes without settling", () => {
  const passes = { packed: [] };
  const packs = Array.from({ length: 10 }, (_, i) => shouldPack(passes, [i])).filter(Boolean).length;
  assert.equal(packs, MAX_PACKS);
});
