/**
 * A unit's card in Export Team's pictures: pieces (its head, a section's title, one of its lines) packed into columns
 * side by side. The Overview's loadouts and the Planned builds both use it (styles in team-export.css).
 */
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { PIECE_GAP, packColumns, packWithin, shouldPack, type PackingPasses } from "./cardPacking";

/** One thing on a card: the head (who, BST, stats), a section's title, one of its lines, or the battalion. A title
 * stays with the line after it. */
export interface Piece {
  key: string;
  node: ReactNode;
  title?: boolean;
  /** A whole section: spaced like a title, but it doesn't need the next piece beside it. */
  section?: boolean;
}

/** A card's columns: each this wide (px), the space between them and between pieces, and its padding. */
const CARD_COLUMN = 244;
const CARD_GAP = 14;
const CARD_PAD = 12;

/** One line of a section: an icon, a name, and what goes at its end. */
export interface GearLine { key: string; icon: ReactNode; name: string; uses?: ReactNode }

const Title = ({ children }: { children: string }) => <h4 className="team-gear-title">{children}</h4>;
const Line = ({ line }: { line: GearLine }) => (
  <div className="team-gear-line">
    {line.icon}
    <span className="team-gear-name">{line.name}</span>
    {line.uses && <span className="team-gear-uses">{line.uses}</span>}
  </div>
);

/** A section's title and its lines, which may carry on in the next column; nothing for a section with no lines. */
export function sectionPieces(title: string, lines: readonly GearLine[]): Piece[] {
  if (!lines.length) return [];
  return [
    { key: `title-${title}`, title: true, node: <Title>{title}</Title> },
    ...lines.map((line) => ({ key: `${title}-${line.key}`, node: <Line line={line} /> })),
  ];
}

/** A section kept whole in one column: its title over its lines, or over `children`. */
export function wholeSection(title: string, lines: readonly GearLine[], children?: ReactNode): Piece[] {
  if (!lines.length && !children) return [];
  return [{
    key: title,
    section: true,
    node: <div className="team-section" style={{ gap: PIECE_GAP }}><Title>{title}</Title>{lines.map((line) => <Line key={line.key} line={line} />)}{children}</div>,
  }];
}

/**
 * The card. Its columns are as tall as its first piece, or `room` when that is taller, or as short as `maxColumns` of
 * them allow. `shows` says what the card shows: when it changes, the card packs afresh.
 */
export function PackedCard({ pieces, shows, maxColumns, room = 0, className }: { pieces: readonly Piece[]; shows: string; maxColumns?: number; room?: number; className?: string }) {
  // Each piece is measured where it is drawn, then packed into columns. A piece's height shouldn't depend on its column,
  // but if it ever does, the packing stops after a few passes rather than flip between two layouts (cardPacking.ts).
  const card = useRef<HTMLElement>(null);
  const whole = [pieces.map((_, i) => i)];
  const [columns, setColumns] = useState<number[][]>(whole);
  const passes = useRef<PackingPasses & { shows: string }>({ packed: [], shows: "" });
  const key = JSON.stringify([shows, maxColumns ?? 0, room]);
  useLayoutEffect(() => {
    const el = card.current;
    if (!el) return;
    if (passes.current.shows !== key) passes.current = { packed: [], shows: key }; // what the card shows changed: pack afresh
    const heights: number[] = [];
    for (const node of Array.from(el.querySelectorAll<HTMLElement>("[data-piece]"))) heights[Number(node.dataset.piece)] = node.offsetHeight;
    if (heights.length !== pieces.length || heights.some((h) => h === undefined)) return;
    if (!shouldPack(passes.current, heights)) return;
    const titles = pieces.map((p) => !!p.title);
    const next = maxColumns ? packWithin(heights, titles, maxColumns) : packColumns(heights, titles, Math.max(heights[0], room));
    setColumns((now) => (JSON.stringify(now) === JSON.stringify(next) ? now : next));
  });
  const shown = columns.flat().length === pieces.length ? columns : whole;
  return (
    <article ref={card} className={`team-card${className ? ` ${className}` : ""}`} style={{ padding: CARD_PAD, gap: CARD_GAP }}>
      {shown.map((column, c) => (
        <div key={c} className="team-card-col" style={{ width: CARD_COLUMN, gap: PIECE_GAP }}>
          {column.map((i) => (
            <div key={pieces[i].key} data-piece={i} className={pieces[i].title || pieces[i].section ? "team-piece title" : "team-piece"}>
              {pieces[i].node}
            </div>
          ))}
        </div>
      ))}
    </article>
  );
}
