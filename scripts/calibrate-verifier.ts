import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { chatCompletionsModel } from '../src/agent/adapters';
import {
  judgeCriterion,
  VERIFIER_RUBRIC,
  type CriterionForJudge,
} from '../src/verify/judge';

interface CalibrationCase {
  readonly id: string;
  readonly criterion: string;
  readonly description: string;
  readonly candidate: string;
  readonly source: string;
  readonly sha: string;
}

interface ManualLabel {
  readonly id: string;
  readonly verdict: '' | 'pass' | 'fail' | 'unknown';
  readonly reason: string;
  readonly evidence: string;
}

interface CalibrationRun {
  readonly model: string;
  readonly casesSha256: string;
  readonly manualLabelsSha256: string;
  readonly rubricSha256: string;
  readonly results: readonly Record<string, unknown>[];
}

async function readJsonl<T>(path: string): Promise<T[]> {
  const text = await readFile(path, 'utf8');
  return text.replace(/^\uFEFF/, '').split(/\r?\n/)
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line) as T);
}

function sha256(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

async function historicalCompleteness(
  item: CalibrationCase,
): Promise<{ complete: boolean; source: string } | undefined> {
  const pathMatch = item.source.match(/((?:docs|corpus)\/[A-Za-z0-9._/-]+\.(?:jsonl|md|ts))/);
  if (pathMatch === null || !pathMatch[1]?.endsWith('.jsonl')) {
    return undefined;
  }
  const { execFile } = await import('node:child_process');
  const { promisify } = await import('node:util');
  const run = promisify(execFile);
  const historical = await run('git', ['show', `${item.sha}:${pathMatch[1]}`]);
  const normalize = (value: string): string => value.replaceAll('\r\n', '\n').trimEnd();
  return {
    complete: normalize(historical.stdout) === normalize(item.candidate),
    source: `${item.sha}:${pathMatch[1]}`,
  };
}

async function readText(path: string): Promise<string> {
  return readFile(path, 'utf8');
}

async function main(): Promise<void> {
  if (!process.argv.includes('--run')) {
    throw new Error('Calibration is disabled until manual labels are completed and committed; use --run only afterward');
  }
  const casesPath = 'docs/lab2/calibration/cases.jsonl';
  const labelsPath = 'docs/lab2/calibration/manual-labels.jsonl';
  const [casesText, labelsText] = await Promise.all([
    readText(casesPath),
    readText(labelsPath),
  ]);
  const cases = casesText.replace(/^\uFEFF/, '').split(/\r?\n/)
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line) as CalibrationCase);
  const labels = labelsText.replace(/^\uFEFF/, '').split(/\r?\n/)
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line) as ManualLabel);
  const labelsById = new Map(labels.map((label) => [label.id, label]));
  const incomplete = cases.filter((item) => {
    const label = labelsById.get(item.id);
    return label === undefined || label.verdict === '' || label.reason.trim() === '';
  });
  if (incomplete.length > 0) {
    throw new Error(`Manual labels are incomplete for: ${incomplete.map((item) => item.id).join(', ')}`);
  }

  const modelId = process.env.VERIFY_MODEL;
  const baseUrl = process.env.VERIFY_BASE_URL;
  if (!modelId || !baseUrl) {
    throw new Error('VERIFY_MODEL and VERIFY_BASE_URL are required');
  }
  const casesSha256 = sha256(casesText);
  const manualLabelsSha256 = sha256(labelsText);
  const rubricSha256 = sha256(JSON.stringify(
    {
      rubric: VERIFIER_RUBRIC,
      criteria: cases.map(({ criterion, description }) => ({ criterion, description })),
    },
  ));
  const runPath = 'docs/lab2/calibration/run.json';
  const existing = await readFile(runPath, 'utf8')
    .then((text) => JSON.parse(text) as CalibrationRun)
    .catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') {
        return undefined;
      }
      throw error;
    });
  if (existing !== undefined && (
    existing.model !== modelId
    || existing.casesSha256 !== casesSha256
    || existing.manualLabelsSha256 !== manualLabelsSha256
    || existing.rubricSha256 !== rubricSha256
  )) {
    throw new Error('Existing calibration checkpoint does not match model, rubric, cases, or manual labels');
  }
  const caseIds = new Set(cases.map((item) => item.id));
  const savedIds = existing?.results.map((result) => result.id) ?? [];
  if (
    savedIds.some((id) => typeof id !== 'string' || !caseIds.has(id))
    || new Set(savedIds).size !== savedIds.length
  ) {
    throw new Error('Existing calibration checkpoint contains unknown or duplicate case IDs');
  }
  const model = chatCompletionsModel({
    url: `${baseUrl.replace(/\/$/, '')}/chat/completions`,
    model: modelId,
    temperature: 0,
    maxTokens: 512,
  });
  const results = [...(existing?.results ?? [])];
  const completed = new Set(results.map((result) => result.id));
  for (const item of cases) {
    if (completed.has(item.id)) {
      continue;
    }
    const criterion: CriterionForJudge = { id: item.criterion, description: item.description };
    const completeness = await historicalCompleteness(item);
    const judged = await judgeCriterion(model, criterion, item.candidate, {
      ...(completeness === undefined ? {} : { completeness }),
      errorLogPath: 'docs/lab2/verify-errors.jsonl',
    });
    const result = {
      ...item,
      judged: {
        verdict: judged.result.verdict,
        reason: judged.result.reason,
        evidence: judged.result.evidence,
        evidenceText: judged.evidenceText,
        attempts: judged.attempts,
        latencyMs: judged.latencyMs,
        usage: judged.usage,
      },
    };
    results.push(result);
    console.log(JSON.stringify({
      id: item.id,
      criterion: item.criterion,
      verdict: judged.result.verdict,
      attempts: judged.attempts,
      inputTokens: judged.usage.inputTokens,
      cachedTokens: judged.usage.cachedTokens,
      outputTokens: judged.usage.outputTokens,
      latencyMs: Math.round(judged.latencyMs),
    }));
    await writeFile(
      runPath,
      `${JSON.stringify({
        model: modelId,
        casesSha256,
        manualLabelsSha256,
        rubricSha256,
        results,
      }, null, 2)}\n`,
      'utf8',
    );
  }
}

if (process.argv[1]?.replaceAll('\\', '/').endsWith('/calibrate-verifier.ts')) {
  await main();
}
