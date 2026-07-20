import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { ask } from "../src/ask/answer.js";
import { initConfig, loadConfig } from "../src/core/config.js";
import { closeDb, openDb } from "../src/core/db.js";
import { findRelatedFiles } from "../src/graph/related.js";
import { runIndex } from "../src/indexer/indexer.js";
import { search } from "../src/search/search.js";
import { getStatus } from "../src/status.js";

const temps: string[] = [];

function makeProject(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "localmind-test-"));
  temps.push(dir);

  fs.writeFileSync(
    path.join(dir, "README.md"),
    `# Demo\n\nLocalMind stores a **knowledge graph** of your codebase.\n`,
    "utf8",
  );
  fs.mkdirSync(path.join(dir, "src"));
  fs.writeFileSync(
    path.join(dir, "src", "math.ts"),
    `export function add(a: number, b: number): number {\n  return a + b;\n}\n\nexport function multiply(a: number, b: number): number {\n  return a * b;\n}\n`,
    "utf8",
  );
  fs.writeFileSync(
    path.join(dir, "src", "app.ts"),
    `import { add, multiply } from "./math.js";\n\nexport function area(w: number, h: number): number {\n  return multiply(w, h);\n}\n\nexport function sum(a: number, b: number): number {\n  return add(a, b);\n}\n`,
    "utf8",
  );
  fs.writeFileSync(
    path.join(dir, "package.json"),
    JSON.stringify({ name: "demo", type: "module" }, null, 2),
    "utf8",
  );

  return dir;
}

afterEach(() => {
  while (temps.length) {
    const d = temps.pop();
    if (d) fs.rmSync(d, { recursive: true, force: true });
  }
});

describe("LocalMind integration", () => {
  it("init → index → search → ask → related → status", async () => {
    const root = makeProject();
    const { created } = initConfig({ root, provider: "none" });
    expect(created).toBe(true);

    const config = loadConfig(root);
    const stats = await runIndex(config, {
      full: true,
      withEmbeddings: false,
      quiet: true,
    });

    expect(stats.filesIndexed).toBeGreaterThanOrEqual(3);
    expect(stats.chunksCreated).toBeGreaterThan(0);

    const db = openDb(root);
    try {
      const hits = await search(db, "multiply function", { limit: 5, mode: "bm25" });
      expect(hits.length).toBeGreaterThan(0);
      expect(hits.some((h) => h.path.includes("math"))).toBe(true);

      const result = await ask(db, config, "Where is multiply defined?", {
        mode: "extractive",
        limit: 4,
      });
      expect(result.hits.length).toBeGreaterThan(0);
      expect(result.answer.toLowerCase()).toContain("multiply");

      const related = findRelatedFiles(db, "src/math.ts");
      expect(related.some((r) => r.path.includes("app"))).toBe(true);
    } finally {
      closeDb(db);
    }

    const status = getStatus(root);
    expect(status.fileCount).toBeGreaterThanOrEqual(3);
    expect(status.chunkCount).toBeGreaterThan(0);
    expect(status.termCount).toBeGreaterThan(0);
  });

  it("skips unchanged files on incremental index", async () => {
    const root = makeProject();
    initConfig({ root });
    const config = loadConfig(root);

    const first = await runIndex(config, {
      full: true,
      withEmbeddings: false,
      quiet: true,
    });
    expect(first.filesIndexed).toBeGreaterThan(0);

    const second = await runIndex(config, {
      full: false,
      withEmbeddings: false,
      quiet: true,
    });
    expect(second.filesIndexed).toBe(0);
    expect(second.filesSkipped).toBeGreaterThan(0);
  });
});
