import { Command } from "commander";
import { ask } from "../ask/answer.js";
import {
  detectProviderFromEnv,
  initConfig,
  loadConfig,
  saveConfig,
} from "../core/config.js";
import { closeDb, openDb } from "../core/db.js";
import { log, setLogLevel } from "../core/logger.js";
import { isInitialized, resolveRoot } from "../core/paths.js";
import { findRelatedFiles } from "../graph/related.js";
import { runIndex } from "../indexer/indexer.js";
import { startMcpServer } from "../mcp/server.js";
import { search } from "../search/search.js";
import { getStatus } from "../status.js";
import type { ProviderKind, SearchMode } from "../types.js";
import {
  printAskResult,
  printIndexStats,
  printInitResult,
  printSearchHits,
  printStatus,
} from "./format.js";

export function buildProgram(): Command {
  const program = new Command();

  program
    .name("localmind")
    .description(
      "Local knowledge & context engine for developers and AI agents (CLI + MCP)",
    )
    .version("0.1.0")
    .option("-r, --root <path>", "Project root (default: cwd)")
    .option("-q, --quiet", "Less logging", false)
    .option("--verbose", "Debug logging", false)
    .hook("preAction", (thisCommand) => {
      const opts = thisCommand.optsWithGlobals() as {
        quiet?: boolean;
        verbose?: boolean;
      };
      if (opts.verbose) setLogLevel("debug");
      else if (opts.quiet) setLogLevel("silent");
    });

  program
    .command("init")
    .description("Initialize LocalMind in a project")
    .option("-f, --force", "Overwrite existing config", false)
    .option(
      "-p, --provider <name>",
      "Provider: none | openai | ollama",
      "none",
    )
    .action((opts: { force?: boolean; provider?: string }, cmd: Command) => {
      const global = cmd.optsWithGlobals() as { root?: string };
      const root = resolveRoot(global.root);
      let provider = (opts.provider ?? "none") as ProviderKind;
      if (provider === "none") {
        const detected = detectProviderFromEnv();
        if (detected !== "none") provider = detected;
      }
      if (!["none", "openai", "ollama"].includes(provider)) {
        log.error(`Invalid provider: ${provider}`);
        process.exitCode = 1;
        return;
      }
      const { config, created } = initConfig({
        root,
        force: opts.force,
        provider,
      });
      // Ensure DB exists
      const db = openDb(config.root);
      closeDb(db);
      printInitResult(config.root, created);
    });

  program
    .command("index")
    .description("Index the project into the local knowledge base")
    .option("--full", "Force full re-index", false)
    .option("--no-embeddings", "Skip embedding generation")
    .action(async (opts: { full?: boolean; embeddings?: boolean }, cmd: Command) => {
      const global = cmd.optsWithGlobals() as { root?: string; quiet?: boolean };
      const root = resolveRoot(global.root);
      ensureInit(root);
      const config = loadConfig(root);
      log.info(`Indexing ${config.root}…`);
      const stats = await runIndex(config, {
        full: opts.full,
        withEmbeddings: opts.embeddings !== false,
        quiet: global.quiet,
      });
      printIndexStats(stats);
    });

  program
    .command("search")
    .description("Search the index")
    .argument("<query>", "Search query")
    .option("-n, --limit <n>", "Max results", "8")
    .option("-m, --mode <mode>", "bm25 | vector | hybrid", "bm25")
    .option("--json", "JSON output", false)
    .action(
      async (
        query: string,
        opts: { limit?: string; mode?: string; json?: boolean },
        cmd: Command,
      ) => {
        const global = cmd.optsWithGlobals() as { root?: string };
        const root = resolveRoot(global.root);
        ensureInit(root);
        const config = loadConfig(root);
        const db = openDb(root);
        try {
          const hits = await search(db, query, {
            limit: Number(opts.limit ?? 8),
            mode: (opts.mode ?? "bm25") as SearchMode,
            provider: config.provider,
          });
          if (opts.json) {
            console.log(JSON.stringify(hits, null, 2));
          } else {
            printSearchHits(hits);
          }
        } finally {
          closeDb(db);
        }
      },
    );

  program
    .command("ask")
    .description("Ask a question about the codebase")
    .argument("<question...>", "Your question")
    .option("-n, --limit <n>", "Context chunks", "6")
    .option("--extractive", "Force extractive (no LLM)", false)
    .option("--json", "JSON output", false)
    .action(
      async (
        questionParts: string[],
        opts: { limit?: string; extractive?: boolean; json?: boolean },
        cmd: Command,
      ) => {
        const global = cmd.optsWithGlobals() as { root?: string };
        const root = resolveRoot(global.root);
        ensureInit(root);
        const config = loadConfig(root);
        const question = questionParts.join(" ");
        const db = openDb(root);
        try {
          const result = await ask(db, config, question, {
            limit: Number(opts.limit ?? 6),
            mode: opts.extractive ? "extractive" : "auto",
          });
          printAskResult(result, opts.json);
        } finally {
          closeDb(db);
        }
      },
    );

  program
    .command("related")
    .description("Show files related via the import/link graph")
    .argument("<path>", "File path or module fragment")
    .option("-n, --limit <n>", "Max results", "15")
    .option("--json", "JSON output", false)
    .action(
      (
        pathArg: string,
        opts: { limit?: string; json?: boolean },
        cmd: Command,
      ) => {
        const global = cmd.optsWithGlobals() as { root?: string };
        const root = resolveRoot(global.root);
        ensureInit(root);
        const db = openDb(root);
        try {
          const related = findRelatedFiles(
            db,
            pathArg,
            Number(opts.limit ?? 15),
          );
          if (opts.json) {
            console.log(JSON.stringify(related, null, 2));
          } else if (!related.length) {
            console.log("No related files found.");
          } else {
            for (const r of related) {
              console.log(
                `${r.path}  ${pcDim(r.relation)}  score=${r.score.toFixed(2)}`,
              );
            }
          }
        } finally {
          closeDb(db);
        }
      },
    );

  program
    .command("status")
    .description("Show index status")
    .option("--json", "JSON output", false)
    .action((opts: { json?: boolean }, cmd: Command) => {
      const global = cmd.optsWithGlobals() as { root?: string };
      const root = resolveRoot(global.root);
      ensureInit(root);
      const status = getStatus(root);
      if (opts.json) {
        console.log(JSON.stringify(status, null, 2));
      } else {
        printStatus(status);
      }
    });

  program
    .command("mcp")
    .description("Start MCP server on stdio (for Cursor / Claude / agents)")
    .action(async (_opts: unknown, cmd: Command) => {
      const global = cmd.optsWithGlobals() as { root?: string };
      const root = resolveRoot(global.root);
      ensureInit(root);
      // MCP uses stdout for protocol — keep logs on stderr only
      setLogLevel("error");
      await startMcpServer({ root });
    });

  program
    .command("config")
    .description("Show or update LocalMind config")
    .option("--provider <name>", "Set provider: none | openai | ollama")
    .option("--json", "JSON output", false)
    .action(
      (
        opts: { provider?: string; json?: boolean },
        cmd: Command,
      ) => {
        const global = cmd.optsWithGlobals() as { root?: string };
        const root = resolveRoot(global.root);
        ensureInit(root);
        let config = loadConfig(root);
        if (opts.provider) {
          if (!["none", "openai", "ollama"].includes(opts.provider)) {
            log.error(`Invalid provider: ${opts.provider}`);
            process.exitCode = 1;
            return;
          }
          config = { ...config, provider: opts.provider as ProviderKind };
          saveConfig(config);
          log.success(`Provider set to ${opts.provider}`);
        }
        if (opts.json || !opts.provider) {
          console.log(JSON.stringify(config, null, 2));
        }
      },
    );

  return program;
}

function ensureInit(root: string): void {
  if (!isInitialized(root)) {
    log.error(`Not initialized: ${root}`);
    log.info("Run: localmind init");
    process.exit(1);
  }
}

function pcDim(s: string): string {
  // tiny helper to avoid importing picocolors in every line of related
  return `\u001b[2m${s}\u001b[0m`;
}

export async function runCli(argv = process.argv): Promise<void> {
  const program = buildProgram();
  await program.parseAsync(argv);
}
