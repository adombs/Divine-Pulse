/** Run tags (#557): short labels a run carries (Maddening, Ironman, Blind…), to find and group runs. Mirrors
 * backend/app/domain/runs.py `clean_tags`. Tested by scripts/test-run-tags.mjs. */

export const MAX_TAGS = 6;
export const TAG_LEN = 24;
/** Offered when adding a tag, before the player's own. */
export const SUGGESTED_TAGS = ["Maddening", "Hard", "Normal", "Classic", "Casual", "Ironman", "Blind", "Challenge"] as const;

/** Tags as the run keeps them: whitespace collapsed, blanks dropped, the first spelling of tags that differ only in
 * case, at most MAX_TAGS. */
export function cleanTags(tags: readonly string[]): string[] {
  const kept: string[] = [];
  const seen = new Set<string>();
  for (const raw of tags) {
    const tag = raw.split(/\s+/).filter(Boolean).join(" ");
    if (tag && !seen.has(tag.toLowerCase())) {
      seen.add(tag.toLowerCase());
      kept.push(tag);
    }
  }
  return kept.slice(0, MAX_TAGS);
}

/** Why a new tag can't be added to `tags`, or null when it can. */
export function tagError(tag: string, tags: readonly string[]): string | null {
  const clean = cleanTags([tag])[0];
  if (!clean) return null;
  if (clean.length > TAG_LEN) return `A tag can be at most ${TAG_LEN} characters`;
  if (tags.some((t) => t.toLowerCase() === clean.toLowerCase())) return "The run already has this tag";
  if (tags.length >= MAX_TAGS) return `A run can have at most ${MAX_TAGS} tags`;
  return null;
}

/** Every tag the runs use, the most used first, then by name; one spelling per tag (the first met). */
export function tagsInUse(runs: readonly { tags?: readonly string[] }[]): string[] {
  const counts = new Map<string, { tag: string; n: number }>();
  for (const run of runs) {
    for (const tag of run.tags ?? []) {
      const key = tag.toLowerCase();
      const entry = counts.get(key);
      if (entry) entry.n += 1;
      else counts.set(key, { tag, n: 1 });
    }
  }
  return [...counts.values()].sort((a, b) => b.n - a.n || a.tag.localeCompare(b.tag)).map((e) => e.tag);
}

/** Tags to offer when adding one to a run: those other runs use, then the suggested ones, without the run's own. */
export function tagSuggestions(runs: readonly { tags?: readonly string[] }[], own: readonly string[]): string[] {
  const seen = new Set(own.map((t) => t.toLowerCase()));
  return [...tagsInUse(runs), ...SUGGESTED_TAGS].filter((t) => !seen.has(t.toLowerCase()) && !!seen.add(t.toLowerCase()));
}

/** The runs carrying `tag` (any case), or all of them when no tag is chosen. */
export function runsWithTag<T extends { tags?: readonly string[] }>(runs: readonly T[], tag: string | null): T[] {
  if (!tag) return [...runs];
  const key = tag.toLowerCase();
  return runs.filter((r) => (r.tags ?? []).some((t) => t.toLowerCase() === key));
}
