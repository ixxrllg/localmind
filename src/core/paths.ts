import fs from "node:fs";
import path from "node:path";

export const LOCALMIND_DIR = ".localmind";
export const CONFIG_FILE = "config.json";
export const DB_FILE = "localmind.db";

/** Normalize to posix-style relative path (stable across OS). */
export function toPosix(p: string): string {
  return p.replace(/\\/g, "/");
}

/** Resolve and normalize an absolute path. */
export function resolveRoot(input?: string): string {
  return path.resolve(input ?? process.cwd());
}

export function localmindDir(root: string): string {
  return path.join(root, LOCALMIND_DIR);
}

export function configPath(root: string): string {
  return path.join(localmindDir(root), CONFIG_FILE);
}

export function dbPath(root: string): string {
  return path.join(localmindDir(root), DB_FILE);
}

export function ensureLocalmindDir(root: string): string {
  const dir = localmindDir(root);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

/** Relative posix path of absPath under root, or null if outside. */
export function relativePosix(root: string, absPath: string): string | null {
  const rel = path.relative(root, absPath);
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) {
    return null;
  }
  return toPosix(rel);
}

export function absFromRelative(root: string, relPosix: string): string {
  const parts = relPosix.split("/").filter(Boolean);
  return path.join(root, ...parts);
}

export function isInitialized(root: string): boolean {
  return fs.existsSync(configPath(root)) && fs.existsSync(dbPath(root));
}
