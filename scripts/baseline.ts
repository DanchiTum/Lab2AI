import { createHash } from 'node:crypto';
import { readFile, readdir, writeFile, rename } from 'node:fs/promises';
import { chatCompletionsModel } from '../src/agent/adapters';
import type { Message } from '../src/agent/agent-loop';
import { priceUsd, type Usage } from '../src/cost';
import { type ModelSpec } from '../src/models';
import { validateGolden } from './validate-golden';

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
  readonly error?: string;
  readonly verdict?: 'correct' | 'partial' | 'wrong' | 'refused';
}

interface BaselineRun {
  readonly model: string;
  readonly provider: 'openrouter';
  readonly system: string;
  readonly querySha256: string;
  readonly results: readonly BaselineResult[];
}

const OPENROUTER_FREE_SPEC: ModelSpec = {
  id: 'openrouter-free',
  provider: 'openai',
  inputPerMTok: 0,
  outputPerMTok: 0,
  pricingUrl: 'https://openrouter.ai/models',
};

function hashQueries(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function logResult(result: BaselineResult): void {
  console.log(JSON.stringify({
    id: result.id,
    completedAt: result.completedAt,
    latencyMs: Math.round(result.latencyMs),
    tokens: result.usage === undefined ? null : {
      input: result.usage.inputTokens,
      cached: result.usage.cachedTokens,
      output: result.usage.outputTokens,
    },
    status: result.error === undefined ? 'success' : 'error',
  }));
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
  if (!apiKey) {
    throw new Error('OPENROUTER_API_KEY is required; no paid fallback is configured');
  }
  if (!modelId || !modelId.endsWith(':free')) {
    throw new Error('OPENROUTER_MODEL must end with :free; no paid fallback is configured');
  }

  const queryText = await readFile(inputPath, 'utf8');
  const querySha256 = hashQueries(queryText);
  const documentIds = new Set(
    (await readdir('corpus'))
      .filter((name) => name.endsWith('.md'))
      .map((name) => name.slice(0, -3)),
  );
  const validation = validateGolden(queryText, documentIds);
  if (!validation.ok) {
    throw new Error(`Golden validation failed:\n${validation.errors.join('\n')}`);
  }

  const configured = await readFile(outputPath, 'utf8')
    .then((text) => JSON.parse(text) as BaselineRun)
    .catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') {
        return {
          model: modelId,
          provider: 'openrouter' as const,
          system: SYSTEM_INSTRUCTION,
          querySha256,
          results: [],
        };
      }
      throw error;
    });
  if (
    configured.model !== modelId
    || configured.provider !== 'openrouter'
    || configured.system !== SYSTEM_INSTRUCTION
    || configured.querySha256 !== querySha256
  ) {
    throw new Error('Existing baseline checkpoint does not match model, system prompt, or query-set SHA-256');
  }

  const completed = new Map(
    configured.results
      .filter((result) => result.response !== undefined && result.error === undefined)
      .map((result) => [result.id, result]),
  );
  const queries: readonly BaselineQuery[] = validation.records;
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
        costUsd: priceUsd(OPENROUTER_FREE_SPEC, turn.usage),
      };
      if (turn.text.trim() === '') {
        throw new Error('Model returned an empty response');
      }
      completed.set(query.id, result);
      await saveRun(outputPath, {
        ...configured,
        model: modelId,
        querySha256,
        results: [...completed.values()],
      });
      logResult(result);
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
      await saveRun(outputPath, {
        ...configured,
        model: modelId,
        querySha256,
        results: [...completed.values()],
      });
      logResult(result);
      const errorMessage = result.error ?? '';
      if (errorMessage.includes('HTTP 429')) {
        throw new Error('OpenRouter returned HTTP 429; progress saved. Re-run to continue successful queries.');
      }
      throw error;
    }
  }
}

if (process.argv[1]?.replaceAll('\\', '/').endsWith('/baseline.ts')) {
  await runBaseline();
}
