import type { Db } from "../core/db.js";
import type { RelatedFile } from "../types.js";

/**
 * Find files related via import/link graph edges.
 */
export function findRelatedFiles(
  db: Db,
  pathOrFragment: string,
  limit = 15,
): RelatedFile[] {
  const q = pathOrFragment.trim().replace(/\\/g, "/");
  if (!q) return [];

  const files = db
    .prepare(
      `SELECT id, path FROM files
       WHERE path = ? OR path LIKE ? OR path LIKE ?
       ORDER BY CASE WHEN path = ? THEN 0 ELSE 1 END, length(path)
       LIMIT 20`,
    )
    .all(q, `%/${q}`, `%${q}%`, q) as Array<{ id: number; path: string }>;

  const scores = new Map<string, RelatedFile>();
  const bump = (path: string, relation: string, amount: number) => {
    const prev = scores.get(path);
    scores.set(path, {
      path,
      relation: prev ? `${prev.relation}, ${relation}` : relation,
      score: (prev?.score ?? 0) + amount,
    });
  };

  const seedPaths = new Set(files.map((f) => f.path));

  // If no file matched, still search edges by raw target fragment
  if (!files.length) {
    const edges = db
      .prepare(
        `SELECT f.path AS source_path, e.target_path AS target_path, e.relation AS relation
         FROM edges e
         JOIN files f ON f.id = e.source_file_id
         WHERE e.target_path LIKE ?
         LIMIT ?`,
      )
      .all(`%${q}%`, limit) as Array<{
      source_path: string;
      target_path: string;
      relation: string;
    }>;

    return edges.map((e, i) => ({
      path: e.source_path,
      relation: `${e.relation} → ${e.target_path}`,
      score: 1 / (i + 1),
    }));
  }

  // Outgoing edges from matched files
  for (const file of files) {
    const outgoing = db
      .prepare(
        `SELECT target_path, relation FROM edges WHERE source_file_id = ?`,
      )
      .all(file.id) as Array<{ target_path: string; relation: string }>;

    for (const e of outgoing) {
      const resolved = resolveImportToFile(db, file.path, e.target_path);
      const key = resolved ?? e.target_path;
      if (seedPaths.has(key)) continue;
      bump(key, e.relation, 1);
    }
  }

  // Incoming: any file whose resolved import points at a seed file
  const allEdges = db
    .prepare(
      `SELECT f.path AS source_path, e.target_path AS target_path, e.relation AS relation
       FROM edges e
       JOIN files f ON f.id = e.source_file_id`,
    )
    .all() as Array<{
    source_path: string;
    target_path: string;
    relation: string;
  }>;

  for (const e of allEdges) {
    if (seedPaths.has(e.source_path)) continue;

    const resolved = resolveImportToFile(db, e.source_path, e.target_path);
    if (resolved && seedPaths.has(resolved)) {
      bump(e.source_path, `imported_by (${e.relation})`, 1.2);
      continue;
    }

    // Fallback: basename / path fragment match on unresolved targets
    for (const seed of seedPaths) {
      const base = fileStem(seed);
      const target = e.target_path.replace(/\\/g, "/");
      if (
        target.includes(seed) ||
        target.endsWith(base) ||
        target.endsWith(`${base}.js`) ||
        target.endsWith(`${base}.ts`) ||
        target.endsWith(`/${base}`) ||
        target.endsWith(`/${base}.js`) ||
        target.endsWith(`/${base}.ts`)
      ) {
        bump(e.source_path, `imported_by (${e.relation})`, 1.0);
        break;
      }
    }
  }

  return [...scores.values()]
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

function fileStem(filePath: string): string {
  const base = filePath.includes("/")
    ? filePath.slice(filePath.lastIndexOf("/") + 1)
    : filePath;
  const dot = base.lastIndexOf(".");
  return dot > 0 ? base.slice(0, dot) : base;
}

function resolveImportToFile(
  db: Db,
  fromPath: string,
  target: string,
): string | null {
  // Only resolve relative imports
  if (!target.startsWith(".")) return null;

  const fromDir = fromPath.includes("/")
    ? fromPath.slice(0, fromPath.lastIndexOf("/"))
    : "";

  const joined = normalizeRel(`${fromDir}/${target}`);
  const withoutExt = joined.replace(/\.(js|jsx|mjs|cjs|ts|tsx)$/i, "");

  const candidates = [
    joined,
    withoutExt,
    `${withoutExt}.ts`,
    `${withoutExt}.tsx`,
    `${withoutExt}.js`,
    `${withoutExt}.jsx`,
    `${withoutExt}.mjs`,
    `${withoutExt}.cjs`,
    `${withoutExt}.json`,
    `${withoutExt}/index.ts`,
    `${withoutExt}/index.js`,
    `${withoutExt}/index.tsx`,
  ];

  for (const c of candidates) {
    const row = db.prepare(`SELECT path FROM files WHERE path = ?`).get(c) as
      | { path: string }
      | undefined;
    if (row) return row.path;
  }
  return null;
}

function normalizeRel(p: string): string {
  const parts = p.replace(/\\/g, "/").split("/");
  const stack: string[] = [];
  for (const part of parts) {
    if (!part || part === ".") continue;
    if (part === "..") {
      stack.pop();
      continue;
    }
    stack.push(part);
  }
  return stack.join("/");
}

export function listGraphStats(db: Db): {
  edges: number;
  filesWithEdges: number;
} {
  const edges = db.prepare(`SELECT COUNT(*) AS c FROM edges`).get() as {
    c: number;
  };
  const files = db
    .prepare(`SELECT COUNT(DISTINCT source_file_id) AS c FROM edges`)
    .get() as { c: number };
  return { edges: Number(edges.c), filesWithEdges: Number(files.c) };
}
