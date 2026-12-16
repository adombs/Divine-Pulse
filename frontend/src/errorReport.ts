/** What a failed part of the page puts on the clipboard for a bug report. Nothing is sent anywhere. */

export type FailedScope = "page" | "section" | "window";

/** Where the failure is, as a player reads it: "this page", "the Records section", "this window". */
export function failedPlace(scope: FailedScope, name?: string): string {
  if (scope === "section") return name ? `the ${name} section` : "this section";
  if (scope === "window") return name ? `the ${name} window` : "this window";
  return name ? `the ${name} page` : "this page";
}

/** The details a player can paste into a bug report: version, where, what failed and the stacks. */
export function errorReport(input: {
  error: unknown;
  componentStack?: string | null;
  version?: string | null;
  scope: FailedScope;
  name?: string;
  location?: string;
}): string {
  const { error } = input;
  const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  const stack = error instanceof Error && error.stack ? error.stack.trim() : "";
  const lines = [
    `Divine Pulse ${input.version || "(version unknown)"}`,
    `Failed: ${failedPlace(input.scope, input.name)}${input.location ? ` (${input.location})` : ""}`,
    message,
  ];
  // A stack usually opens with the message: leave that line out rather than repeat it.
  const frames = stack.startsWith(message) ? stack.slice(message.length).trim() : stack;
  if (frames) lines.push("", frames);
  if (input.componentStack?.trim()) lines.push("", "Components:", input.componentStack.trim());
  return lines.join("\n");
}
