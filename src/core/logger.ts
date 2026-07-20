import pc from "picocolors";

export type LogLevel = "debug" | "info" | "warn" | "error" | "silent";

const LEVEL_ORDER: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
  silent: 100,
};

let currentLevel: LogLevel = "info";

export function setLogLevel(level: LogLevel): void {
  currentLevel = level;
}

export function getLogLevel(): LogLevel {
  return currentLevel;
}

function shouldLog(level: LogLevel): boolean {
  return LEVEL_ORDER[level] >= LEVEL_ORDER[currentLevel];
}

export const log = {
  debug(message: string): void {
    if (shouldLog("debug")) console.error(pc.dim(`[debug] ${message}`));
  },
  info(message: string): void {
    if (shouldLog("info")) console.error(pc.cyan("ℹ") + " " + message);
  },
  success(message: string): void {
    if (shouldLog("info")) console.error(pc.green("✔") + " " + message);
  },
  warn(message: string): void {
    if (shouldLog("warn")) console.error(pc.yellow("⚠") + " " + message);
  },
  error(message: string): void {
    if (shouldLog("error")) console.error(pc.red("✖") + " " + message);
  },
  plain(message: string): void {
    if (shouldLog("info")) console.log(message);
  },
};
