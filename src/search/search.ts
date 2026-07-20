import type { Db } from "../core/db.js";
import type { ProviderKind, SearchHit, SearchMode } from "../types.js";
import { bm25Search, literalSearch } from "./bm25.js";
import {
  createEmbedder,
  mergeHybrid,
  vectorSearch,
} from "./embeddings.js";

export interface SearchOptions {
  limit?: number;
  mode?: SearchMode;
  provider?: ProviderKind;
}

export async function search(
  db: Db,
  query: string,
  options: SearchOptions = {},
): Promise<SearchHit[]> {
  const limit = options.limit ?? 8;
  const mode = options.mode ?? "bm25";
  const q = query.trim();
  if (!q) return [];

  if (mode === "bm25") {
    const hits = bm25Search(db, q, limit);
    if (hits.length) return hits;
    return literalSearch(db, q, limit);
  }

  const embedder = createEmbedder(options.provider ?? "none");
  if (!embedder) {
    const hits = bm25Search(db, q, limit);
    return hits.length ? hits : literalSearch(db, q, limit);
  }

  if (mode === "vector") {
    try {
      const hits = await vectorSearch(db, embedder, q, limit);
      if (hits.length) return hits;
    } catch {
      // fall through
    }
    return bm25Search(db, q, limit);
  }

  // hybrid
  const bm25Hits = bm25Search(db, q, limit * 2);
  let vectorHits: SearchHit[] = [];
  try {
    vectorHits = await vectorSearch(db, embedder, q, limit * 2);
  } catch {
    vectorHits = [];
  }
  if (!vectorHits.length) {
    return bm25Hits.slice(0, limit).map((h, i) => ({ ...h, rank: i + 1 }));
  }
  if (!bm25Hits.length) return vectorHits.slice(0, limit);
  return mergeHybrid(bm25Hits, vectorHits, limit);
}
