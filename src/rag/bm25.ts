export interface BM25Document {
  readonly id: string;
  readonly text: string;
}

export interface BM25Result {
  readonly id: string;
  readonly score: number;
}

export interface BM25Options {
  readonly k1?: number;
  readonly b?: number;
}

export const DEFAULT_BM25_OPTIONS = {
  k1: 1.2,
  b: 0.75,
} as const;

export function tokenize(value: string): string[] {
  return (value.toLocaleLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])
    .filter((token) => token.length > 1);
}

export function bm25Search(
  documents: readonly BM25Document[],
  query: string,
  options: BM25Options = DEFAULT_BM25_OPTIONS,
): BM25Result[] {
  const k1 = options.k1 ?? DEFAULT_BM25_OPTIONS.k1;
  const b = options.b ?? DEFAULT_BM25_OPTIONS.b;
  if (!Number.isFinite(k1) || k1 < 0 || !Number.isFinite(b) || b < 0 || b > 1) {
    throw new Error('Invalid BM25 options');
  }

  const queryTokens = tokenize(query);
  if (queryTokens.length === 0 || documents.length === 0) {
    return [];
  }
  const termFrequencies = documents.map((document) => {
    const frequencies = new Map<string, number>();
    for (const token of tokenize(document.text)) {
      frequencies.set(token, (frequencies.get(token) ?? 0) + 1);
    }
    return frequencies;
  });
  const lengths = termFrequencies.map((frequencies) => (
    [...frequencies.values()].reduce((sum, value) => sum + value, 0)
  ));
  const averageLength = lengths.reduce((sum, value) => sum + value, 0) / documents.length;
  const uniqueQueryTokens = [...new Set(queryTokens)];
  const documentFrequency = new Map<string, number>();
  for (const token of uniqueQueryTokens) {
    documentFrequency.set(token, termFrequencies.filter((frequencies) => frequencies.has(token)).length);
  }

  return documents
    .map((document, index) => {
      const frequencies = termFrequencies[index] ?? new Map<string, number>();
      const length = lengths[index] ?? 0;
      const score = uniqueQueryTokens.reduce((sum, token) => {
        const frequency = frequencies.get(token) ?? 0;
        if (frequency === 0) {
          return sum;
        }
        const df = documentFrequency.get(token) ?? 0;
        const idf = Math.log(1 + ((documents.length - df + 0.5) / (df + 0.5)));
        const denominator = frequency + k1 * (1 - b + b * (length / (averageLength || 1)));
        return sum + idf * ((frequency * (k1 + 1)) / denominator);
      }, 0);
      return { id: document.id, score };
    })
    .filter((result) => result.score > 0)
    .sort((left, right) => right.score - left.score || left.id.localeCompare(right.id));
}
