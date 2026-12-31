/** Export Team's Copy as text (#593): the units picked, in their order, as plain text or Markdown on the clipboard:
 * what they have now, or their planned builds. */
import { useEffect, useRef, useState } from "react";
import { LABELS, type RunSummary, type Unit } from "../api";
import { tidyAbility } from "../appearance";
import { deathText } from "../deaths";
import { buildsAsText, type PlannedBuild } from "../plannedBuild";
import { SKILL_KEYS, SKILL_LABEL } from "../reference/types";
import { fmtScore } from "../score";
import { teamAsText, type TeamTextFormat, type TextUnit } from "../teamText";
import { STATS, baseStatTotal } from "./TeamExport";

/** What the Overview card shows for a unit, as text: the same parts in the same order. */
export function textUnit(unit: Unit): TextUnit {
  const carried = (unit.inventory ?? []).filter((it) => it.kind !== "spell");
  const uses = (it: { uses: number; full?: number | null }) => (it.full ? `${it.uses}/${it.full}` : `×${it.uses}`);
  return {
    name: unit.name,
    className: unit.class_name,
    bst: baseStatTotal(unit),
    score: fmtScore(unit.score),
    stats: STATS.map((k) => [LABELS[k], unit.displayed[k]]),
    skills: SKILL_KEYS.flatMap((k) => {
      const rank = unit.skills?.[k]?.rank;
      return rank && rank !== "E" ? [[SKILL_LABEL[k], rank] as [string, string]] : [];
    }),
    equipment: [
      ...carried.map((it) => `${it.name} ${uses(it)}`),
      ...(unit.accessory && !carried.some((it) => it.name === unit.accessory) ? [unit.accessory] : []),
    ],
    spells: (unit.inventory ?? []).filter((it) => it.kind === "spell").map((it) => (it.full ? `${it.name} ${it.uses}/${it.full}` : it.name)),
    arts: unit.combat_arts ?? [],
    abilities: [unit.personal_ability, ...unit.abilities].filter(Boolean).map(tidyAbility),
    mastered: unit.mastered_classes ?? [],
    battalion: unit.battalion ?? null,
    fell: unit.death ? deathText(unit) : "",
  };
}

export function TeamCopyText({ run, units, builds, disabled }: { run: RunSummary; units: Unit[]; builds: readonly PlannedBuild[]; disabled: boolean }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const copy = async (what: "team" | "builds", format: TeamTextFormat) => {
    const heading = { run: run.name, tags: run.tags, chapter: run.last_chapter?.name || null };
    const text = what === "builds" ? buildsAsText(heading, builds, format) : teamAsText(heading, units.map(textUnit), format);
    try {
      await navigator.clipboard.writeText(text);
      setState("copied");
    } catch {
      setState("failed");
    }
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setState("idle"), 2000);
  };
  return (
    <select
      className="team-copy-text"
      aria-label="Copy the team as text"
      title="The units picked, in their order, to paste in a forum post or a chat"
      value=""
      disabled={disabled}
      onChange={(e) => {
        const [what, format] = e.target.value.split(":") as ["team" | "builds", TeamTextFormat | undefined];
        if (format) void copy(what, format);
      }}
    >
      <option value="">{state === "copied" ? "Copied" : state === "failed" ? "Couldn't copy" : "Copy as text…"}</option>
      <optgroup label="The team now">
        <option value="team:text">Plain text</option>
        <option value="team:markdown">Markdown, for forums and Discord</option>
      </optgroup>
      {builds.length > 0 && (
        <optgroup label="Planned builds">
          <option value="builds:text">Plain text</option>
          <option value="builds:markdown">Markdown, for forums and Discord</option>
        </optgroup>
      )}
    </select>
  );
}
