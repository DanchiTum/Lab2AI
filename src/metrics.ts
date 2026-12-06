export interface RankedDocument {
  readonly docId: string;
}

export interface VerdictRecord {
  readonly id: string;
  readonly verdict: string | null;
}

export interface ProportionCI {
  readonly n: number;
  readonly successes: number;
  readonly proportion: number | null;
  readonly lower: number | null;
  readonly upper: number | null;
}

export function docsAtK(
  results: readonly RankedDocument[],
  k: number,
): string[] {
  if (!Number.isInteger(k) || k < 0) {
    throw new RangeError('k must be a non-negative integer');
  }
  return [...new Set(results.slice(0, k).map((result) => result.docId))];
}

export function recallAtK(
  results: readonly RankedDocument[],
  requiredDocuments: readonly string[],
  k: number,
): number | null {
  const required = new Set(requiredDocuments);
  if (required.size === 0) {
    return null;
  }
  const found = new Set(docsAtK(results, k));
  return [...required].filter((docId) => found.has(docId)).length / required.size;
}

export function reciprocalRank(
  results: readonly RankedDocument[],
  requiredDocuments: readonly string[],
  k: number,
): number | null {
  const required = new Set(requiredDocuments);
  if (required.size === 0) {
    return null;
  }
  const index = results
    .slice(0, k)
    .findIndex((result) => required.has(result.docId));
  return index === -1 ? 0 : 1 / (index + 1);
}

export function mean(values: readonly number[]): number | null {
  if (values.length === 0) {
    return null;
  }
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

export function proportionCI95(successes: number, n: number): ProportionCI {
  if (!Number.isInteger(successes) || !Number.isInteger(n) || n < 0 || successes < 0 || successes > n) {
    throw new RangeError('successes and n must satisfy 0 <= successes <= n');
  }
  if (n === 0) {
    return { n, successes, proportion: null, lower: null, upper: null };
  }
  const proportion = successes / n;
  const margin = 1.96 * Math.sqrt((proportion * (1 - proportion)) / n);
  return {
    n,
    successes,
    proportion,
    lower: Math.max(0, proportion - margin),
    upper: Math.min(1, proportion + margin),
  };
}

export function transitions(
  baseline: readonly VerdictRecord[],
  rag: readonly VerdictRecord[],
): Record<string, number> {
  const ragById = new Map(rag.map((record) => [record.id, record.verdict]));
  const counts: Record<string, number> = {};
  for (const baselineRecord of baseline) {
    const ragVerdict = ragById.get(baselineRecord.id);
    if (ragVerdict === undefined) {
      continue;
    }
    const key = `${baselineRecord.verdict ?? 'null'} -> ${ragVerdict ?? 'null'}`;
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return counts;
}
