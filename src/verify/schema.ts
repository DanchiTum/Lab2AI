import { z } from 'zod';

export const verificationCriteria = [
  'A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7', 'A8',
] as const;

export type VerificationCriterion = typeof verificationCriteria[number];

export const verificationResultSchema = z.strictObject({
  id: z.string().min(1),
  verdict: z.enum(['pass', 'fail', 'unknown']),
  reason: z.string().min(1),
  evidence: z.string(),
}).superRefine((result, context) => {
  if (result.verdict !== 'unknown' && result.evidence.trim() === '') {
    context.addIssue({
      code: 'custom',
      path: ['evidence'],
      message: 'evidence must be non-empty for pass or fail',
    });
  }
  if (result.verdict === 'unknown' && result.evidence.trim() !== '') {
    context.addIssue({
      code: 'custom',
      path: ['evidence'],
      message: 'evidence must be empty for unknown',
    });
  }
});

export const verificationReportSchema = z.strictObject({
  results: z.array(verificationResultSchema),
});

export type VerificationResult = z.infer<typeof verificationResultSchema>;
export type VerificationReport = z.infer<typeof verificationReportSchema>;

export function parseVerificationReport(
  value: unknown,
  expectedCriteria: readonly string[] = verificationCriteria,
): VerificationReport {
  const parsed = verificationReportSchema.parse(value);
  const expected = new Set(expectedCriteria);
  const seen = new Set<string>();

  for (const result of parsed.results) {
    if (!expected.has(result.id)) {
      throw new Error(`Unknown verification criterion: ${result.id}`);
    }
    if (seen.has(result.id)) {
      throw new Error(`Duplicate verification criterion: ${result.id}`);
    }
    seen.add(result.id);
  }

  const missing = expectedCriteria.filter((id) => !seen.has(id));
  if (missing.length > 0) {
    throw new Error(`Missing verification criteria: ${missing.join(', ')}`);
  }
  return parsed;
}

export function isBlocked(
  report: Readonly<{ readonly results: readonly Pick<VerificationResult, 'verdict'>[] }>,
): boolean {
  return report.results.some((result) => result.verdict === 'fail');
}
