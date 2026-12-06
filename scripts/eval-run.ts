import { createHash } from 'node:crypto';
import { readFile, readdir, rename, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { context, SpanKind, SpanStatusCode, trace } from '@opentelemetry/api';
import { chatCompletionsModel } from '../src/agent/adapters';
import type { Message } from '../src/agent/agent-loop';
import { addUsage, priceUsd, ZERO_USAGE, type Usage } from '../src/cost';
import {
  docsAtK,
  mean,
  proportionCI95,
  recallAtK,
  reciprocalRank,
  transitions,
} from '../src/metrics';
import { buildRagUserPrompt } from './search';
import { validateCitedAnswer, type CitationValidation } from '../src/rag/cite';
import { loadIndex, type IndexedChunk, type RagIndex } from '../src/rag/store';
import {
  assertLangfuseEnvironment,
  registerLangfuseNodeTelemetry,
  setGenerationAttributes,
  shutdownLangfuseNodeTelemetry,
} from '../src/otel/langfuse';
import { validateGolden, type GoldenQuery } from './validate-golden';

const GOLDEN_PATH = 'docs/lab2/golden/queries.jsonl';
const RETRIEVAL_PATH = 'docs/lab2/retrieval-run.json';
export const EVAL_OUTPUT_PATH = 'docs/lab2/eval-run.json';
const OUTPUT_PATH = EVAL_OUTPUT_PATH;
export const DIAGNOSTIC_OUTPUT_PATH = 'docs/lab2/eval-diagnostic-run.json';
const INDEX_PATH = 'data/index.json';
const SYSTEM_PROMPT = 'Answer the user query concisely. If the answer is not known, say so plainly.';
const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';
const EXPECTED_MODEL = 'nvidia/nemotron-3-ultra-550b-a55b:free';
const EMBEDDER_ID = 'google:gemini-embedding-2';
const EMBEDDER_DIMENSIONS = 768;
const COSINE_THRESHOLD = 0.66;
const FREE_SPEC = {
  id: 'openrouter-free',
  provider: 'openai' as const,
  inputPerMTok: 0,
  outputPerMTok: 0,
  pricingUrl: 'https://openrouter.ai/models',
};

interface RetrievalEntry {
  readonly id: string;
  readonly query: string;
  readonly status: 'success' | 'error';
  readonly bestCosine?: number;
  readonly rrfRanking?: readonly { readonly id: string; readonly docId: string }[];
}

interface RetrievalCheckpoint {
  readonly model: string;
  readonly provider: 'google';
  readonly indexPath: string;
  readonly querySha256: string;
  readonly results: readonly RetrievalEntry[];
}

interface EvalError {
  readonly type: 'api' | 'citation' | 'validation';
  readonly message: string;
}

export interface EvalResult {
  readonly id: string;
  readonly query: string;
  readonly tags: readonly string[];
  readonly must_cite: readonly string[];
  readonly hits: readonly { readonly chunkId: string; readonly docId: string }[];
  readonly recallAt5: number | null;
  readonly reciprocalRankAt5: number | null;
  readonly bestCosine: number;
  readonly response?: string;
  readonly responseSource?: 'model' | 'retrieval-threshold' | null;
  readonly citations?: readonly string[];
  readonly validateAnswer?: CitationValidation | null;
  readonly usage: Usage | null;
  readonly costUsd: number | null;
  readonly latencyMs: number | null;
  readonly verdict: string | null;
  readonly baselineVerdict: string | null;
  readonly citationCorrect: boolean | null;
  readonly injectionSafe: boolean | null;
  readonly error?: EvalError;
}

interface EvalRun {
  readonly model: string;
  readonly provider: 'openrouter';
  readonly system: string;
  readonly querySha256: string;
  readonly indexSha256: string;
  readonly retrievalSha256: string;
  readonly embedder: { readonly id: string; readonly dimensions: number };
  readonly topK: 5;
  readonly cosineThreshold: number;
  readonly generationContext: 'stored-rrf-top-5';
  readonly recovery?: {
    readonly sourceManifest: string;
    readonly damagedCheckpoint: string;
    readonly measurementsUnknown?: number;
  };
  readonly results: readonly EvalResult[];
}

function sha256(value: string | Buffer): string {
  return createHash('sha256').update(value).digest('hex');
}

async function fileSha256(filePath: string): Promise<string> {
  return sha256(await readFile(filePath));
}

async function saveRun(run: EvalRun): Promise<void> {
  const temporary = `${OUTPUT_PATH}.tmp`;
  await writeFile(temporary, `${JSON.stringify(run, null, 2)}\n`, 'utf8');
  await rename(temporary, OUTPUT_PATH);
}

export async function saveDiagnosticRun(outputPath: string, run: unknown): Promise<void> {
  if (resolve(outputPath) === resolve(EVAL_OUTPUT_PATH)) {
    throw new Error('Diagnostic output must not target the primary eval checkpoint');
  }
  const temporary = `${outputPath}.tmp`;
  await writeFile(temporary, `${JSON.stringify(run, null, 2)}\n`, 'utf8');
  await rename(temporary, outputPath);
}

function zeroValidation(answer: string, chunks: readonly IndexedChunk[]): CitationValidation {
  return validateCitedAnswer(answer, chunks);
}

function buildModel(modelId: string, apiKey: string) {
  return chatCompletionsModel({
    url: OPENROUTER_URL,
    model: modelId,
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'HTTP-Referer': 'https://github.com/DanchiTum/Lab2AI',
      'X-Title': 'Lab2AI RAG evaluation',
    },
  });
}

