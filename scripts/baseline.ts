import { readFile, writeFile, rename } from 'node:fs/promises';
import { chatCompletionsModel } from '../src/agent/adapters';
import type { Message } from '../src/agent/agent-loop';
import { priceUsd, type Usage } from '../src/cost';
import { MODELS } from '../src/models';

const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';
const SYSTEM_INSTRUCTION = 'Answer the user query concisely. If the answer is not known, say so plainly.';
const INPUT_PATH = 'docs/lab2/golden/queries.jsonl';
const OUTPUT_PATH = 'docs/lab2/baseline-run.json';

interface BaselineQuery {
  readonly id: string;
  readonly query: string;
}

interface BaselineResult {
  readonly id: string;
  readonly response?: string;
  readonly model: string;
  readonly provider: string;
  readonly startedAt: string;
  readonly completedAt: string;
  readonly latencyMs: number;
  readonly usage?: Usage;
  readonly costUsd?: number;
  readonly listCostUsd?: number;
  readonly error?: string;
  readonly verdict?: 'correct' | 'partial' | 'wrong' | 'refused';
}

interface BaselineRun {
  readonly model: string;
  readonly provider: 'openrouter';
  readonly system: string;
  readonly results: readonly BaselineResult[];
}

function parseQueries(text: string): BaselineQuery[] {
  return text.replace(/^\uFEFF/, '').split(/\r?\n/)
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line) as BaselineQuery);
}

async function saveRun(path: string, run: BaselineRun): Promise<void> {
  const temporaryPath = `${path}.tmp`;
  await writeFile(temporaryPath, `${JSON.stringify(run, null, 2)}\n`, 'utf8');
  await rename(temporaryPath, path);
}

export async function runBaseline(
  inputPath = INPUT_PATH,
  outputPath = OUTPUT_PATH,
): Promise<void> {
  const apiKey = process.env.OPENROUTER_API_KEY;
  const modelId = process.env.OPENROUTER_MODEL;
  if (!apiKey || !modelId) {
    throw new Error('OPENROUTER_API_KEY and OPENROUTER_MODEL are required; no paid fallback is configured');
  }

  const configured = await readFile(outputPath, 'utf8')
    .then((text) => JSON.parse(text) as BaselineRun)
    .catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') {
        return { model: modelId, provider: 'openrouter' as const, system: SYSTEM_INSTRUCTION, results: [] };
      }
      throw error;
    });
  if (configured.model !== modelId || configured.provider !== 'openrouter') {
    throw new Error(`Existing baseline uses ${configured.provider}/${configured.model}; do not mix models in one measurement`);
  }

  const completed = new Map(
    configured.results
      .filter((result) => result.response !== undefined && result.error === undefined)
      .map((result) => [result.id, result]),
  );
  const queries = parseQueries(await readFile(inputPath, 'utf8'));
  const model = chatCompletionsModel({
    url: OPENROUTER_URL,
    model: modelId,
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'HTTP-Referer': 'https://github.com/DanchiTum/Lab2AI',
      'X-Title': 'Lab2AI baseline',
    },
  });

  for (const query of queries) {
    if (completed.has(query.id)) {
      continue;
    }
    const started = new Date();
    const startedMs = performance.now();
    try {
      const message: Message = { role: 'user', text: query.query };
      const turn = await model(SYSTEM_INSTRUCTION, [message], []);
      const completedAt = new Date();
      const result: BaselineResult = {
        id: query.id,
        response: turn.text,
        model: modelId,
        provider: 'openrouter',
        startedAt: started.toISOString(),
        completedAt: completedAt.toISOString(),
        latencyMs: performance.now() - startedMs,
        usage: turn.usage,
        costUsd: 0,
        listCostUsd: priceUsd(MODELS.cheap, turn.usage),
      };
      completed.set(query.id, result);
      await saveRun(outputPath, { ...configured, model: modelId, results: [...completed.values()] });
    } catch (error) {
      const completedAt = new Date();
      const result: BaselineResult = {
        id: query.id,
        model: modelId,
        provider: 'openrouter',
        startedAt: started.toISOString(),
        completedAt: completedAt.toISOString(),
        latencyMs: performance.now() - startedMs,
        error: error instanceof Error ? error.message : String(error),
      };
      completed.set(query.id, result);
      await saveRun(outputPath, { ...configured, model: modelId, results: [...completed.values()] });
      const errorMessage = result.error ?? '';
      if (errorMessage.includes('HTTP 429')) {
        console.error('OpenRouter returned HTTP 429; progress saved. Re-run to continue successful queries.');
        return;
      }
      throw error;
    }
  }
}

if (process.argv[1]?.replaceAll('\\', '/').endsWith('/baseline.ts')) {
  await runBaseline();
}
