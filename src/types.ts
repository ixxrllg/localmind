/** Supported embedding / answer providers. */
export type ProviderKind = "none" | "openai" | "ollama";

/** How search ranks results. */
export type SearchMode = "bm25" | "vector" | "hybrid";

export interface LocalMindConfig {
  /** Schema version for migrations. */
  version: number;
  /** Absolute path to the project root. */
  root: string;
  /** Relative paths (posix) to include; empty = whole root. */
  include: string[];
  /** Extra gitignore-style patterns. */
  exclude: string[];
  /** Max file size to index (bytes). */
  maxFileBytes: number;
  /** Target chunk size in characters. */
  chunkSize: number;
  /** Overlap between consecutive chunks in characters. */
  chunkOverlap: number;
  /** Preferred answer provider. */
  provider: ProviderKind;
  /** Embedding model id when provider supports it. */
  embeddingModel?: string;
  /** Chat model id when provider supports it. */
  chatModel?: string;
  /** When true, re-index only changed files by default. */
  incremental: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface FileRecord {
  id: number;
  path: string;
  absPath: string;
  language: string;
  size: number;
  mtimeMs: number;
  contentHash: string;
  lineCount: number;
  indexedAt: string;
}

export interface ChunkRecord {
  id: number;
  fileId: number;
  chunkIndex: number;
  startLine: number;
  endLine: number;
  content: string;
  contentHash: string;
  tokenCount: number;
  path?: string;
  language?: string;
}

export interface SearchHit {
  chunkId: number;
  fileId: number;
  path: string;
  language: string;
  startLine: number;
  endLine: number;
  content: string;
  score: number;
  rank: number;
}

export interface AskResult {
  question: string;
  answer: string;
  mode: "extractive" | "generative";
  provider: ProviderKind;
  hits: SearchHit[];
  tookMs: number;
}

export interface IndexStats {
  filesScanned: number;
  filesIndexed: number;
  filesSkipped: number;
  filesRemoved: number;
  chunksCreated: number;
  durationMs: number;
}

export interface StatusInfo {
  root: string;
  dbPath: string;
  config: LocalMindConfig;
  fileCount: number;
  chunkCount: number;
  termCount: number;
  edgeCount: number;
  embeddingCount: number;
  lastIndexedAt: string | null;
  dbSizeBytes: number;
}

export interface GraphEdge {
  id: number;
  sourcePath: string;
  targetPath: string;
  relation: string;
}

export interface RelatedFile {
  path: string;
  relation: string;
  score: number;
}

export const DEFAULT_CONFIG: Omit<LocalMindConfig, "root" | "createdAt" | "updatedAt"> = {
  version: 1,
  include: [],
  exclude: [],
  maxFileBytes: 512 * 1024,
  chunkSize: 1200,
  chunkOverlap: 150,
  provider: "none",
  incremental: true,
};
