import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import { dbPath, ensureLocalmindDir } from "./paths.js";

export type Db = DatabaseSync;

const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
PRAGMA synchronous = NORMAL;

CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS files (
  id INTEGER PRIMARY KEY,
  path TEXT NOT NULL UNIQUE,
  abs_path TEXT NOT NULL,
  language TEXT NOT NULL DEFAULT 'text',
  size INTEGER NOT NULL,
  mtime_ms INTEGER NOT NULL,
  content_hash TEXT NOT NULL,
  line_count INTEGER NOT NULL,
  indexed_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS chunks (
  id INTEGER PRIMARY KEY,
  file_id INTEGER NOT NULL REFERENCES files(id) ON DELETE CASCADE,
  chunk_index INTEGER NOT NULL,
  start_line INTEGER NOT NULL,
  end_line INTEGER NOT NULL,
  content TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  token_count INTEGER NOT NULL,
  UNIQUE(file_id, chunk_index)
);

CREATE TABLE IF NOT EXISTS terms (
  id INTEGER PRIMARY KEY,
  term TEXT NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS postings (
  term_id INTEGER NOT NULL REFERENCES terms(id) ON DELETE CASCADE,
  chunk_id INTEGER NOT NULL REFERENCES chunks(id) ON DELETE CASCADE,
  tf INTEGER NOT NULL,
  PRIMARY KEY (term_id, chunk_id)
);

CREATE TABLE IF NOT EXISTS edges (
  id INTEGER PRIMARY KEY,
  source_file_id INTEGER NOT NULL REFERENCES files(id) ON DELETE CASCADE,
  target_path TEXT NOT NULL,
  relation TEXT NOT NULL,
  UNIQUE(source_file_id, target_path, relation)
);

CREATE TABLE IF NOT EXISTS embeddings (
  chunk_id INTEGER PRIMARY KEY REFERENCES chunks(id) ON DELETE CASCADE,
  model TEXT NOT NULL,
  dims INTEGER NOT NULL,
  vector BLOB NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_chunks_file ON chunks(file_id);
CREATE INDEX IF NOT EXISTS idx_postings_chunk ON postings(chunk_id);
CREATE INDEX IF NOT EXISTS idx_edges_source ON edges(source_file_id);
CREATE INDEX IF NOT EXISTS idx_edges_target ON edges(target_path);
CREATE INDEX IF NOT EXISTS idx_files_hash ON files(content_hash);
`;

export function openDb(root: string): Db {
  ensureLocalmindDir(root);
  const file = dbPath(root);
  const db = new DatabaseSync(file);
  db.exec(SCHEMA);
  setMeta(db, "schema_version", "1");
  return db;
}

export function closeDb(db: Db): void {
  db.close();
}

export function setMeta(db: Db, key: string, value: string): void {
  db.prepare(
    `INSERT INTO meta(key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
  ).run(key, value);
}

export function getMeta(db: Db, key: string): string | null {
  const row = db.prepare(`SELECT value FROM meta WHERE key = ?`).get(key) as
    | { value: string }
    | undefined;
  return row?.value ?? null;
}

export function getDbSizeBytes(root: string): number {
  const file = dbPath(root);
  if (!fs.existsSync(file)) return 0;
  return fs.statSync(file).size;
}

export function countTable(db: Db, table: string): number {
  // table names are internal only
  const row = db.prepare(`SELECT COUNT(*) AS c FROM ${table}`).get() as { c: number };
  return Number(row.c);
}

export function getLastIndexedAt(db: Db): string | null {
  const row = db
    .prepare(`SELECT MAX(indexed_at) AS t FROM files`)
    .get() as { t: string | null };
  return row.t ?? null;
}

export interface FileRow {
  id: number;
  path: string;
  abs_path: string;
  language: string;
  size: number;
  mtime_ms: number;
  content_hash: string;
  line_count: number;
  indexed_at: string;
}

export function getFileByPath(db: Db, relPath: string): FileRow | undefined {
  return db.prepare(`SELECT * FROM files WHERE path = ?`).get(relPath) as
    | FileRow
    | undefined;
}

export function listAllFilePaths(db: Db): string[] {
  const rows = db.prepare(`SELECT path FROM files`).all() as Array<{ path: string }>;
  return rows.map((r) => r.path);
}

export function deleteFileByPath(db: Db, relPath: string): void {
  db.prepare(`DELETE FROM files WHERE path = ?`).run(relPath);
}

export function upsertFile(
  db: Db,
  file: {
    path: string;
    absPath: string;
    language: string;
    size: number;
    mtimeMs: number;
    contentHash: string;
    lineCount: number;
    indexedAt: string;
  },
): number {
  db.prepare(
    `INSERT INTO files(path, abs_path, language, size, mtime_ms, content_hash, line_count, indexed_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(path) DO UPDATE SET
       abs_path = excluded.abs_path,
       language = excluded.language,
       size = excluded.size,
       mtime_ms = excluded.mtime_ms,
       content_hash = excluded.content_hash,
       line_count = excluded.line_count,
       indexed_at = excluded.indexed_at`,
  ).run(
    file.path,
    file.absPath,
    file.language,
    file.size,
    file.mtimeMs,
    file.contentHash,
    file.lineCount,
    file.indexedAt,
  );
  const row = getFileByPath(db, file.path);
  if (!row) throw new Error(`Failed to upsert file: ${file.path}`);
  return row.id;
}

export function clearChunksForFile(db: Db, fileId: number): void {
  // embeddings & postings cascade via chunk delete if FKs work;
  // postings reference chunks — delete chunks will cascade if ON DELETE CASCADE
  db.prepare(`DELETE FROM chunks WHERE file_id = ?`).run(fileId);
  db.prepare(`DELETE FROM edges WHERE source_file_id = ?`).run(fileId);
}

export function insertChunk(
  db: Db,
  chunk: {
    fileId: number;
    chunkIndex: number;
    startLine: number;
    endLine: number;
    content: string;
    contentHash: string;
    tokenCount: number;
  },
): number {
  const result = db
    .prepare(
      `INSERT INTO chunks(file_id, chunk_index, start_line, end_line, content, content_hash, token_count)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      chunk.fileId,
      chunk.chunkIndex,
      chunk.startLine,
      chunk.endLine,
      chunk.content,
      chunk.contentHash,
      chunk.tokenCount,
    );
  return Number(result.lastInsertRowid);
}

export function getOrCreateTermId(db: Db, term: string): number {
  db.prepare(`INSERT OR IGNORE INTO terms(term) VALUES (?)`).run(term);
  const row = db.prepare(`SELECT id FROM terms WHERE term = ?`).get(term) as
    | { id: number }
    | undefined;
  if (!row) throw new Error(`Failed to create term: ${term}`);
  return row.id;
}

export function insertPosting(db: Db, termId: number, chunkId: number, tf: number): void {
  db.prepare(
    `INSERT INTO postings(term_id, chunk_id, tf) VALUES (?, ?, ?)
     ON CONFLICT(term_id, chunk_id) DO UPDATE SET tf = excluded.tf`,
  ).run(termId, chunkId, tf);
}

export function insertEdge(
  db: Db,
  sourceFileId: number,
  targetPath: string,
  relation: string,
): void {
  db.prepare(
    `INSERT OR IGNORE INTO edges(source_file_id, target_path, relation) VALUES (?, ?, ?)`,
  ).run(sourceFileId, targetPath, relation);
}

export function insertEmbedding(
  db: Db,
  chunkId: number,
  model: string,
  vector: Float32Array,
): void {
  const buf = Buffer.from(vector.buffer, vector.byteOffset, vector.byteLength);
  db.prepare(
    `INSERT INTO embeddings(chunk_id, model, dims, vector) VALUES (?, ?, ?, ?)
     ON CONFLICT(chunk_id) DO UPDATE SET model = excluded.model, dims = excluded.dims, vector = excluded.vector`,
  ).run(chunkId, model, vector.length, buf);
}

export function pruneOrphanTerms(db: Db): void {
  db.prepare(
    `DELETE FROM terms WHERE id NOT IN (SELECT DISTINCT term_id FROM postings)`,
  ).run();
}

export function withTransaction<T>(db: Db, fn: () => T): T {
  db.exec("BEGIN");
  try {
    const result = fn();
    db.exec("COMMIT");
    return result;
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}
