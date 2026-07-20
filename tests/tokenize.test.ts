import { describe, expect, it } from "vitest";
import { termFrequencies, tokenize } from "../src/search/tokenize.js";

describe("tokenize", () => {
  it("splits camelCase and snake_case", () => {
    // "by" is a stopword and is intentionally dropped
    const tokens = tokenize("getUserProfile and user_profile");
    expect(tokens).toContain("get");
    expect(tokens).toContain("user");
    expect(tokens).toContain("profile");
  });

  it("drops stopwords and pure numbers", () => {
    const tokens = tokenize("the function returns 42 values");
    expect(tokens).not.toContain("the");
    expect(tokens).not.toContain("42");
    expect(tokens).toContain("function");
    // light stem: returns -> return, values -> value
    expect(tokens).toContain("return");
    expect(tokens).toContain("value");
  });

  it("stems -ing forms for better query matching", () => {
    const tokens = tokenize("chunking and indexing files");
    expect(tokens).toContain("chunk");
    expect(tokens).toContain("index");
    expect(tokens).toContain("file");
  });

  it("builds term frequencies", () => {
    const tf = termFrequencies(["a", "b", "a"]);
    expect(tf.get("a")).toBe(2);
    expect(tf.get("b")).toBe(1);
  });
});
