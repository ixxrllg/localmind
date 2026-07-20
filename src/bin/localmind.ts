#!/usr/bin/env node
import { runCli } from "../cli/program.js";

runCli(process.argv).catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error(`localmind: ${message}`);
  if (err instanceof Error && err.stack && process.env.DEBUG) {
    console.error(err.stack);
  }
  process.exit(1);
});
