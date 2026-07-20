import type { Db } from "../core/db.js";
import { insertEmbedding } from "../core/db.js";
import type { ProviderKind, SearchHit } from "../types.js";

export interface Embedder {
  readonly model: string;
  readonly provider: ProviderKind;
  embed(texts: string[]): Promise<Float32Array[]>;
}

export function createEmbedder(provider: ProviderKind): Embedder | null {
  if (provider === "openai" && process.env.OPENAI_API_KEY) {
    return new OpenAIEmbedder();
  }
  if (provider === "ollama") {
    return new OllamaEmbedder();
  }
  // Auto-detect openai key even if config says none? Keep explicit.
  if (provider === "none" && process.env.OPENAI_API_KEY) {
    return new OpenAIEmbedder();
  }
  return null;
}

class OpenAIEmbedder implements Embedder {
  readonly provider: ProviderKind = "openai";
  readonly model: string;
  private baseUrl: string;
  private apiKey: string;

  constructor() {
    this.model =
      process.env.OPENAI_EMBEDDING_MODEL?.trim() || "text-embedding-3-small";
    this.baseUrl = (
      process.env.OPENAI_BASE_URL?.trim() || "https://api.openai.com/v1"
    ).replace(/\/$/, "");
    this.apiKey = process.env.OPENAI_API_KEY ?? "";
  }

  async embed(texts: string[]): Promise<Float32Array[]> {
    if (!texts.length) return [];
    const res = await fetch(`${this.baseUrl}/embeddings`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify({
        model: this.model,
        input: texts.map((t) => t.slice(0, 8000)),
      }),
    });
    if (!res.ok) {
      const body = await res.text();
      throw new Error(`OpenAI embeddings failed (${res.status}): ${body}`);
    }
    const data = (await res.json()) as {
      data: Array<{ embedding: number[]; index: number }>;
    };
    const sorted = [...data.data].sort((a, b) => a.index - b.index);
    return sorted.map((d) => Float32Array.from(d.embedding));
  }
}

class OllamaEmbedder implements Embedder {
  readonly provider: ProviderKind = "ollama";
  readonly model: string;
  private baseUrl: string;

  constructor() {
    this.model =
      process.env.OLLAMA_EMBEDDING_MODEL?.trim() || "nomic-embed-text";
    this.baseUrl = (
      process.env.OLLAMA_BASE_URL?.trim() ||
      process.env.OLLAMA_HOST?.trim() ||
      "http://127.0.0.1:11434"
    ).replace(/\/$/, "");
  }

  async embed(texts: string[]): Promise<Float32Array[]> {
    const out: Float32Array[] = [];
    for (const text of texts) {
      const res = await fetch(`${this.baseUrl}/api/embeddings`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: this.model,
          prompt: text.slice(0, 8000),
        }),
      });
      if (!res.ok) {
        const body = await res.text();
        throw new Error(`Ollama embeddings failed (${res.status}): ${body}`);
      }
      const data = (await res.json()) as { embedding: number[] };
      out.push(Float32Array.from(data.embedding));
    }
    return out;
  }
}

export async function storeEmbeddingsForChunks(
  db: Db,
  embedder: Embedder,
  items: Array<{ chunkId: number; content: string }>,
  batchSize = 16,
): Promise<number> {
  let stored = 0;
  for (let i = 0; i < items.length; i += batchSize) {
    const batch = items.slice(i, i + batchSize);
    const vectors = await embedder.embed(batch.map((b) => b.content));
    for (let j = 0; j < batch.length; j++) {
      const item = batch[j]!;
      const vec = vectors[j];
      if (!vec) continue;
      insertEmbedding(db, item.chunkId, embedder.model, vec);
      stored++;
    }
  }
  return stored;
}

function cosine(a: Float32Array, b: Float32Array): number {
  const n = Math.min(a.length, b.length);
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < n; i++) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    dot += x * y;
    na += x * x;
    nb += y * y;
  }
  if (na === 0 || nb === 0) return 0;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}

export async function vectorSearch(
  db: Db,
  embedder: Embedder,
  query: string,
  limit = 10,
): Promise<SearchHit[]> {
  const [qVec] = await embedder.embed([query]);
  if (!qVec) return [];

  const rows = db
    .prepare(
      `SELECT e.chunk_id AS chunk_id, e.vector AS vector, e.dims AS dims,
              c.file_id AS file_id, c.start_line AS start_line, c.end_line AS end_line,
              c.content AS content, f.path AS path, f.language AS language
       FROM embeddings e
       JOIN chunks c ON c.id = e.chunk_id
       JOIN files f ON f.id = c.file_id`,
    )
    .all() as Array<{
    chunk_id: number;
    vector: Buffer;
    dims: number;
    file_id: number;
    start_line: number;
    end_line: number;
    content: string;
    path: string;
    language: string;
  }>;

  const scored = rows
    .map((row) => {
      const buf = Buffer.isBuffer(row.vector) ? row.vector : Buffer.from(row.vector as ArrayBuffer);
      const vec = new Float32Array(
        buf.buffer,
        buf.byteOffset,
        Math.floor(buf.byteLength / 4),
      );
      return {
        row,
        score: cosine(qVec, vec),
      };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);

  return scored.map((s, i) => ({
    chunkId: s.row.chunk_id,
    fileId: s.row.file_id,
    path: s.row.path,
    language: s.row.language,
    startLine: s.row.start_line,
    endLine: s.row.end_line,
    content: s.row.content,
    score: s.score,
    rank: i + 1,
  }));
}

export function mergeHybrid(
  bm25Hits: SearchHit[],
  vectorHits: SearchHit[],
  limit: number,
): SearchHit[] {
  const map = new Map<number, SearchHit & { bm25: number; vec: number }>();

  const maxB = Math.max(...bm25Hits.map((h) => h.score), 1e-9);
  const maxV = Math.max(...vectorHits.map((h) => h.score), 1e-9);

  for (const h of bm25Hits) {
    map.set(h.chunkId, {
      ...h,
      bm25: h.score / maxB,
      vec: 0,
      score: 0,
    });
  }
  for (const h of vectorHits) {
    const existing = map.get(h.chunkId);
    if (existing) {
      existing.vec = h.score / maxV;
    } else {
      map.set(h.chunkId, {
        ...h,
        bm25: 0,
        vec: h.score / maxV,
        score: 0,
      });
    }
  }

  const merged = [...map.values()]
    .map((h) => ({
      ...h,
      score: 0.55 * h.bm25 + 0.45 * h.vec,
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);

  return merged.map((h, i) => ({
    chunkId: h.chunkId,
    fileId: h.fileId,
    path: h.path,
    language: h.language,
    startLine: h.startLine,
    endLine: h.endLine,
    content: h.content,
    score: h.score,
    rank: i + 1,
  }));
}
