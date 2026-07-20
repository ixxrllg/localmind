import { describe, expect, it } from "vitest";
import { extractRelations } from "../src/indexer/relations.js";

describe("extractRelations", () => {
  it("parses TS imports", () => {
    const src = `
      import { x } from "./math.js";
      import type { Y } from "../types";
      const z = require("fs");
    `;
    const edges = extractRelations(src, "typescript");
    const targets = edges.map((e) => e.target);
    expect(targets).toContain("./math.js");
    expect(targets).toContain("../types");
    expect(targets).toContain("fs");
  });

  it("parses Python imports", () => {
    const src = `from os.path import join\nimport json\n`;
    const edges = extractRelations(src, "python");
    expect(edges.some((e) => e.target.includes("os.path"))).toBe(true);
    expect(edges.some((e) => e.target === "json")).toBe(true);
  });

  it("parses markdown local links", () => {
    const src = `[docs](./guide.md) and [web](https://example.com)`;
    const edges = extractRelations(src, "markdown");
    expect(edges).toHaveLength(1);
    expect(edges[0]!.target).toBe("./guide.md");
  });
});
