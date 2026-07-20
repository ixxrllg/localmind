import fs from "node:fs";
import path from "node:path";
import ignore, { type Ignore } from "ignore";
import { toPosix } from "../core/paths.js";

/** Always-excluded paths — never index LocalMind state or common junk. */
export const DEFAULT_EXCLUDES = [
  ".localmind/",
  ".git/",
  ".svn/",
  ".hg/",
  "node_modules/",
  "dist/",
  "build/",
  "out/",
  "target/",
  "coverage/",
  ".next/",
  ".nuxt/",
  ".output/",
  ".turbo/",
  ".cache/",
  ".venv/",
  "venv/",
  "__pycache__/",
  ".pytest_cache/",
  ".mypy_cache/",
  ".tox/",
  ".idea/",
  ".vscode/",
  "*.min.js",
  "*.min.css",
  "*.map",
  "*.lock",
  "package-lock.json",
  "yarn.lock",
  "pnpm-lock.yaml",
  "bun.lockb",
  "Cargo.lock",
  "poetry.lock",
  "composer.lock",
  "*.db",
  "*.sqlite",
  "*.sqlite3",
  ".DS_Store",
  "Thumbs.db",
];

function readIgnoreFile(filePath: string): string[] {
  if (!fs.existsSync(filePath)) return [];
  return fs
    .readFileSync(filePath, "utf8")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith("#"));
}

export function buildIgnoreFilter(
  root: string,
  extraExclude: string[] = [],
): Ignore {
  const ig = ignore();
  ig.add(DEFAULT_EXCLUDES);
  ig.add(extraExclude);

  for (const name of [".gitignore", ".localmindignore"]) {
    const patterns = readIgnoreFile(path.join(root, name));
    if (patterns.length) ig.add(patterns);
  }

  return ig;
}

export function shouldIgnore(ig: Ignore, relPosix: string, isDirectory = false): boolean {
  const candidate = isDirectory && !relPosix.endsWith("/") ? `${relPosix}/` : relPosix;
  return ig.ignores(toPosix(candidate));
}