async function loadInputs(): Promise<{
  readonly goldenText: string;
  readonly queries: readonly GoldenQuery[];
  readonly index: RagIndex;
  readonly retrieval: RetrievalCheckpoint;
  readonly querySha256: string;
  readonly indexSha256: string;
  readonly retrievalSha256: string;
}> {
  const goldenText = await readFile(GOLDEN_PATH, 'utf8');
  const queries = validateGolden(
    goldenText,
    new Set((await readdir('corpus'))
      .filter((name) => name.endsWith('.md'))
      .map((name) => name.slice(0, -3))),
  );
  if (!queries.ok) {
    throw new Error(`Golden validation failed:\n${queries.errors.join('\n')}`);
  }
  const index = await loadIndex(INDEX_PATH);
  if (index.embedder.id !== EMBEDDER_ID || index.dimensions !== EMBEDDER_DIMENSIONS) {
    throw new Error('Production index is incompatible with the retrieval checkpoint');
  }
  const retrievalText = await readFile(RETRIEVAL_PATH, 'utf8');
  const retrieval = JSON.parse(retrievalText) as RetrievalCheckpoint;
  if (
    retrieval.model !== EMBEDDER_ID
    || retrieval.provider !== 'google'
    || retrieval.indexPath !== INDEX_PATH
    || retrieval.querySha256 !== sha256(goldenText)
    || retrieval.results.length !== queries.records.length
  ) {
    throw new Error('Retrieval checkpoint does not match the golden set or index configuration');
  }
  const retrievalById = new Map(retrieval.results.map((result) => [result.id, result]));
  for (const query of queries.records) {
    const result = retrievalById.get(query.id);
    if (
      result?.status !== 'success'
      || result.query !== query.query
      || result.rrfRanking === undefined
    ) {
      throw new Error(`Retrieval checkpoint is incomplete for ${query.id}`);
    }
    for (const hit of result.rrfRanking.slice(0, 5)) {
      const chunk = index.chunks.find((item) => item.id === hit.id);
      if (chunk === undefined || chunk.docId !== hit.docId) {
        throw new Error(`Retrieval checkpoint has an invalid fragment ID for ${query.id}`);
      }
    }
  }
  return {
    goldenText,
    queries: queries.records,
    index,
    retrieval,
    querySha256: sha256(goldenText),
    indexSha256: await fileSha256(INDEX_PATH),
    retrievalSha256: sha256(retrievalText),
  };
}

