import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { ask } from "../ask/answer.js";
import { loadConfig } from "../core/config.js";
import { closeDb, openDb } from "../core/db.js";
import { resolveRoot } from "../core/paths.js";
import { findRelatedFiles } from "../graph/related.js";
import { runIndex } from "../indexer/indexer.js";
import { search } from "../search/search.js";
import { getStatus, formatBytes } from "../status.js";

const SearchInput = z.object({
  query: z.string().min(1),
  limit: z.number().int().min(1).max(50).optional(),
});

const AskInput = z.object({
  question: z.string().min(1),
  limit: z.number().int().min(1).max(20).optional(),
});

const RelatedInput = z.object({
  path: z.string().min(1),
  limit: z.number().int().min(1).max(50).optional(),
});

const ExplainInput = z.object({
  path: z.string().min(1),
  startLine: z.number().int().min(1).optional(),
  endLine: z.number().int().min(1).optional(),
});

export interface McpServerOptions {
  root?: string;
}

export async function startMcpServer(options: McpServerOptions = {}): Promise<void> {
  const root = resolveRoot(options.root);
  const config = loadConfig(root);

  const server = new Server(
    {
      name: "localmind",
      version: "0.1.0",
    },
    {
      capabilities: {
        tools: {},
      },
    },
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: [
      {
        name: "search_code",
        description:
          "Search the LocalMind index (BM25/hybrid) for code and docs relevant to a query. Returns ranked chunks with paths and line ranges.",
        inputSchema: {
          type: "object",
          properties: {
            query: { type: "string", description: "Natural language or symbol query" },
            limit: { type: "number", description: "Max results (default 8)" },
          },
          required: ["query"],
        },
      },
      {
        name: "ask_codebase",
        description:
          "Ask a question about the indexed codebase. Uses local retrieval; generative answers if a provider is configured.",
        inputSchema: {
          type: "object",
          properties: {
            question: { type: "string" },
            limit: { type: "number" },
          },
          required: ["question"],
        },
      },
      {
        name: "find_related_files",
        description:
          "Find files related via import/link graph edges for a given path or module name.",
        inputSchema: {
          type: "object",
          properties: {
            path: { type: "string", description: "File path or import fragment" },
            limit: { type: "number" },
          },
          required: ["path"],
        },
      },
      {
        name: "explain_file",
        description:
          "Return indexed content for a file (optionally a line range) from the LocalMind database.",
        inputSchema: {
          type: "object",
          properties: {
            path: { type: "string" },
            startLine: { type: "number" },
            endLine: { type: "number" },
          },
          required: ["path"],
        },
      },
      {
        name: "index_status",
        description: "Show LocalMind index statistics for the current project.",
        inputSchema: {
          type: "object",
          properties: {},
        },
      },
      {
        name: "reindex",
        description:
          "Re-index the project (incremental by default). Use full=true to rebuild everything.",
        inputSchema: {
          type: "object",
          properties: {
            full: { type: "boolean" },
          },
        },
      },
    ],
  }));

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const name = request.params.name;
    const args = (request.params.arguments ?? {}) as Record<string, unknown>;

    try {
      switch (name) {
        case "search_code": {
          const input = SearchInput.parse(args);
          const db = openDb(root);
          try {
            const hits = await search(db, input.query, {
              limit: input.limit ?? 8,
              provider: config.provider,
              mode: config.provider === "none" ? "bm25" : "hybrid",
            });
            return {
              content: [
                {
                  type: "text" as const,
                  text: JSON.stringify(hits, null, 2),
                },
              ],
            };
          } finally {
            closeDb(db);
          }
        }
        case "ask_codebase": {
          const input = AskInput.parse(args);
          const db = openDb(root);
          try {
            const result = await ask(db, config, input.question, {
              limit: input.limit,
            });
            return {
              content: [
                {
                  type: "text" as const,
                  text: JSON.stringify(
                    {
                      answer: result.answer,
                      mode: result.mode,
                      provider: result.provider,
                      tookMs: result.tookMs,
                      citations: result.hits.map((h) => ({
                        path: h.path,
                        startLine: h.startLine,
                        endLine: h.endLine,
                        score: h.score,
                      })),
                    },
                    null,
                    2,
                  ),
                },
              ],
            };
          } finally {
            closeDb(db);
          }
        }
        case "find_related_files": {
          const input = RelatedInput.parse(args);
          const db = openDb(root);
          try {
            const related = findRelatedFiles(db, input.path, input.limit ?? 15);
            return {
              content: [
                {
                  type: "text" as const,
                  text: JSON.stringify(related, null, 2),
                },
              ],
            };
          } finally {
            closeDb(db);
          }
        }
        case "explain_file": {
          const input = ExplainInput.parse(args);
          const db = openDb(root);
          try {
            const pathQ = input.path.replace(/\\/g, "/");
            const file = db
              .prepare(
                `SELECT id, path, language, line_count FROM files
                 WHERE path = ? OR path LIKE ? OR path LIKE ?
                 ORDER BY CASE WHEN path = ? THEN 0 ELSE 1 END
                 LIMIT 1`,
              )
              .get(pathQ, `%/${pathQ}`, `%${pathQ}%`, pathQ) as
              | {
                  id: number;
                  path: string;
                  language: string;
                  line_count: number;
                }
              | undefined;

            if (!file) {
              return {
                content: [
                  {
                    type: "text" as const,
                    text: `File not found in index: ${input.path}`,
                  },
                ],
                isError: true,
              };
            }

            const chunks = db
              .prepare(
                `SELECT start_line, end_line, content FROM chunks
                 WHERE file_id = ?
                 ORDER BY chunk_index`,
              )
              .all(file.id) as Array<{
              start_line: number;
              end_line: number;
              content: string;
            }>;

            const start = input.startLine ?? 1;
            const end = input.endLine ?? file.line_count;
            const filtered = chunks.filter(
              (c) => c.end_line >= start && c.start_line <= end,
            );

            const text = [
              `# ${file.path} (${file.language})`,
              `Lines ${start}–${end}`,
              "",
              ...filtered.map(
                (c) =>
                  `## L${c.start_line}–${c.end_line}\n\`\`\`\n${c.content}\n\`\`\``,
              ),
            ].join("\n");

            return {
              content: [{ type: "text" as const, text }],
            };
          } finally {
            closeDb(db);
          }
        }
        case "index_status": {
          const status = getStatus(root);
          const text = [
            `Root: ${status.root}`,
            `Files: ${status.fileCount}`,
            `Chunks: ${status.chunkCount}`,
            `Terms: ${status.termCount}`,
            `Edges: ${status.edgeCount}`,
            `Embeddings: ${status.embeddingCount}`,
            `DB: ${formatBytes(status.dbSizeBytes)}`,
            `Last indexed: ${status.lastIndexedAt ?? "never"}`,
            `Provider: ${status.config.provider}`,
          ].join("\n");
          return {
            content: [{ type: "text" as const, text }],
          };
        }
        case "reindex": {
          const full = Boolean(args.full);
          const stats = await runIndex(config, {
            full,
            quiet: true,
          });
          return {
            content: [
              {
                type: "text" as const,
                text: JSON.stringify(stats, null, 2),
              },
            ],
          };
        }
        default:
          return {
            content: [
              {
                type: "text" as const,
                text: `Unknown tool: ${name}`,
              },
            ],
            isError: true,
          };
      }
    } catch (err) {
      return {
        content: [
          {
            type: "text" as const,
            text: err instanceof Error ? err.message : String(err),
          },
        ],
        isError: true,
      };
    }
  });

  const transport = new StdioServerTransport();
  await server.connect(transport);
}
