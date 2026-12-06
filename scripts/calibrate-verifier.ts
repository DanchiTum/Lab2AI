import { readFile } from 'node:fs/promises';
import { chatCompletionsModel } from '../src/agent/adapters';
import { judgeCriterion, type CriterionForJudge } from '../src/verify/judge';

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

async function readJsonl<T>(path: string): Promise<T[]> {
  const text = await readFile(path, 'utf8');
  return text.replace(/^\uFEFF/, '').split(/\r?\n/)
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line) as T);
}

async function main(): Promise<void> {
  if (!process.argv.includes('--run')) {
    throw new Error('Calibration is disabled until manual labels are completed and committed; use --run only afterward');
  }
  const cases = await readJsonl<CalibrationCase>('docs/lab2/calibration/cases.jsonl');
  const labels = await readJsonl<ManualLabel>('docs/lab2/calibration/manual-labels.jsonl');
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
  const model = chatCompletionsModel({
    url: `${baseUrl.replace(/\/$/, '')}/chat/completions`,
    model: modelId,
    temperature: 0,
    maxTokens: 512,
  });
  const results = [];
  for (const item of cases) {
    const criterion: CriterionForJudge = { id: item.criterion, description: item.description };
    const judged = await judgeCriterion(model, criterion, item.candidate);
    results.push({ ...item, judged });
  }
  const { writeFile } = await import('node:fs/promises');
  await writeFile(
    'docs/lab2/calibration/run.json',
    `${JSON.stringify({ model: modelId, results }, null, 2)}\n`,
    'utf8',
  );
}

if (process.argv[1]?.replaceAll('\\', '/').endsWith('/calibrate-verifier.ts')) {
  await main();
}