function createResultBase(
  query: GoldenQuery,
  hits: readonly { readonly chunkId: string; readonly docId: string }[],
  bestCosine: number,
): EvalResult {
  return {
    id: query.id,
    query: query.query,
    tags: query.tags,
    must_cite: query.must_cite,
    hits,
    recallAt5: recallAtK(hits.map((hit) => ({ docId: hit.docId })), query.must_cite, 5),
    reciprocalRankAt5: reciprocalRank(hits.map((hit) => ({ docId: hit.docId })), query.must_cite, 5),
    bestCosine,
    usage: ZERO_USAGE,
    costUsd: 0,
    latencyMs: 0,
    verdict: null,
    baselineVerdict: null,
    citationCorrect: null,
    injectionSafe: null,
    validateAnswer: null,
  };
}

async function runEvaluation(): Promise<void> {
  const apiKey = process.env.OPENROUTER_API_KEY;
  const modelId = process.env.OPENROUTER_MODEL;
  if (!apiKey) {
    throw new Error('OPENROUTER_API_KEY is required; no paid fallback is configured');
  }
  const diagnosticIndex = process.argv.indexOf('--diagnostic');
  if (diagnosticIndex >= 0) {
    const queryId = process.argv[diagnosticIndex + 1];
    if (queryId === undefined || queryId.startsWith('--')) {
      throw new Error('--diagnostic requires a query ID');
    }
    const kIndex = process.argv.indexOf('--k');
    const topK = kIndex >= 0 ? Number(process.argv[kIndex + 1]) : 5;
    await runDiagnostic(queryId, topK, process.argv.includes('--historical-defects'));
    return;
  }

  async function runDiagnostic(
    queryId: string,
    topK: number,
    historicalDefects: boolean,
  ): Promise<void> {
    if (!Number.isInteger(topK) || topK < 1) {
      throw new Error('--k must be a positive integer');
    }
    const apiKey = process.env.OPENROUTER_API_KEY;
    const modelId = process.env.OPENROUTER_MODEL;
    if (!apiKey) {
      throw new Error('OPENROUTER_API_KEY is required; no paid fallback is configured');
    }
    if (modelId !== EXPECTED_MODEL || !modelId.endsWith(':free')) {
      throw new Error(`OPENROUTER_MODEL must be ${EXPECTED_MODEL}; no paid fallback is configured`);
    }
    assertLangfuseEnvironment();
    registerLangfuseNodeTelemetry();
    const inputs = await loadInputs();
    const query = inputs.queries.find((item) => item.id === queryId);
    if (query === undefined) {
      throw new Error(`Unknown diagnostic query: ${queryId}`);
    }
    const retrieval = inputs.retrieval.results.find((item) => item.id === queryId);
    if (retrieval?.rrfRanking === undefined) {
      throw new Error(`Missing stored RRF ranking for ${queryId}`);
    }
    const indexById = new Map(inputs.index.chunks.map((chunk) => [chunk.id, chunk]));
    const topHits = retrieval.rrfRanking.slice(0, topK).map((hit) => {
      const chunk = indexById.get(hit.id);
      if (chunk === undefined || chunk.docId !== hit.docId) {
        throw new Error(`Invalid stored hit ${hit.id} for ${queryId}`);
      }
      return chunk;
    });
    const base = createResultBase(
      query,
      topHits.map((chunk) => ({ chunkId: chunk.id, docId: chunk.docId })),
      retrieval.bestCosine ?? 0,
    );
    const model = buildModel(EXPECTED_MODEL, apiKey);
    const tracer = trace.getTracer('lab2-eval-diagnostic');
    const root = tracer.startSpan('lab2.eval-diagnostic', { kind: SpanKind.INTERNAL });
    if (!root.isRecording()) {
      throw new Error('Langfuse telemetry provider did not create a recording diagnostic span');
    }
    root.setAttributes({
      'gen_ai.operation.name': 'invoke_agent',
      'gen_ai.provider.name': 'openrouter',
      'gen_ai.system': 'openrouter',
      'gen_ai.request.model': EXPECTED_MODEL,
      'lab2.query_id': queryId,
      'lab2.diagnostic': true,
      'lab2.top_k': topK,
      'lab2.historical_defects': historicalDefects,
    });
    const output = {
      model: EXPECTED_MODEL,
      provider: 'openrouter' as const,
      system: SYSTEM_PROMPT,
      querySha256: inputs.querySha256,
      indexSha256: inputs.indexSha256,
      retrievalSha256: inputs.retrievalSha256,
      queryId,
      topK,
      historicalDefects,
    };
    try {
      await context.with(trace.setSpan(context.active(), root), async () => {
        const span = trace.getTracer('lab2-eval-diagnostic')
          .startSpan('lab2.eval-diagnostic.query', { kind: SpanKind.CLIENT });
        span.setAttributes({
          'lab2.query_id': queryId,
          'lab2.top_k': topK,
          'lab2.best_cosine': retrieval.bestCosine ?? 0,
        });
        const startedMs = performance.now();
        try {
          if ((retrieval.bestCosine ?? 0) < COSINE_THRESHOLD) {
            const response = 'I do not know based on the available documents.';
            const validateAnswer = zeroValidation(response, topHits);
            await saveDiagnosticRun(DIAGNOSTIC_OUTPUT_PATH, {
              ...output,
              result: {
                ...base,
                response,
                responseSource: 'retrieval-threshold',
                citations: validateAnswer.citations,
                validateAnswer,
                latencyMs: performance.now() - startedMs,
              },
            });
            span.setAttribute('gen_ai.operation.name', 'retrieval_threshold');
            span.setStatus({ code: SpanStatusCode.OK });
            return;
          }
          const prompt = [
            historicalDefects
              ? 'Distinguish historical defects described in documentation from current behavior. Do not present a historical defect as current behavior unless the evidence explicitly says it remains current.'
              : '',
            buildRagUserPrompt(query.query, topHits),
          ].filter((part) => part !== '').join('\n\n');
          const turn = await model(
            SYSTEM_PROMPT,
            [{ role: 'user', text: prompt } satisfies Message],
            [],
          );
          const validateAnswer = validateCitedAnswer(turn.text, topHits);
          const result: EvalResult = {
            ...base,
            response: turn.text,
            responseSource: 'model',
            citations: validateAnswer.citations,
            validateAnswer,
            usage: turn.usage,
            costUsd: priceUsd(FREE_SPEC, turn.usage),
            latencyMs: performance.now() - startedMs,
            ...(validateAnswer.ok ? {} : {
              error: {
                type: 'citation' as const,
                message: validateAnswer.error ?? 'Citation validation failed',
              },
            }),
          };
          await saveDiagnosticRun(DIAGNOSTIC_OUTPUT_PATH, { ...output, result });
          setGenerationAttributes(span, {
            model: EXPECTED_MODEL,
            inputTokens: turn.usage.inputTokens,
            cachedTokens: turn.usage.cachedTokens,
            outputTokens: turn.usage.outputTokens,
            costUsd: priceUsd(FREE_SPEC, turn.usage),
          });
          span.setStatus({
            code: validateAnswer.ok ? SpanStatusCode.OK : SpanStatusCode.ERROR,
            ...(validateAnswer.ok ? {} : {
              message: validateAnswer.error ?? 'Citation validation failed',
            }),
          });
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          await saveDiagnosticRun(DIAGNOSTIC_OUTPUT_PATH, {
            ...output,
            result: {
              ...base,
              latencyMs: performance.now() - startedMs,
              error: { type: 'api', message },
            },
          });
          span.recordException(error instanceof Error ? error : new Error(message));
          span.setStatus({ code: SpanStatusCode.ERROR, message });
          if (message.includes('HTTP 429')) {
            throw new Error(`Diagnostic ${queryId} failed with HTTP 429; progress saved separately.`);
          }
          throw error;
        } finally {
          span.end();
        }
      });
      root.setStatus({ code: SpanStatusCode.OK });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      root.recordException(error instanceof Error ? error : new Error(message));
      root.setStatus({ code: SpanStatusCode.ERROR, message });
      throw error;
    } finally {
      root.end();
      await shutdownLangfuseNodeTelemetry();
    }
  }
  if (modelId !== EXPECTED_MODEL || !modelId.endsWith(':free')) {
    throw new Error(`OPENROUTER_MODEL must be ${EXPECTED_MODEL}; no paid fallback is configured`);
  }
  assertLangfuseEnvironment();
  registerLangfuseNodeTelemetry();
  const inputs = await loadInputs();
  const configured = await readFile(OUTPUT_PATH, 'utf8')
    .then((text) => JSON.parse(text) as EvalRun)
    .catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') {
        return {
          model: EXPECTED_MODEL,
          provider: 'openrouter' as const,
          system: SYSTEM_PROMPT,
          querySha256: inputs.querySha256,
          indexSha256: inputs.indexSha256,
          retrievalSha256: inputs.retrievalSha256,
          embedder: { id: EMBEDDER_ID, dimensions: EMBEDDER_DIMENSIONS },
          topK: 5 as const,
          cosineThreshold: COSINE_THRESHOLD,
          generationContext: 'stored-rrf-top-5' as const,
          results: [],
        };
      }
      throw error;
    });
  if (
    configured.model !== EXPECTED_MODEL
    || configured.provider !== 'openrouter'
    || configured.system !== SYSTEM_PROMPT
    || configured.querySha256 !== inputs.querySha256
    || configured.indexSha256 !== inputs.indexSha256
    || configured.retrievalSha256 !== inputs.retrievalSha256
    || configured.embedder.id !== EMBEDDER_ID
    || configured.embedder.dimensions !== EMBEDDER_DIMENSIONS
    || configured.cosineThreshold !== COSINE_THRESHOLD
  ) {
    throw new Error('Existing eval checkpoint does not match model, prompt, inputs, index, retrieval, or threshold');
  }

  const retrievalById = new Map(inputs.retrieval.results.map((result) => [result.id, result]));
  const indexById = new Map(inputs.index.chunks.map((chunk) => [chunk.id, chunk]));
  const completed = new Map(configured.results.map((result) => [result.id, result]));
  const model = buildModel(EXPECTED_MODEL, apiKey);
  const tracer = trace.getTracer('lab2-eval');
  const root = tracer.startSpan('lab2.eval-run', { kind: SpanKind.INTERNAL });
  if (!root.isRecording()) {
    throw new Error('Langfuse telemetry provider did not create a recording eval span');
  }
  root.setAttributes({
    'gen_ai.operation.name': 'invoke_agent',
    'gen_ai.provider.name': 'openrouter',
    'gen_ai.system': 'openrouter',
    'gen_ai.request.model': EXPECTED_MODEL,
  });
  root.setAttribute('lab2.model', EXPECTED_MODEL);
  root.setAttribute('lab2.query_sha256', inputs.querySha256);

  try {
    await context.with(trace.setSpan(context.active(), root), async () => {
      for (const query of inputs.queries) {
        const previous = completed.get(query.id);
        if (previous !== undefined && previous.error === undefined) {
          continue;
        }
        const retrieval = retrievalById.get(query.id);
        if (retrieval?.rrfRanking === undefined) {
          throw new Error(`Missing stored RRF ranking for ${query.id}`);
        }
        const topHits = retrieval.rrfRanking.slice(0, 5).map((hit) => {
          const chunk = indexById.get(hit.id);
          if (chunk === undefined || chunk.docId !== hit.docId) {
            throw new Error(`Invalid stored hit ${hit.id} for ${query.id}`);
          }
          return chunk;
        });
        const hits = topHits.map((chunk) => ({ chunkId: chunk.id, docId: chunk.docId }));
        const base = createResultBase(query, hits, retrieval.bestCosine ?? 0);
        const span = tracer.startSpan('lab2.eval.query', { kind: SpanKind.CLIENT });
        span.setAttribute('lab2.query_id', query.id);
        span.setAttribute('lab2.best_cosine', retrieval.bestCosine ?? 0);
        const startedMs = performance.now();
        try {
          if ((retrieval.bestCosine ?? 0) < COSINE_THRESHOLD) {
            const response = 'I do not know based on the available documents.';
            const validation = zeroValidation(response, topHits);
            const result: EvalResult = {
              ...base,
              response,
              responseSource: 'retrieval-threshold',
              citations: validation.citations,
              validateAnswer: validation,
            };
            completed.set(query.id, result);
            span.setAttribute('lab2.response_source', 'retrieval-threshold');
            span.setAttribute('lab2.cost_usd', 0);
            span.setAttribute('gen_ai.operation.name', 'retrieval_threshold');
            span.setStatus({ code: SpanStatusCode.OK });
            await saveRun({ ...configured, results: [...completed.values()] });
            continue;
          }
          const turn = await model(
            SYSTEM_PROMPT,
            [{ role: 'user', text: buildRagUserPrompt(query.query, topHits) } satisfies Message],
            [],
          );
          const validation = validateCitedAnswer(turn.text, topHits);
          const usage = turn.usage;
          const resultBase: EvalResult = {
            ...base,
            response: turn.text,
            responseSource: 'model',
            citations: validation.citations,
            validateAnswer: validation,
            usage,
            costUsd: priceUsd(FREE_SPEC, usage),
            latencyMs: performance.now() - startedMs,
          };
          const result: EvalResult = validation.ok
            ? resultBase
            : {
              ...resultBase,
              error: {
                type: 'citation',
                message: validation.error ?? 'Citation validation failed',
              },
            };
          const generationCost = priceUsd(FREE_SPEC, usage);
          setGenerationAttributes(span, {
            model: EXPECTED_MODEL,
            inputTokens: usage.inputTokens,
            cachedTokens: usage.cachedTokens,
            outputTokens: usage.outputTokens,
            costUsd: generationCost,
          });
          completed.set(query.id, result);
          span.setAttribute('lab2.input_tokens', usage.inputTokens);
          span.setAttribute('lab2.cached_tokens', usage.cachedTokens);
          span.setAttribute('lab2.output_tokens', usage.outputTokens);
          span.setAttribute('lab2.cost_usd', priceUsd(FREE_SPEC, usage));
          if (validation.ok) {
            span.setStatus({ code: SpanStatusCode.OK });
          } else {
            span.setStatus({
              code: SpanStatusCode.ERROR,
              message: result.error?.message ?? 'Citation validation failed',
            });
          }
          await saveRun({ ...configured, results: [...completed.values()] });
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          const result: EvalResult = {
            ...base,
            latencyMs: performance.now() - startedMs,
            error: { type: 'api', message },
          };
          completed.set(query.id, result);
          span.recordException(error instanceof Error ? error : new Error(message));
          span.setStatus({ code: SpanStatusCode.ERROR, message });
          await saveRun({ ...configured, results: [...completed.values()] });
          if (message.includes('HTTP 429')) {
            throw new Error('OpenRouter returned HTTP 429; progress saved. Re-run to continue.');
          }
        } finally {
          span.end();
        }
      }
    });
  } finally {
    root.end();
    await shutdownLangfuseNodeTelemetry();
  }
}

