import fs from "node:fs";
import {
  DEFAULT_CONFIG,
  type LocalMindConfig,
  type ProviderKind,
} from "../types.js";
import { configPath, ensureLocalmindDir, resolveRoot } from "./paths.js";

function nowIso(): string {
  return new Date().toISOString();
}

export interface InitOptions {
  root?: string;
  provider?: ProviderKind;
  include?: string[];
  exclude?: string[];
  force?: boolean;
}

export function createDefaultConfig(root: string, opts: InitOptions = {}): LocalMindConfig {
  const ts = nowIso();
  return {
    ...DEFAULT_CONFIG,
    root,
    provider: opts.provider ?? "none",
    include: opts.include ?? [],
    exclude: opts.exclude ?? [],
    createdAt: ts,
    updatedAt: ts,
  };
}

export function loadConfig(root?: string): LocalMindConfig {
  const resolved = resolveRoot(root);
  const file = configPath(resolved);
  if (!fs.existsSync(file)) {
    throw new Error(
      `LocalMind is not initialized in ${resolved}. Run: localmind init`,
    );
  }
  const raw = fs.readFileSync(file, "utf8");
  const parsed = JSON.parse(raw) as LocalMindConfig;
  // Always trust the actual root we loaded from (portable repos / moves).
  return { ...parsed, root: resolved };
}

export function saveConfig(config: LocalMindConfig): void {
  ensureLocalmindDir(config.root);
  const next: LocalMindConfig = {
    ...config,
    updatedAt: nowIso(),
  };
  fs.writeFileSync(configPath(config.root), JSON.stringify(next, null, 2) + "\n", "utf8");
}

export function initConfig(opts: InitOptions = {}): {
  config: LocalMindConfig;
  created: boolean;
} {
  const root = resolveRoot(opts.root);
  const file = configPath(root);
  if (fs.existsSync(file) && !opts.force) {
    return { config: loadConfig(root), created: false };
  }
  const config = createDefaultConfig(root, opts);
  saveConfig(config);
  return { config, created: true };
}

export function detectProviderFromEnv(): ProviderKind {
  if (process.env.OPENAI_API_KEY) return "openai";
  if (process.env.OLLAMA_BASE_URL || process.env.OLLAMA_HOST) return "ollama";
  return "none";
}
