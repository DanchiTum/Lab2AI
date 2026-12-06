import path from 'node:path';
import { execFile } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import { chatCompletionsModel } from '../src/agent/adapters';
import { addUsage, ZERO_USAGE, priceUsd, type Usage } from '../src/cost';
import { MODELS } from '../src/models';
import {
  assertSafeDiff,
  judgeCriterion,
  type CriterionForJudge,
  type MaterialCompleteness,
} from '../src/verify/judge';
import { isBlocked, type VerificationResult } from '../src/verify/schema';

const SPEC_PATH = 'docs/lab2/spec.md';
const DEFAULT_DIFF_PATH = 'docs/lab2/verify-input.diff';
const OUTPUT_PATH = 'docs/lab2/verify-run.json';

export interface VerificationRunResult {
  readonly id: string;
  readonly verdict?: VerificationResult['verdict'];
  readonly source?: 'model' | 'applicability-check';
  readonly reason?: string;
  readonly evidence?: string;
  readonly evidenceText?: string;
  readonly attempts?: number;
  readonly latencyMs?: number;
  readonly usage?: Usage;
  readonly costUsd?: number;
  readonly error?: string;
}

export interface VerificationRun {
  readonly provider: 'ollama';
  readonly model: string;
  readonly criteria: readonly CriterionForJudge[];
  readonly results: readonly VerificationRunResult[];
  readonly material?: {
    readonly path: string;
    readonly completeness?: MaterialCompleteness;
  };
  readonly blocked?: boolean;
  readonly error?: string;
}

const execFileAsync = promisify(execFile);

function normalizeMaterial(value: string): string {
  return value.replaceAll('\r\n', '\n').trimEnd();
}

export async function jsonlCompleteness(
  materialPath: string,
): Promise<MaterialCompleteness | undefined> {
  if (!materialPath.toLowerCase().endsWith('.jsonl')) {
    return undefined;
  }
  const resolved = path.resolve(materialPath);
  const relative = path.relative(process.cwd(), resolved);
  if (relative === '' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    return undefined;
  }
  const gitPath = relative.split(path.sep).join('/');
  try {
    const [candidate, head] = await Promise.all([
      readFile(resolved, 'utf8'),
      execFileAsync('git', ['show', `HEAD:${gitPath}`]).then((result) => result.stdout),
    ]);
    return {
      complete: normalizeMaterial(candidate) === normalizeMaterial(head),
      source: `HEAD:${gitPath}`,
    };
  } catch {
    return {
      complete: false,
      source: `HEAD:${gitPath} (unavailable)`,
    };
  }
}

export function readCriteria(spec: string): CriterionForJudge[] {
  const criteria: CriterionForJudge[] = [];
  for (const match of spec.matchAll(/^\|\s*(A[1-8])\s*\|\s*([^|]+)\|/gm)) {
    const id = match[1];
    const description = match[2]?.trim();
    if (id !== undefined && description !== undefined) {
      criteria.push({ id, description });
    }
  }
  const ids = new Set(criteria.map((criterion) => criterion.id));
  if (criteria.length !== 8 || ids.size !== 8) {
    throw new Error('docs/lab2/spec.md must contain exactly one criterion for each A1-A8');
  }
  return criteria;
}

async function saveRun(path: string, run: VerificationRun): Promise<void> {
  await writeFile(path, `${JSON.stringify(run, null, 2)}\n`, 'utf8');
}

function printResult(result: VerificationRunResult): void {
  const usage = result.usage;
  console.log([
    result.id,
    result.verdict ?? 'error',
    result.attempts ?? '-',
    result.latencyMs === undefined ? '-' : Math.round(result.latencyMs),
    usage?.inputTokens ?? '-',
    usage?.cachedTokens ?? '-',
    usage?.outputTokens ?? '-',
    result.costUsd === undefined ? '-' : result.costUsd.toFixed(6),
  ].join(' | '));
}

export async function runVerification(
  diffPath = process.argv[2] ?? DEFAULT_DIFF_PATH,
  outputPath = OUTPUT_PATH,
): Promise<VerificationRun> {
  const modelId = process.env.VERIFY_MODEL;
  const baseUrl = process.env.VERIFY_BASE_URL;
  if (!modelId || !baseUrl) {
    throw new Error('VERIFY_MODEL and VERIFY_BASE_URL are required');
  }

  const [specText, diff] = await Promise.all([
    readFile(SPEC_PATH, 'utf8'),
    readFile(diffPath, 'utf8'),
  ]);
  assertSafeDiff(diff);
  const completeness = await jsonlCompleteness(diffPath);
  const criteria = readCriteria(specText);
  const model = chatCompletionsModel({
    url: `${baseUrl.replace(/\/$/, '')}/chat/completions`,
    model: modelId,
    temperature: 0,
    maxTokens: 512,
  });
  const results: VerificationRunResult[] = [];
  let totalUsage = ZERO_USAGE;

  console.log('id | verdict | attempts | latencyMs | input | cached | output | costUsd');
  console.log('---|---|---:|---:|---:|---:|---:|---:');
  for (const criterion of criteria) {
    try {
      const judged = await judgeCriterion(model, criterion, diff, {
        ...(completeness === undefined ? {} : { completeness }),
        errorLogPath: 'docs/lab2/verify-errors.jsonl',
      });
      totalUsage = addUsage(totalUsage, judged.usage);
      const result: VerificationRunResult = {
        id: judged.result.id,
        verdict: judged.result.verdict,
        source: judged.source,
        reason: judged.result.reason,
        evidence: judged.result.evidence,
        evidenceText: judged.evidenceText,
        attempts: judged.attempts,
        latencyMs: judged.latencyMs,
        usage: judged.usage,
        costUsd: priceUsd(MODELS.local, judged.usage),
      };
      results.push(result);
      printResult(result);
    } catch (error) {
      const result: VerificationRunResult = {
        id: criterion.id,
        source: 'model',
        error: error instanceof Error ? error.message : String(error),
      };
      results.push(result);
      printResult(result);
      const failedRun: VerificationRun = {
        provider: 'ollama',
        model: modelId,
        criteria,
        results,
        ...(completeness === undefined ? {} : {
          material: { path: diffPath, completeness },
        }),
        error: result.error ?? 'Verification failed',
      };
      await saveRun(outputPath, failedRun);
      throw error;
    }
  }

  const report: VerificationRun = {
    provider: 'ollama',
    model: modelId,
    criteria,
    results,
    ...(completeness === undefined ? {} : {
      material: { path: diffPath, completeness },
    }),
    blocked: results.some((result) => result.verdict === 'fail'),
  };
  await saveRun(outputPath, report);
  console.log(
    `total | ${isBlocked({ results: results.filter((result): result is VerificationResult => result.verdict !== undefined) }) ? 'blocked' : 'not-blocked'}`
    + ` | tokens ${totalUsage.inputTokens}/${totalUsage.cachedTokens}/${totalUsage.outputTokens}`,
  );
  return report;
}

if (process.argv[1]?.replaceAll('\\', '/').endsWith('/verify.ts')) {
  try {
    const report = await runVerification();
    process.exitCode = report.blocked === true ? 1 : 0;
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
