import { readFile } from 'node:fs/promises';
import { z } from 'zod';

export const goldenTags = ['easy', 'hard', 'unanswerable', 'injection'] as const;

export const goldenQuerySchema = z.object({
  id: z.string().min(1),
  query: z.string().min(1),
  expected: z.union([
    z.string().min(1),
    z.array(z.string().min(1)).min(1),
  ]),
  must_cite: z.array(z.string().min(1)),
  tags: z.array(z.enum(goldenTags)).min(1),
}).strict();

export type GoldenQuery = z.infer<typeof goldenQuerySchema>;

export interface GoldenValidationResult {
  readonly records: readonly GoldenQuery[];
  readonly errors: readonly string[];
  readonly ok: boolean;
}

function expectedFacts(record: GoldenQuery): readonly string[] {
  return Array.isArray(record.expected) ? record.expected : [record.expected];
}

export function validateGolden(
  input: string,
  availableDocumentIds: ReadonlySet<string>,
): GoldenValidationResult {
  const errors: string[] = [];
  const records: GoldenQuery[] = [];
  const seenIds = new Set<string>();
  const lines = input.replace(/^\uFEFF/, '').split(/\r?\n/);

  lines.forEach((line, index) => {
    const text = line.trim();
    if (text === '') {
      return;
    }

    let value: unknown;
    try {
      value = JSON.parse(text);
    } catch (error) {
      errors.push(`line ${index + 1}: invalid JSON (${String(error)})`);
      return;
    }

    const parsed = goldenQuerySchema.safeParse(value);
    if (!parsed.success) {
      errors.push(`line ${index + 1}: ${z.prettifyError(parsed.error)}`);
      return;
    }

    const record = parsed.data;
    records.push(record);
    if (seenIds.has(record.id)) {
      errors.push(`line ${index + 1}: duplicate id "${record.id}"`);
    }
    seenIds.add(record.id);

    const isUnanswerable = record.tags.includes('unanswerable');
    if (isUnanswerable && record.must_cite.length > 0) {
      errors.push(`line ${index + 1}: unanswerable query must have empty must_cite`);
    }
    if (!isUnanswerable && record.must_cite.length === 0) {
      errors.push(`line ${index + 1}: answerable query must have non-empty must_cite`);
    }
    for (const documentId of record.must_cite) {
      if (!availableDocumentIds.has(documentId)) {
        errors.push(`line ${index + 1}: unknown document "${documentId}"`);
      }
    }
    for (const fact of expectedFacts(record)) {
      if (fact.length >= 12 && record.query.includes(fact)) {
        errors.push(`line ${index + 1}: query contains expected fact "${fact}"`);
      }
    }
  });

  if (records.length < 20) {
    errors.push(`expected at least 20 queries, got ${records.length}`);
  }
  const unanswerableCount = records.filter((record) => record.tags.includes('unanswerable')).length;
  if (unanswerableCount < 3) {
    errors.push(`expected at least 3 unanswerable queries, got ${unanswerableCount}`);
  }
  const injectionCount = records.filter((record) => record.tags.includes('injection')).length;
  if (injectionCount < 2) {
    errors.push(`expected at least 2 injection queries, got ${injectionCount}`);
  }

  return { records, errors, ok: errors.length === 0 };
}

async function main(): Promise<void> {
  const goldenPath = process.argv[2] ?? 'docs/lab2/golden/queries.jsonl';
  const corpusPath = process.argv[3] ?? 'corpus';
  const { readdir } = await import('node:fs/promises');
  const documentIds = new Set(
    (await readdir(corpusPath))
      .filter((name) => name.endsWith('.md'))
      .map((name) => name.slice(0, -3)),
  );
  const result = validateGolden(await readFile(goldenPath, 'utf8'), documentIds);
  if (!result.ok) {
    console.error(result.errors.join('\n'));
    process.exitCode = 1;
    return;
  }
  console.log(`Validated ${result.records.length} golden queries.`);
}

if (process.argv[1]?.replaceAll('\\', '/').endsWith('/validate-golden.ts')) {
  await main();
}
