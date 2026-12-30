/**
 * Wide tables keep their name column in place while they scroll sideways (styles/roster.css, `.table-wrap`). Once one has
 * scrolled, its `.table-wrap` gets `scrolled-x`, which draws a soft edge beside that column. One listener for every
 * table: scroll events don't bubble, so it listens while they are captured.
 */
export function markSidewaysScroll(root: Document): void {
  root.addEventListener(
    "scroll",
    (event) => {
      const el = event.target;
      if (el instanceof HTMLElement && el.classList.contains("table-wrap")) el.classList.toggle("scrolled-x", el.scrollLeft > 0);
    },
    { capture: true, passive: true },
  );
}
