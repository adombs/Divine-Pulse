/** Pictures on the clipboard, where the browser allows it. */

/** Whether the clipboard takes pictures here. */
export const canCopyPicture = () => typeof ClipboardItem !== "undefined" && typeof navigator !== "undefined" && !!navigator.clipboard?.write;

/**
 * Puts a picture on the clipboard. The clipboard is asked at once and given the picture when it's ready: asked only
 * after a slow picture, the browser no longer counts the click and refuses.
 */
export async function copyPicture(make: () => Promise<Blob>): Promise<void> {
  const blob = make();
  // The clipboard reports a picture that failed; without this it would count as unhandled too.
  blob.catch(() => undefined);
  await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
}
