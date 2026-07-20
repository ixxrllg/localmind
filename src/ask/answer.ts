import type { Db } from "../core/db.js";
import type { AskResult, LocalMindConfig, ProviderKind, SearchHit } from "../types.js";
import { search } from "../search/search.js";

export interface AskOptions {
  limit?: number;
  mode?: "auto" | "extractive" | "generative";
  provider?: ProviderKind;
}

export async function ask(
  db: Db,
  config: LocalMindConfig,
  question: string,
  options: AskOptions = {},
): Promise<AskResult> {
  const started = Date.now();
  const q = question.trim();
  if (!q) {
    return {
      question,
      answer: "Please provide a non-empty question.",
      mode: "extractive",
      provider: "none",
      hits: [],
      tookMs: 0,
    };
  }

  const provider = options.provider ?? config.provider;
  const hits = await search(db, q, {
    limit: options.limit ?? 6,
    mode: provider === "none" ? "bm25" : "hybrid",
    provider,
  });

  const wantGenerative =
    options.mode === "generative" ||
    (options.mode !== "extractive" && provider !== "none");

  if (wantGenerative && hits.length) {
    try {
      const answer = await generateAnswer(q, hits, provider);
      return {
        question: q,
        answer,
        mode: "generative",
        provider,
        hits,
        tookMs: Date.now() - started,
      };
    } catch (err) {
      const fallback = buildExtractiveAnswer(q, hits);
      return {
        question: q,
        answer: `${fallback}\n\n_(Generative answer failed: ${
          err instanceof Error ? err.message : String(err)
        }; showing extractive result.)_`,
        mode: "extractive",
        provider,
        hits,
        tookMs: Date.now() - started,
      };
    }
  }

  return {
    question: q,
    answer: buildExtractiveAnswer(q, hits),
    mode: "extractive",
    provider: "none",
    hits,
    tookMs: Date.now() - started,
  };
}

function buildExtractiveAnswer(question: string, hits: SearchHit[]): string {
  if (!hits.length) {
    return [
      `No relevant context found for: "${question}"`,
      "",
      "Tips:",
      "- Run `localmind index` after code changes",
      "- Try more specific identifiers (function/class names)",
      "- Check `localmind status` for index size",
    ].join("\n");
  }

  const lines: string[] = [
    `## Answer (extractive)`,
    "",
    `Based on ${hits.length} relevant chunk(s) in the local index:`,
    "",
  ];

  for (const hit of hits) {
    const snippet = trimSnippet(hit.content, 500);
    lines.push(`### ${hit.rank}. \`${hit.path}\` (L${hit.startLine}–${hit.endLine})`);
    lines.push(`Score: ${hit.score.toFixed(4)}`);
    lines.push("```" + fenceLang(hit.language));
    lines.push(snippet);
    lines.push("```");
    lines.push("");
  }

  lines.push("---");
  lines.push(
    "Citations only — no LLM was used. Set provider to `openai` or `ollama` (and API env vars) for generative answers.",
  );

  return lines.join("\n");
}

function trimSnippet(text: string, max: number): string {
  const t = text.trim();
  if (t.length <= max) return t;
  return t.slice(0, max).trimEnd() + "\n…";
}

function fenceLang(language: string): string {
  const map: Record<string, string> = {
    typescript: "ts",
    javascript: "js",
    python: "python",
    rust: "rust",
    go: "go",
    markdown: "md",
    json: "json",
    yaml: "yaml",
    shell: "bash",
  };
  return map[language] ?? language;
}

async function generateAnswer(
  question: string,
  hits: SearchHit[],
  provider: ProviderKind,
): Promise<string> {
  const context = hits
    .map(
      (h, i) =>
        `[${i + 1}] ${h.path}:${h.startLine}-${h.endLine}\n${h.content}`,
    )
    .join("\n\n---\n\n");

  const system = [
    "You are LocalMind, a precise codebase assistant.",
    "Answer using ONLY the provided context chunks.",
    "Cite sources as [n] with file paths.",
    "If the context is insufficient, say what is missing.",
    "Be concise and technical.",
  ].join(" ");

  const user = `Question: ${question}\n\nContext:\n${context}`;

  if (provider === "openai" || (provider === "none" && process.env.OPENAI_API_KEY)) {
    return openaiChat(system, user);
  }
  if (provider === "ollama") {
    return ollamaChat(system, user);
  }
  throw new Error("No generative provider configured");
}

async function openaiChat(system: string, user: string): Promise<string> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw new Error("OPENAI_API_KEY is not set");
  const baseUrl = (
    process.env.OPENAI_BASE_URL?.trim() || "https://api.openai.com/v1"
  ).replace(/\/$/, "");
  const model = process.env.OPENAI_MODEL?.trim() || "gpt-4o-mini";

  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0.2,
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
    }),
  });
  if (!res.ok) {
    throw new Error(`OpenAI chat failed (${res.status}): ${await res.text()}`);
  }
  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const content = data.choices?.[0]?.message?.content?.trim();
  if (!content) throw new Error("Empty OpenAI response");
  return content;
}

async function ollamaChat(system: string, user: string): Promise<string> {
  const baseUrl = (
    process.env.OLLAMA_BASE_URL?.trim() ||
    process.env.OLLAMA_HOST?.trim() ||
    "http://127.0.0.1:11434"
  ).replace(/\/$/, "");
  const model = process.env.OLLAMA_MODEL?.trim() || "llama3.2";

  const res = await fetch(`${baseUrl}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      stream: false,
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
      options: { temperature: 0.2 },
    }),
  });
  if (!res.ok) {
    throw new Error(`Ollama chat failed (${res.status}): ${await res.text()}`);
  }
  const data = (await res.json()) as {
    message?: { content?: string };
  };
  const content = data.message?.content?.trim();
  if (!content) throw new Error("Empty Ollama response");
  return content;
}