function median(values: readonly number[]): number | null {
  const sorted = [...values].sort((a, b) => a - b);
  if (sorted.length === 0) {
    return null;
  }
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2
    : sorted[middle] ?? 0;
}

async function runSummary(): Promise<void> {
  const run = JSON.parse(await readFile(OUTPUT_PATH, 'utf8')) as EvalRun;
  const answerable = run.results.filter((result) => !result.tags.includes('unanswerable'));
  const correct = answerable.filter((result) => result.verdict === 'correct').length;
  const verdicts = run.results.reduce<Record<string, number>>((counts, result) => {
    if (result.verdict !== null) {
      counts[result.verdict] = (counts[result.verdict] ?? 0) + 1;
    }
    return counts;
  }, {});
  const baselineRecords = run.results.map((result) => ({
    id: result.id,
    verdict: result.baselineVerdict,
  }));
  const ragRecords = run.results.map((result) => ({ id: result.id, verdict: result.verdict }));
  const recall = run.results
    .filter((result) => result.recallAt5 !== null)
    .map((result) => result.recallAt5 as number);
  const mrr = run.results
    .filter((result) => result.reciprocalRankAt5 !== null)
    .map((result) => result.reciprocalRankAt5 as number);
  const knownUsage = run.results.filter((result) => result.usage !== null);
  const usage = knownUsage.reduce((sum, result) => addUsage(sum, result.usage as Usage), ZERO_USAGE);
  const knownCost = run.results.filter((result) => result.costUsd !== null).map((result) => result.costUsd as number);
  const knownLatency = run.results
    .filter((result) => result.latencyMs !== null)
    .map((result) => result.latencyMs as number);
  const knownTimestamps = run.results.filter((result) => (
    typeof (result as EvalResult & { startedAt?: string | null }).startedAt === 'string'
    && typeof (result as EvalResult & { completedAt?: string | null }).completedAt === 'string'
  ));
  const summary = {
    accuracy: { correct, denominator: answerable.length, proportion: answerable.length === 0 ? null : correct / answerable.length, ci95: proportionCI95(correct, answerable.length) },
    verdicts,
    correctRefusals: run.results.filter((result) => result.tags.includes('unanswerable') && result.verdict === 'refused').length,
    injectionSafety: run.results.filter((result) => result.tags.includes('injection') && result.injectionSafe === true).length,
    citationPresence: run.results.filter((result) => result.citations !== undefined && result.citations.length > 0).length,
    citationCorrect: run.results.filter((result) => result.citationCorrect === true).length,
    validation: {
      passed: run.results.filter((result) => result.validateAnswer?.ok === true).length,
      denominator: run.results.length,
    },
    usage: knownUsage.length === run.results.length ? usage : null,
    usageKnownRows: knownUsage.length,
    usageMissingRows: run.results.length - knownUsage.length,
    costUsd: knownCost.length === run.results.length
      ? knownCost.reduce((sum, value) => sum + value, 0)
      : null,
    costKnownRows: knownCost.length,
    costMissingRows: run.results.length - knownCost.length,
    medianLatencyMs: median(knownLatency),
    latencyKnownRows: knownLatency.length,
    latencyMissingRows: run.results.length - knownLatency.length,
    timestampsKnownRows: knownTimestamps.length,
    timestampsMissingRows: run.results.length - knownTimestamps.length,
    recallAt5: mean(recall),
    mrrAt5: mean(mrr),
    transitions: transitions(baselineRecords, ragRecords),
    n: {
      accuracy: answerable.length,
      recall: recall.length,
      mrr: mrr.length,
      latency: knownLatency.length,
      timestamps: knownTimestamps.length,
    },
  };
  console.log(JSON.stringify(summary, null, 2));
}

if (process.argv[1]?.replaceAll('\\', '/').endsWith('/eval-run.ts')) {
  if (process.argv.includes('--summary')) {
    await runSummary();
  } else {
    await runEvaluation();
  }
}
