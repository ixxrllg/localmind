/** Minimal stopword set for code/docs search. */
const STOPWORDS = new Set([
  "a",
  "an",
  "the",
  "and",
  "or",
  "but",
  "if",
  "then",
  "else",
  "when",
  "at",
  "by",
  "for",
  "with",
  "about",
  "against",
  "between",
  "into",
  "through",
  "during",
  "before",
  "after",
  "above",
  "below",
  "to",
  "from",
  "up",
  "down",
  "in",
  "out",
  "on",
  "off",
  "over",
  "under",
  "again",
  "further",
  "once",
  "here",
  "there",
  "all",
  "any",
  "both",
  "each",
  "few",
  "more",
  "most",
  "other",
  "some",
  "such",
  "no",
  "nor",
  "not",
  "only",
  "own",
  "same",
  "so",
  "than",
  "too",
  "very",
  "can",
  "will",
  "just",
  "don",
  "should",
  "now",
  "is",
  "are",
  "was",
  "were",
  "be",
  "been",
  "being",
  "have",
  "has",
  "had",
  "do",
  "does",
  "did",
  "of",
  "as",
  "it",
  "its",
  "this",
  "that",
  "these",
  "those",
  "i",
  "you",
  "he",
  "she",
  "we",
  "they",
  "me",
  "my",
  "your",
  "our",
]);

/**
 * Tokenize text for BM25. Keeps identifiers split on camelCase / snake_case.
 */
export function tokenize(text: string): string[] {
  const raw = text
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .replace(/[_\-./\\]+/g, " ")
    .toLowerCase();

  const tokens: string[] = [];
  const re = /[a-z0-9]{2,}/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(raw))) {
    let t = m[0];
    if (STOPWORDS.has(t)) continue;
    if (/^\d+$/.test(t)) continue;
    t = lightStem(t);
    if (t.length < 2 || STOPWORDS.has(t)) continue;
    tokens.push(t);
  }
  return tokens;
}

/** Very light English stemmer — enough for code/docs search without a dependency. */
function lightStem(term: string): string {
  if (term.length <= 3) return term;
  if (term.endsWith("ies") && term.length > 5) return term.slice(0, -3) + "y";
  if (term.endsWith("ing") && term.length > 5) {
    const base = term.slice(0, -3);
    // running -> runn -> run; indexing -> index
    if (base.length >= 4 && base[base.length - 1] === base[base.length - 2]) {
      return base.slice(0, -1);
    }
    return base;
  }
  if (term.endsWith("ed") && term.length > 4) {
    const base = term.slice(0, -2);
    if (base.length >= 4 && base[base.length - 1] === base[base.length - 2]) {
      return base.slice(0, -1);
    }
    return base;
  }
  // Simple plural: tokens -> token, values -> value (avoid stripping "es" alone)
  if (
    term.endsWith("s") &&
    !term.endsWith("ss") &&
    !term.endsWith("us") &&
    !term.endsWith("is") &&
    term.length > 3
  ) {
    return term.slice(0, -1);
  }
  return term;
}

export function termFrequencies(tokens: string[]): Map<string, number> {
  const tf = new Map<string, number>();
  for (const t of tokens) {
    tf.set(t, (tf.get(t) ?? 0) + 1);
  }
  return tf;
}
