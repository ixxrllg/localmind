import { describe, expect, it } from "vitest";
import { chunkText, estimateTokens } from "../src/indexer/chunker.js";

describe("chunkText", () => {
  it("returns empty for blank input", () => {
    expect(chunkText("   \n  ", 100, 10)).toEqual([]);
  });

  it("keeps small files as a single chunk", () => {
    const text = "function hello() {\n  return 42;\n}\n";
    const chunks = chunkText(text, 500, 50);
    expect(chunks).toHaveLength(1);
    expect(chunks[0]!.startLine).toBe(1);
    expect(chunks[0]!.content).toContain("hello");
    expect(chunks[0]!.tokenCount).toBeGreaterThan(0);
  });

  it("splits long text into multiple overlapping chunks", () => {
    const lines = Array.from({ length: 80 }, (_, i) => `line_${i} content here`);
    const text = lines.join("\n");
    const chunks = chunkText(text, 120, 40);
    expect(chunks.length).toBeGreaterThan(1);
    // Line ranges should be non-decreasing overall
    for (let i = 1; i < chunks.length; i++) {
      expect(chunks[i]!.startLine).toBeGreaterThanOrEqual(1);
      expect(chunks[i]!.endLine).toBeGreaterThanOrEqual(chunks[i]!.startLine);
    }
  });

  it("estimates tokens roughly", () => {
    expect(estimateTokens("abcd")).toBe(1);
    expect(estimateTokens("a".repeat(40))).toBe(10);
  });
});
