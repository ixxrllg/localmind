/**
 * Extract lightweight dependency edges from source (imports / requires).
 * Best-effort, language-agnostic regexes — good enough for a knowledge graph seed.
 */
export function extractRelations(
  content: string,
  language: string,
): Array<{ target: string; relation: string }> {
  const edges: Array<{ target: string; relation: string }> = [];
  const seen = new Set<string>();

  const add = (target: string, relation: string) => {
    const t = normalizeTarget(target);
    if (!t) return;
    const key = `${relation}:${t}`;
    if (seen.has(key)) return;
    seen.add(key);
    edges.push({ target: t, relation });
  };

  // JS/TS: import x from 'y' / require('y') / export ... from 'y'
  if (language === "javascript" || language === "typescript" || language === "vue" || language === "svelte") {
    const fromRe =
      /(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+|)\s*['"]([^'"]+)['"]/g;
    const requireRe = /require\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
    const dynamicRe = /import\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
    let m: RegExpExecArray | null;
    while ((m = fromRe.exec(content))) add(m[1]!, "import");
    while ((m = requireRe.exec(content))) add(m[1]!, "import");
    while ((m = dynamicRe.exec(content))) add(m[1]!, "import");
  }

  // Python
  if (language === "python") {
    const importRe = /(?:from\s+([\w.]+)\s+import|import\s+([\w.]+))/g;
    let m: RegExpExecArray | null;
    while ((m = importRe.exec(content))) {
      add((m[1] || m[2])!, "import");
    }
  }

  // Go
  if (language === "go") {
    const goRe = /import\s+(?:\w+\s+)?["']([^"']+)["']/g;
    let m: RegExpExecArray | null;
    while ((m = goRe.exec(content))) add(m[1]!, "import");
    // multi-import blocks roughly handled by same pattern on each line
  }

  // Rust
  if (language === "rust") {
    const useRe = /use\s+((?:crate|super|self)?(?:::\w+)+)/g;
    let m: RegExpExecArray | null;
    while ((m = useRe.exec(content))) add(m[1]!, "import");
    const modRe = /mod\s+(\w+)\s*;/g;
    while ((m = modRe.exec(content))) add(m[1]!, "mod");
  }

  // Markdown links to local files
  if (language === "markdown") {
    const mdRe = /\[[^\]]*]\(([^)]+)\)/g;
    let m: RegExpExecArray | null;
    while ((m = mdRe.exec(content))) {
      const target = m[1]!;
      if (target.startsWith("http") || target.startsWith("#") || target.startsWith("mailto:")) {
        continue;
      }
      add(target.split("#")[0]!, "link");
    }
  }

  return edges;
}

function normalizeTarget(raw: string): string | null {
  let t = raw.trim().replace(/\\/g, "/");
  if (!t || t.length > 260) return null;
  // strip query/hash
  t = t.split("?")[0]?.split("#")[0] ?? t;
  if (!t) return null;
  return t;
}
