import assert from "node:assert/strict";
import test from "node:test";
import { WEAPON_RANKS, withinWeaponRank } from "../src/reference/weaponRanks.ts";

test("each discrete maximum includes all and only the ranks up to that stop", () => {
  for (const [limit, maximum] of WEAPON_RANKS.entries()) {
    for (const [at, rank] of WEAPON_RANKS.entries()) assert.equal(withinWeaponRank(rank, maximum), at <= limit, `${rank} at maximum ${maximum}`);
  }
});

test("Any includes unknown requirements while a real maximum preserves their uncertainty", () => {
  for (const rank of [...WEAPON_RANKS, undefined, "", "—", "unrecognized"]) assert.equal(withinWeaponRank(rank, null), true);
  for (const maximum of WEAPON_RANKS) {
    for (const rank of [undefined, "", "—", "unrecognized"]) assert.equal(withinWeaponRank(rank, maximum), false);
  }
});

test("a battalion's Authority limit includes whole ranks up to it, and Any includes unknown ranks", async () => {
  const { BATTALION_RANKS, withinAuthority } = await import("../src/reference/battalionAuthority.ts");
  for (const [limit, maximum] of BATTALION_RANKS.entries()) {
    for (const [at, rank] of BATTALION_RANKS.entries()) assert.equal(withinAuthority(rank, maximum), at <= limit, `${rank} at ${maximum}`);
  }
  assert.equal(withinAuthority(undefined, null), true);
  assert.equal(withinAuthority(undefined, "A"), false);
});

test("Authority sorts known ranks in order and unknown ranks last", async () => {
  const { authorityOrder } = await import("../src/reference/battalionAuthority.ts");
  const sorted = ["A", undefined, "E", "C"].sort((a, b) => authorityOrder(a) - authorityOrder(b));
  assert.deepEqual(sorted, ["E", "C", "A", undefined]);
});

test("Can lead lists living units whose Authority reaches the battalion's, by name", async () => {
  const { canLead } = await import("../src/reference/battalionAuthority.ts");
  const unit = (name, rank, death) => ({ key: name, name, skills: rank ? { authority: { rank, exp: 0 } } : {}, ...(death ? { death } : {}) });
  const units = [unit("Sylvain", "C"), unit("Ashe", "D+"), unit("Dimitri", "B+"), unit("Dedue", "A", { chapter: 5 }), unit("Mercedes")];
  assert.deepEqual(canLead(units, "C").map((u) => u.name), ["Dimitri", "Sylvain"]);
  assert.deepEqual(canLead(units, "E").map((u) => u.name), ["Ashe", "Dimitri", "Sylvain"]);
  assert.deepEqual(canLead(units, undefined), []);
});

test("a battalion row keeps a known Authority rank and drops anything else", async () => {
  const { parseBattalion } = await import("../src/reference/gameData.ts");
  const row = (authority) => parseBattalion({ name: "Company", endurance: 60, ...(authority === undefined ? {} : { authority }) }, "");
  assert.equal(row("C").authority, "C");
  for (const odd of [undefined, "C+", "S", 2, ""]) assert.equal("authority" in row(odd), false, String(odd));
});
