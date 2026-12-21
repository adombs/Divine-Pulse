/**
 * A battle's log as text to paste into a forum post or a chat (#560): the whole log, one turn, or what the followed unit
 * did, as plain lines or Markdown. A heading for each turn, the phase starts under it, then one line per row in the
 * log's own words; rows a Divine Pulse turned back are marked. Pure; tested by scripts/test-log-text.mjs.
 */
import type { Item } from "./model";

export type LogTextFormat = "text" | "markdown";

type Row = Pick<Item, "turn" | "heading" | "kind" | "text" | "branch"> & Partial<Pick<Item, "beat" | "beats" | "undoneBy">>;

/** Whether a row was turned back by Divine Pulse: by the chronicle's mark, or (other lists) by its timeline. */
const undone = (row: Row) => (row.beat !== undefined ? row.undoneBy != null : row.branch > 0);

/** "Began enemy phase." or "Turn 6: Began player phase." → "Enemy phase", "Player phase" (the turn has its own
 * heading); anything else as written, without the closing full stop. */
function phaseName(text: string): string {
  const plain = text.trim().replace(/^turn \d+:\s*/i, "");
  const began = /^began (.+?)\.?$/i.exec(plain);
  const name = (began ? began[1] : plain).replace(/\.$/, "");
  return name.charAt(0).toUpperCase() + name.slice(1);
}

/** The turn the log is at: the row at the replay's beat, else the last row with a turn. */
export function openTurn(rows: readonly Row[], beat: number | null): number | null {
  if (beat != null) {
    const at = rows.find((r) => r.beat === beat || r.beats?.includes(beat));
    if (at?.turn != null) return at.turn;
  }
  for (let i = rows.length - 1; i >= 0; i--) if (rows[i].turn != null) return rows[i].turn;
  return null;
}

/**
 * The rows as text. `title` heads it (the battle's name), `turn` keeps only that turn's rows. A row of the tracker's
 * own "turn" heading is left out: every turn gets its heading from the rows' turn numbers.
 */
export function logAsText(rows: readonly Row[], format: LogTextFormat, { title, turn = null }: { title?: string; turn?: number | null } = {}): string {
  const md = format === "markdown";
  const out: string[] = [];
  if (title) out.push(md ? `# ${title}` : title, "");
  const gap = () => { if (out.length && out[out.length - 1] !== "") out.push(""); };
  // Headings are written only once a row follows them, so a turn or phase with nothing in it leaves no empty heading.
  let lastTurn: number | null = null;
  let pendingTurn: number | null = null;
  let pendingPhase: string | null = null;
  const seen = new Set<number>();
  for (const row of rows) {
    if (turn != null && row.turn !== turn) continue;
    if (row.heading && row.kind === "turn") continue;
    if (row.turn != null && row.turn !== (pendingTurn ?? lastTurn)) {
      pendingTurn = row.turn;
      pendingPhase = null;
    }
    if (row.heading) {
      pendingPhase = phaseName(row.text);
      continue;
    }
    if (pendingTurn != null && pendingTurn !== lastTurn) {
      // A Divine Pulse can take the battle back to a turn already written.
      const label = `Turn ${pendingTurn}${seen.has(pendingTurn) ? " (again, after Divine Pulse)" : ""}`;
      gap();
      out.push(md ? `## ${label}` : label, "");
      seen.add(pendingTurn);
      lastTurn = pendingTurn;
    }
    pendingTurn = null;
    if (pendingPhase) {
      gap();
      out.push(md ? `### ${pendingPhase}` : `${pendingPhase}:`);
      pendingPhase = null;
    }
    const text = row.text.trim() + (undone(row) ? " (undone by Divine Pulse)" : "");
    out.push(md ? `- ${undone(row) ? `~~${row.text.trim()}~~ (undone by Divine Pulse)` : text}` : `  ${text}`);
  }
  while (out.length && out[out.length - 1] === "") out.pop();
  return out.join("\n") + "\n";
}
