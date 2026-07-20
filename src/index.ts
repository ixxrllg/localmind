/**
 * LocalMind public API — use from scripts or embed in tools.
 */
export { ask } from "./ask/answer.js";
export {
  createDefaultConfig,
  detectProviderFromEnv,
  initConfig,
  loadConfig,
  saveConfig,
} from "./core/config.js";
export { closeDb, openDb } from "./core/db.js";
export {
  configPath,
  dbPath,
  isInitialized,
  localmindDir,
  resolveRoot,
} from "./core/paths.js";
export { findRelatedFiles } from "./graph/related.js";
export { chunkText } from "./indexer/chunker.js";
export { runIndex } from "./indexer/indexer.js";
export { startMcpServer } from "./mcp/server.js";
export { search } from "./search/search.js";
export { bm25Search } from "./search/bm25.js";
export { tokenize } from "./search/tokenize.js";
export { formatBytes, getStatus } from "./status.js";
export type {
  AskResult,
  IndexStats,
  LocalMindConfig,
  ProviderKind,
  RelatedFile,
  SearchHit,
  SearchMode,
  StatusInfo,
} from "./types.js";
