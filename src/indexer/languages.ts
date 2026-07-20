import path from "node:path";

const EXT_LANG: Record<string, string> = {
  ".ts": "typescript",
  ".tsx": "typescript",
  ".mts": "typescript",
  ".cts": "typescript",
  ".js": "javascript",
  ".jsx": "javascript",
  ".mjs": "javascript",
  ".cjs": "javascript",
  ".py": "python",
  ".rs": "rust",
  ".go": "go",
  ".java": "java",
  ".kt": "kotlin",
  ".kts": "kotlin",
  ".cs": "csharp",
  ".cpp": "cpp",
  ".cc": "cpp",
  ".cxx": "cpp",
  ".c": "c",
  ".h": "c",
  ".hpp": "cpp",
  ".rb": "ruby",
  ".php": "php",
  ".swift": "swift",
  ".scala": "scala",
  ".sh": "shell",
  ".bash": "shell",
  ".zsh": "shell",
  ".ps1": "powershell",
  ".sql": "sql",
  ".md": "markdown",
  ".mdx": "markdown",
  ".json": "json",
  ".jsonc": "json",
  ".yaml": "yaml",
  ".yml": "yaml",
  ".toml": "toml",
  ".ini": "ini",
  ".env": "dotenv",
  ".html": "html",
  ".css": "css",
  ".scss": "scss",
  ".less": "less",
  ".vue": "vue",
  ".svelte": "svelte",
  ".xml": "xml",
  ".graphql": "graphql",
  ".gql": "graphql",
  ".proto": "protobuf",
  ".dockerfile": "dockerfile",
  ".txt": "text",
  ".csv": "csv",
  ".r": "r",
  ".lua": "lua",
  ".zig": "zig",
  ".ex": "elixir",
  ".exs": "elixir",
  ".erl": "erlang",
  ".hs": "haskell",
  ".clj": "clojure",
  ".dart": "dart",
};

const INDEXABLE_EXT = new Set(Object.keys(EXT_LANG));

/** Special filenames without useful extensions. */
const SPECIAL_NAMES: Record<string, string> = {
  dockerfile: "dockerfile",
  makefile: "makefile",
  gemfile: "ruby",
  rakefile: "ruby",
  procfile: "text",
  license: "text",
  readme: "markdown",
  changelog: "markdown",
  contributing: "markdown",
  authors: "text",
  "cmakelists.txt": "cmake",
};

export function detectLanguage(filePath: string): string {
  const base = path.basename(filePath).toLowerCase();
  if (SPECIAL_NAMES[base]) return SPECIAL_NAMES[base];
  // README.md etc. already handled by extension
  const ext = path.extname(base).toLowerCase();
  if (EXT_LANG[ext]) return EXT_LANG[ext];
  // e.g. .eslintrc.json already covered; bare .gitignore
  if (base.startsWith(".") && !ext) return "config";
  return "text";
}

export function isIndexablePath(filePath: string): boolean {
  const base = path.basename(filePath).toLowerCase();
  if (SPECIAL_NAMES[base]) return true;
  if (base === "dockerfile" || base.startsWith("dockerfile.")) return true;
  if (base.endsWith(".md") || base.endsWith(".mdx")) return true;
  const ext = path.extname(base).toLowerCase();
  return INDEXABLE_EXT.has(ext);
}

/** Binary / junk extensions we never open. */
export const BINARY_EXTENSIONS = new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".webp",
  ".ico",
  ".bmp",
  ".svg",
  ".pdf",
  ".zip",
  ".gz",
  ".tar",
  ".7z",
  ".rar",
  ".exe",
  ".dll",
  ".so",
  ".dylib",
  ".bin",
  ".o",
  ".a",
  ".class",
  ".jar",
  ".war",
  ".pyc",
  ".pyo",
  ".wasm",
  ".woff",
  ".woff2",
  ".ttf",
  ".eot",
  ".mp3",
  ".mp4",
  ".avi",
  ".mov",
  ".webm",
  ".lock",
]);
