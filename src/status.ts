import {
  closeDb,
  countTable,
  getDbSizeBytes,
  getLastIndexedAt,
  openDb,
} from "./core/db.js";
import { loadConfig } from "./core/config.js";
import { dbPath, resolveRoot } from "./core/paths.js";
import type { StatusInfo } from "./types.js";

export function getStatus(rootInput?: string): StatusInfo {
  const root = resolveRoot(rootInput);
  const config = loadConfig(root);
  const db = openDb(root);
  try {
    return {
      root,
      dbPath: dbPath(root),
      config,
      fileCount: countTable(db, "files"),
      chunkCount: countTable(db, "chunks"),
      termCount: countTable(db, "terms"),
      edgeCount: countTable(db, "edges"),
      embeddingCount: countTable(db, "embeddings"),
      lastIndexedAt: getLastIndexedAt(db),
      dbSizeBytes: getDbSizeBytes(root),
    };
  } finally {
    closeDb(db);
  }
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}
