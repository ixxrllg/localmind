import type { Db } from "../core/db.js";
import type { SearchHit } from "../types.js";
import { tokenize } from "./tokenize.js";

/** Classic BM25 parameters. */
const K1 = 1.2;
const B = 0.75;

interface ScoredChunk {
  chunkId: number;
  score: number;
}

/**
 * BM25 search over the inverted index stored in SQLite.
 */
export function bm25Search(
  db: Db,
  query: string,
  limit = 10,
): SearchHit[] {
  const terms = [...new Set(tokenize(query))];
  if (!terms.length) return [];

  const totalDocsRow = db.prepare(`SELECT COUNT(*) AS c FROM chunks`).get() as {
    c: number;
  };
  const N = Number(totalDocsRow.c);
  if (N === 0) return [];

  const avgRow = db
    .prepare(`SELECT AVG(token_count) AS avg_len FROM chunks`)
    .get() as { avg_len: number | null };
  const avgdl = Number(avgRow.avg_len) || 1;

  const scores = new Map<number, number>();

  const termStmt = db.prepare(`SELECT id FROM terms WHERE term = ?`);
  const dfStmt = db.prepare(
    `SELECT COUNT(*) AS df FROM postings WHERE term_id = ?`,
  );
  const postingsStmt = db.prepare(
    `SELECT p.chunk_id AS chunk_id, p.tf AS tf, c.token_count AS dl
     FROM postings p
     JOIN chunks c ON c.id = p.chunk_id
     WHERE p.term_id = ?`,
  );

  for (const term of terms) {
    const termRow = termStmt.get(term) as { id: number } | undefined;
    if (!termRow) continue;

    const dfRow = dfStmt.get(termRow.id) as { df: number };
    const df = Number(dfRow.df);
    if (df === 0) continue;

    const idf = Math.log(1 + (N - df + 0.5) / (df + 0.5));

    const postings = postingsStmt.all(termRow.id) as Array<{
      chunk_id: number;
      tf: number;
      dl: number;
    }>;

    for (const p of postings) {
      const tf = Number(p.tf);
      const dl = Number(p.dl) || 1;
      const denom = tf + K1 * (1 - B + B * (dl / avgdl));
      const score = idf * ((tf * (K1 + 1)) / denom);
      scores.set(p.chunk_id, (scores.get(p.chunk_id) ?? 0) + score);
    }
  }

  const ranked: ScoredChunk[] = [...scores.entries()]
    .map(([chunkId, score]) => ({ chunkId, score }))
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);

  if (!ranked.length) return [];

  return hydrateHits(db, ranked);
}

function hydrateHits(db: Db, ranked: ScoredChunk[]): SearchHit[] {
  const stmt = db.prepare(
    `SELECT c.id AS chunk_id, c.file_id AS file_id, c.start_line AS start_line,
            c.end_line AS end_line, c.content AS content,
            f.path AS path, f.language AS language
     FROM chunks c
     JOIN files f ON f.id = c.file_id
     WHERE c.id = ?`,
  );

  const hits: SearchHit[] = [];
  let rank = 1;
  for (const r of ranked) {
    const row = stmt.get(r.chunkId) as
      | {
          chunk_id: number;
          file_id: number;
          start_line: number;
          end_line: number;
          content: string;
          path: string;
          language: string;
        }
      | undefined;
    if (!row) continue;
    hits.push({
      chunkId: row.chunk_id,
      fileId: row.file_id,
      path: row.path,
      language: row.language,
      startLine: row.start_line,
      endLine: row.end_line,
      content: row.content,
      score: r.score,
      rank: rank++,
    });
  }
  return hits;
}

/** Fallback substring search when BM25 finds nothing (e.g. exact symbols). */
export function literalSearch(db: Db, query: string, limit = 10): SearchHit[] {
  const q = query.trim();
  if (!q) return [];

  const rows = db
    .prepare(
      `SELECT c.id AS chunk_id, c.file_id AS file_id, c.start_line AS start_line,
              c.end_line AS end_line, c.content AS content,
              f.path AS path, f.language AS language
       FROM chunks c
       JOIN files f ON f.id = c.file_id
       WHERE c.content LIKE ? ESCAPE '\\'
       LIMIT ?`,
    )
    .all(`%${escapeLike(q)}%`, limit) as Array<{
    chunk_id: number;
    file_id: number;
    start_line: number;
    end_line: number;
    content: string;
    path: string;
    language: string;
  }>;

  return rows.map((row, i) => ({
    chunkId: row.chunk_id,
    fileId: row.file_id,
    path: row.path,
    language: row.language,
    startLine: row.start_line,
    endLine: row.end_line,
    content: row.content,
    score: 1 / (i + 1),
    rank: i + 1,
  }));
}

function escapeLike(s: string): string {
  return s.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}
