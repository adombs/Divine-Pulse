import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

// The frontend's own copy of the backend's architecture check (backend/tests/test_architecture.py): no code file
// under src/ grows past MAX_LINES. The files already larger are capped at their size until each is split (#538).
const MAX_LINES = 1000;
const LARGE_FILES = {
  "components/battle/ReplayExport.tsx": 1241,
  "components/reference/ClassesPage.tsx": 1220,
  "components/battle/Minimap.tsx": 1027,
};

const src = fileURLToPath(new URL("../src/", import.meta.url));

function codeFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return codeFiles(path);
    return /\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

test("frontend code files stay small", () => {
  const tooLong = {};
  for (const path of codeFiles(src)) {
    const rel = relative(src, path).replaceAll("\\", "/");
    const lines = readFileSync(path, "utf8").split(/\r?\n/).length - 1;
    if (lines > (LARGE_FILES[rel] ?? MAX_LINES)) tooLong[rel] = lines;
  }
  assert.deepEqual(tooLong, {}, `split these files (at most ${MAX_LINES} lines each)`);
});
