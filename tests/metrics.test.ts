import { describe, expect, it } from 'vitest';
import {
  docsAtK,
  mean,
  proportionCI95,
  recallAtK,
  reciprocalRank,
  transitions,
} from '../src/metrics';

describe('RAG metrics', () => {
  const results = [
    { docId: 'doc-a' },
    { docId: 'doc-a' },
    { docId: 'doc-b' },
    { docId: 'doc-c' },
  ];

  it('deduplicates documents at k and calculates recall and reciprocal rank', () => {
    expect(docsAtK(results, 3)).toEqual(['doc-a', 'doc-b']);
    expect(recallAtK(results, ['doc-a', 'doc-b'], 3)).toBe(1);
    expect(reciprocalRank(results, ['doc-b'], 3)).toBeCloseTo(1 / 3);
    expect(recallAtK(results, ['doc-z'], 2)).toBe(0);
    expect(reciprocalRank(results, ['doc-z'], 2)).toBe(0);
  });

  it('excludes unanswerable queries from recall and MRR', () => {
    expect(recallAtK(results, [], 5)).toBeNull();
    expect(reciprocalRank(results, [], 5)).toBeNull();
    expect(recallAtK([], ['doc-a'], 5)).toBe(0);
    expect(reciprocalRank([], ['doc-a'], 5)).toBe(0);
  });

  it('calculates means and normal 95% proportion intervals', () => {
    expect(mean([0.25, 0.75])).toBe(0.5);
    expect(mean([])).toBeNull();
    const interval = proportionCI95(17, 17);
    expect(interval.n).toBe(17);
    expect(interval.proportion).toBe(1);
    expect(interval.lower).toBeLessThanOrEqual(1);
    expect(interval.upper).toBe(1);
    expect(proportionCI95(0, 0).proportion).toBeNull();
  });

  it('counts baseline to RAG verdict transitions', () => {
    expect(transitions(
      [{ id: 'q-01', verdict: 'wrong' }, { id: 'q-02', verdict: 'refused' }],
      [{ id: 'q-01', verdict: 'correct' }, { id: 'q-02', verdict: 'refused' }],
    )).toEqual({
      'wrong -> correct': 1,
      'refused -> refused': 1,
    });
  });
});
