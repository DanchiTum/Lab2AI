import { describe, expect, it } from 'vitest';

import type { Model } from '../src/agent/agent-loop';
import { ZERO_USAGE } from '../src/cost';
import { assertSafeDiff, judgeCriterion } from '../src/verify/judge';
import {
  isBlocked,
  parseVerificationReport,
  verificationReportSchema,
} from '../src/verify/schema';

const criterion = { id: 'A1', description: 'All tests pass' };
const valid = {
  results: [{
    id: 'A1',
    verdict: 'pass' as const,
    reason: 'The supplied test result is successful.',
    evidence: 'file.ts:10',
  }],
};

const modelWith = (...responses: string[]): Model => {
  let index = 0;
  return async () => ({
    text: responses[index++] ?? responses[responses.length - 1] ?? '',
    calls: [],
    usage: ZERO_USAGE,
  });
};

describe('verification schema', () => {
  it('accepts a valid report', () => {
    expect(parseVerificationReport(valid, ['A1'])).toEqual(valid);
  });

  it('rejects invalid verdicts and extra fields', () => {
    expect(() => verificationReportSchema.parse({
      results: [{ ...valid.results[0], verdict: 'maybe' }],
    })).toThrow();
    expect(() => verificationReportSchema.parse({
      results: [{ ...valid.results[0], extra: true }],
    })).toThrow();
  });

  it('rejects duplicate or missing criteria', () => {
    expect(() => parseVerificationReport({
      results: [valid.results[0], valid.results[0]],
    }, ['A1'])).toThrow('Duplicate');
    expect(() => parseVerificationReport({ results: [] }, ['A1'])).toThrow('Missing');
  });

  it('rejects non-unknown results without evidence', () => {
    expect(() => parseVerificationReport({
      results: [{ ...valid.results[0], evidence: '' }],
    }, ['A1'])).toThrow();
  });

  it('requires empty evidence for unknown and unknown does not block', () => {
    const report = parseVerificationReport({
      results: [{
        id: 'A1',
        verdict: 'unknown',
        reason: 'The evidence is insufficient.',
        evidence: '',
      }],
    }, ['A1']);
    expect(isBlocked(report)).toBe(false);
  });

  it('fail blocks the change', () => {
    const report = parseVerificationReport({
      results: [{
        id: 'A1',
        verdict: 'fail',
        reason: 'The criterion is contradicted.',
        evidence: 'scripts/example.ts:2',
      }],
    }, ['A1']);
    expect(isBlocked(report)).toBe(true);
  });
});

describe('judgeCriterion', () => {
  it('performs one retry after an invalid response', async () => {
    const judged = await judgeCriterion(
      modelWith('not json', JSON.stringify(valid)),
      criterion,
      'diff --git a/file.ts b/file.ts\n+++ b/file.ts\n+export const value = 1;',
    );
    expect(judged.attempts).toBe(2);
    expect(judged.result.verdict).toBe('pass');
  });

  it('rejects a dangerous diff before calling the model', async () => {
    let calls = 0;
    const model: Model = async () => {
      calls += 1;
      return { text: JSON.stringify(valid), calls: [], usage: ZERO_USAGE };
    };
    await expect(judgeCriterion(
      model,
      criterion,
      'diff --git a/.env.local b/.env.local\n+OPENAI_API_KEY=secret',
    )).rejects.toThrow('secret');
    expect(calls).toBe(0);
    expect(() => assertSafeDiff('Authorization: Bearer abc')).toThrow();
  });
});
