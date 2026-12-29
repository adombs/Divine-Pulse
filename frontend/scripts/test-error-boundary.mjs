import assert from "node:assert/strict";
import test, { after } from "node:test";
import { fileURLToPath } from "node:url";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";
import { errorReport, failedPlace } from "../src/errorReport.ts";

const vite = await createServer({
  root: fileURLToPath(new URL("..", import.meta.url)), configFile: false, appType: "custom",
  optimizeDeps: { noDiscovery: true, entries: [] }, server: { middlewareMode: true, watch: null, hmr: false }, esbuild: { jsx: "automatic" },
});
after(() => vite.close());
const { ErrorBoundary, FailedNotice } = await vite.ssrLoadModule("/src/components/ErrorBoundary.tsx");

test("the place a failure is named by its scope", () => {
  assert.equal(failedPlace("section", "Records"), "the Records section");
  assert.equal(failedPlace("window", "Export Team"), "the Export Team window");
  assert.equal(failedPlace("page"), "this page");
  assert.equal(failedPlace("section"), "this section");
});

test("the copied details carry the version, the place, the error and both stacks", () => {
  const error = new Error("Maximum update depth exceeded");
  const report = errorReport({ error, componentStack: "\n    at LoadoutCard\n    at TeamExport", version: "1.6.0", scope: "window", name: "Export Team", location: "#/history" });
  const lines = report.split("\n");
  assert.equal(lines[0], "Divine Pulse 1.6.0");
  assert.equal(lines[1], "Failed: the Export Team window (#/history)");
  assert.equal(lines[2], "Error: Maximum update depth exceeded");
  assert.match(report, /Components:\nat LoadoutCard\n {4}at TeamExport$/);
  assert.match(errorReport({ error: "plain", scope: "page" }), /^Divine Pulse \(version unknown\)\nFailed: this page\nplain$/);
});

test("a section or window that failed offers Try again and Copy details, and says the page still works", () => {
  for (const scope of ["section", "window"]) {
    const html = renderToStaticMarkup(h(FailedNotice, { scope, name: "Records", error: new Error("x"), onRetry() {} }));
    assert.match(html, /role="alert"/);
    assert.match(html, /The rest of the page still works/);
    assert.match(html, />Try again</);
    assert.match(html, />Copy details</);
    assert.doesNotMatch(html, />Reload</);
  }
});

test("a page that failed offers Reload as well", () => {
  const html = renderToStaticMarkup(h(FailedNotice, { scope: "page", error: new Error("x"), onRetry() {} }));
  assert.match(html, /Something went wrong in this page\./);
  assert.match(html, />Reload</);
});

test("a section that failed keeps its siblings: the boundary catches, the rest renders", () => {
  const Boom = () => { throw new Error("broken panel"); };
  const boundary = new ErrorBoundary({ scope: "section", name: "Records", children: h(Boom) });
  boundary.state = { ...boundary.state, ...ErrorBoundary.getDerivedStateFromError(new Error("broken panel")) };
  const html = renderToStaticMarkup(h("div", null, boundary.render(), h("p", null, "Sibling still here")));
  assert.match(html, /Something went wrong in the Records section\./);
  assert.match(html, /Sibling still here/);
  const fine = new ErrorBoundary({ scope: "section", children: h("p", null, "All good") });
  assert.equal(renderToStaticMarkup(fine.render()), "<p>All good</p>");
});
