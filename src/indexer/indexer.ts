import fs from "node:fs";
import {
  clearChunksForFile,
  closeDb,
  deleteFileByPath,
  getFileByPath,
  insertChunk,
  insertEdge,
  insertPosting,
  getOrCreateTermId,
  listAllFilePaths,
  openDb,
  pruneOrphanTerms,
  upsertFile,
  withTransaction,
  type Db,
} from "../core/db.js";
import { sha256 } from "../core/hash.js";
import { log } from "../core/logger.js";
import type { IndexStats, LocalMindConfig } from "../types.js";
import { chunkText } from "./chunker.js";
import { buildIgnoreFilter } from "./ignore.js";
import { detectLanguage } from "./languages.js";
import { extractRelations } from "./relations.js";
import { looksBinary, walkFiles } from "./walker.js";
import { termFrequencies, tokenize } from "../search/tokenize.js";
import {
  createEmbedder,
  storeEmbeddingsForChunks,
} from "../search/embeddings.js";

export interface IndexOptions {
  full?: boolean;
  withEmbeddings?: boolean;
  quiet?: boolean;
}

export async function runIndex(
  config: LocalMindConfig,
  options: IndexOptions = {},
): Promise<IndexStats> {
  const started = Date.now();
  const db = openDb(config.root);
  const full = options.full ?? !config.incremental;

  const ig = buildIgnoreFilter(config.root, config.exclude);
  const walked = walkFiles({
    root: config.root,
    ig,
    include: config.include,
    maxFileBytes: config.maxFileBytes,
  });

  let filesIndexed = 0;
  let filesSkipped = 0;
  let chunksCreated = 0;
  let filesRemoved = 0;

  const seen = new Set<string>();
  const embeddingQueue: Array<{ chunkId: number; content: string }> = [];

  for (const file of walked) {
    seen.add(file.relPath);

    let content: string;
    try {
      const buf = fs.readFileSync(file.absPath);
      if (looksBinary(buf)) {
        filesSkipped++;
        continue;
      }
      content = buf.toString("utf8");
    } catch {
      filesSkipped++;
      continue;
    }

    // Skip if content has too many replacement characters / non-text
    if ((content.match(/\uFFFD/g) ?? []).length > 10) {
      filesSkipped++;
      continue;
    }

    const contentHash = sha256(content);
    const existing = getFileByPath(db, file.relPath);

    if (!full && existing && existing.content_hash === contentHash) {
      filesSkipped++;
      continue;
    }

    const language = detectLanguage(file.relPath);
    const lineCount = content.split(/\r?\n/).length;
    const chunks = chunkText(content, config.chunkSize, config.chunkOverlap);
    const relations = extractRelations(content, language);
    const indexedAt = new Date().toISOString();

    withTransaction(db, () => {
      const fileId = upsertFile(db, {
        path: file.relPath,
        absPath: file.absPath,
        language,
        size: file.size,
        mtimeMs: file.mtimeMs,
        contentHash,
        lineCount,
        indexedAt,
      });

      clearChunksForFile(db, fileId);

      for (const chunk of chunks) {
        const chunkId = insertChunk(db, {
          fileId,
          chunkIndex: chunk.chunkIndex,
          startLine: chunk.startLine,
          endLine: chunk.endLine,
          content: chunk.content,
          contentHash: chunk.contentHash,
          tokenCount: chunk.tokenCount,
        });
        chunksCreated++;

        const tf = termFrequencies(tokenize(chunk.content));
        for (const [term, freq] of tf) {
          const termId = getOrCreateTermId(db, term);
          insertPosting(db, termId, chunkId, freq);
        }

        embeddingQueue.push({ chunkId, content: chunk.content });
      }

      for (const rel of relations) {
        insertEdge(db, fileId, rel.target, rel.relation);
      }
    });

    filesIndexed++;
    if (!options.quiet && filesIndexed % 25 === 0) {
      log.info(`Indexed ${filesIndexed} files…`);
    }
  }

  // Remove deleted files from index
  const known = listAllFilePaths(db);
  for (const path of known) {
    if (!seen.has(path)) {
      deleteFileByPath(db, path);
      filesRemoved++;
    }
  }

  pruneOrphanTerms(db);

  let embeddingsStored = 0;
  if (options.withEmbeddings !== false) {
    const embedder = createEmbedder(config.provider);
    if (embedder && embeddingQueue.length) {
      if (!options.quiet) {
        log.info(
          `Computing embeddings with ${embedder.provider}/${embedder.model}…`,
        );
      }
      try {
        // Only embed newly processed chunks
        embeddingsStored = await storeEmbeddingsForChunks(
          db,
          embedder,
          embeddingQueue,
        );
      } catch (err) {
        log.warn(
          `Embedding step failed: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }
  }

  closeDb(db);

  const stats: IndexStats = {
    filesScanned: walked.length,
    filesIndexed,
    filesSkipped,
    filesRemoved,
    chunksCreated,
    durationMs: Date.now() - started,
  };

  if (!options.quiet && embeddingsStored > 0) {
    log.info(`Stored ${embeddingsStored} embeddings`);
  }

  return stats;
}

/** Index a single relative path (used by tests / future watch mode). */
export function indexSingleFile(
  db: Db,
  config: LocalMindConfig,
  absPath: string,
  relPath: string,
): number {
  const buf = fs.readFileSync(absPath);
  if (looksBinary(buf)) return 0;
  const content = buf.toString("utf8");
  const language = detectLanguage(relPath);
  const stat = fs.statSync(absPath);
  const chunks = chunkText(content, config.chunkSize, config.chunkOverlap);
  let count = 0;

  withTransaction(db, () => {
    const fileId = upsertFile(db, {
      path: relPath,
      absPath,
      language,
      size: stat.size,
      mtimeMs: Math.floor(stat.mtimeMs),
      contentHash: sha256(content),
      lineCount: content.split(/\r?\n/).length,
      indexedAt: new Date().toISOString(),
    });
    clearChunksForFile(db, fileId);
    for (const chunk of chunks) {
      const chunkId = insertChunk(db, {
        fileId,
        chunkIndex: chunk.chunkIndex,
        startLine: chunk.startLine,
        endLine: chunk.endLine,
        content: chunk.content,
        contentHash: chunk.contentHash,
        tokenCount: chunk.tokenCount,
      });
      count++;
      const tf = termFrequencies(tokenize(chunk.content));
      for (const [term, freq] of tf) {
        insertPosting(db, getOrCreateTermId(db, term), chunkId, freq);
      }
    }
    for (const rel of extractRelations(content, language)) {
      insertEdge(db, fileId, rel.target, rel.relation);
    }
  });

  return count;
}
