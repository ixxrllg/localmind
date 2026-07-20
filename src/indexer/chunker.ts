import { sha256 } from "../core/hash.js";

export interface TextChunk {
  chunkIndex: number;
  startLine: number;
  endLine: number;
  content: string;
  contentHash: string;
  tokenCount: number;
}

/**
 * Split source into overlapping line-aware chunks.
 * Prefers breaking on blank lines near the soft limit.
 */
export function chunkText(
  text: string,
  chunkSize: number,
  chunkOverlap: number,
): TextChunk[] {
  const normalized = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  if (!normalized.trim()) return [];

  const lines = normalized.split("\n");
  const chunks: TextChunk[] = [];

  let startIdx = 0;
  let chunkIndex = 0;

  while (startIdx < lines.length) {
    let charCount = 0;
    let endIdx = startIdx;

    while (endIdx < lines.length) {
      const lineLen = (lines[endIdx]?.length ?? 0) + 1;
      if (endIdx > startIdx && charCount + lineLen > chunkSize) break;
      charCount += lineLen;
      endIdx++;
      // hard ceiling for pathological long lines
      if (charCount >= chunkSize * 1.5) break;
    }

    if (endIdx === startIdx) {
      // Single enormous line — force include
      endIdx = startIdx + 1;
    }

    // Prefer blank-line boundary in the second half of the chunk
    if (endIdx < lines.length) {
      const windowStart = startIdx + Math.floor((endIdx - startIdx) * 0.5);
      for (let i = endIdx - 1; i >= windowStart; i--) {
        if ((lines[i] ?? "").trim() === "") {
          endIdx = i + 1;
          break;
        }
      }
    }

    const slice = lines.slice(startIdx, endIdx).join("\n");
    const content = slice.trimEnd();
    if (content.trim().length > 0) {
      chunks.push({
        chunkIndex,
        startLine: startIdx + 1,
        endLine: endIdx,
        content,
        contentHash: sha256(content),
        tokenCount: estimateTokens(content),
      });
      chunkIndex++;
    }

    if (endIdx >= lines.length) break;

    // Overlap: step back enough lines to cover ~chunkOverlap chars
    let overlapChars = 0;
    let nextStart = endIdx;
    for (let i = endIdx - 1; i > startIdx; i--) {
      overlapChars += (lines[i]?.length ?? 0) + 1;
      nextStart = i;
      if (overlapChars >= chunkOverlap) break;
    }
    // Always advance to avoid infinite loop
    if (nextStart <= startIdx) nextStart = startIdx + 1;
    startIdx = nextStart;
  }

  return chunks;
}

/** Rough token estimate (~4 chars / token for code). */
export function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}
