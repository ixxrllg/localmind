import fs from "node:fs";
import path from "node:path";
import type { Ignore } from "ignore";
import { relativePosix, toPosix } from "../core/paths.js";
import { BINARY_EXTENSIONS, isIndexablePath } from "./languages.js";
import { shouldIgnore } from "./ignore.js";

export interface WalkedFile {
  absPath: string;
  relPath: string;
  size: number;
  mtimeMs: number;
}

export interface WalkOptions {
  root: string;
  ig: Ignore;
  /** If set, only files under these relative prefixes are kept. */
  include: string[];
  maxFileBytes: number;
}

function matchesInclude(relPath: string, include: string[]): boolean {
  if (!include.length) return true;
  return include.some((prefix) => {
    const p = toPosix(prefix).replace(/^\.\//, "").replace(/\/$/, "");
    return relPath === p || relPath.startsWith(p + "/");
  });
}

/**
 * Depth-first walk of project files eligible for indexing.
 */
export function walkFiles(opts: WalkOptions): WalkedFile[] {
  const { root, ig, include, maxFileBytes } = opts;
  const results: WalkedFile[] = [];

  function visit(dirAbs: string): void {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dirAbs, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      const abs = path.join(dirAbs, entry.name);
      const rel = relativePosix(root, abs);
      if (!rel) continue;

      if (entry.isDirectory()) {
        if (shouldIgnore(ig, rel, true)) continue;
        // Skip known huge dirs even if gitignore missing
        if (entry.name === "node_modules" || entry.name === ".git" || entry.name === ".localmind") {
          continue;
        }
        visit(abs);
        continue;
      }

      if (!entry.isFile()) continue;
      if (shouldIgnore(ig, rel, false)) continue;
      if (!matchesInclude(rel, include)) continue;

      const ext = path.extname(entry.name).toLowerCase();
      if (BINARY_EXTENSIONS.has(ext)) continue;
      if (!isIndexablePath(abs)) continue;

      let stat: fs.Stats;
      try {
        stat = fs.statSync(abs);
      } catch {
        continue;
      }
      if (stat.size > maxFileBytes) continue;
      if (stat.size === 0) continue;

      results.push({
        absPath: abs,
        relPath: rel,
        size: stat.size,
        mtimeMs: Math.floor(stat.mtimeMs),
      });
    }
  }

  visit(root);
  results.sort((a, b) => a.relPath.localeCompare(b.relPath));
  return results;
}

/** Detect likely binary content (null bytes in sample). */
export function looksBinary(buf: Buffer): boolean {
  const sample = buf.subarray(0, Math.min(buf.length, 8000));
  for (let i = 0; i < sample.length; i++) {
    if (sample[i] === 0) return true;
  }
  return false;
}
