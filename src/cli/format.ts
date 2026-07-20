import pc from "picocolors";
import type { AskResult, IndexStats, SearchHit, StatusInfo } from "../types.js";
import { formatBytes } from "../status.js";

export function printInitResult(root: string, created: boolean): void {
  if (created) {
    console.log(pc.green("✔") + ` LocalMind initialized in ${pc.bold(root)}`);
    console.log(`  Config: ${pc.dim(".localmind/config.json")}`);
    console.log(`  Next:   ${pc.cyan("localmind index")}`);
  } else {
    console.log(pc.yellow("⚠") + ` Already initialized: ${root}`);
    console.log(`  Use ${pc.cyan("--force")} to reinitialize.`);
  }
}

export function printIndexStats(stats: IndexStats): void {
  console.log(pc.green("✔") + " Index complete");
  console.log(`  Scanned:  ${stats.filesScanned}`);
  console.log(`  Indexed:  ${stats.filesIndexed}`);
  console.log(`  Skipped:  ${stats.filesSkipped}`);
  console.log(`  Removed:  ${stats.filesRemoved}`);
  console.log(`  Chunks:   ${stats.chunksCreated}`);
  console.log(`  Duration: ${(stats.durationMs / 1000).toFixed(2)}s`);
}

export function printStatus(status: StatusInfo): void {
  console.log(pc.bold("LocalMind status"));
  console.log(`  Root:       ${status.root}`);
  console.log(`  Provider:   ${status.config.provider}`);
  console.log(`  Files:      ${status.fileCount}`);
  console.log(`  Chunks:     ${status.chunkCount}`);
  console.log(`  Terms:      ${status.termCount}`);
  console.log(`  Graph edges:${status.edgeCount}`);
  console.log(`  Embeddings: ${status.embeddingCount}`);
  console.log(`  DB size:    ${formatBytes(status.dbSizeBytes)}`);
  console.log(`  Last index: ${status.lastIndexedAt ?? "never"}`);
  console.log(`  DB path:    ${pc.dim(status.dbPath)}`);
}

export function printSearchHits(hits: SearchHit[]): void {
  if (!hits.length) {
    console.log(pc.yellow("No results."));
    return;
  }
  for (const hit of hits) {
    console.log(
      pc.cyan(`#${hit.rank}`) +
        ` ${pc.bold(hit.path)}` +
        pc.dim(`:${hit.startLine}-${hit.endLine}`) +
        pc.dim(`  score=${hit.score.toFixed(4)}`),
    );
    const preview = hit.content
      .split("\n")
      .slice(0, 6)
      .map((l) => "    " + l)
      .join("\n");
    console.log(pc.dim(preview));
    if (hit.content.split("\n").length > 6) {
      console.log(pc.dim("    …"));
    }
    console.log();
  }
}

export function printAskResult(result: AskResult, json = false): void {
  if (json) {
    console.log(JSON.stringify(result, null, 2));
    return;
  }
  console.log(result.answer);
  console.log();
  console.log(
    pc.dim(
      `mode=${result.mode} provider=${result.provider} hits=${result.hits.length} took=${result.tookMs}ms`,
    ),
  );
}
