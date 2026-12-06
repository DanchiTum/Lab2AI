export interface RankedId {
  readonly id: string;
}

export interface RRFResult {
  readonly id: string;
  readonly score: number;
}

export function reciprocalRankFusion(
  rankings: readonly (readonly RankedId[])[],
  k = 60,
): RRFResult[] {
  if (!Number.isInteger(k) || k <= 0) {
    throw new Error('RRF k must be a positive integer');
  }
  const scores = new Map<string, number>();
  for (const ranking of rankings) {
    ranking.forEach((item, index) => {
      scores.set(item.id, (scores.get(item.id) ?? 0) + (1 / (k + index + 1)));
    });
  }
  return [...scores.entries()]
    .map(([id, score]) => ({ id, score }))
    .sort((left, right) => right.score - left.score || left.id.localeCompare(right.id));
}

export const rrf = reciprocalRankFusion;
