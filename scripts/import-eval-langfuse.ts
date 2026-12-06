import { readFile } from 'node:fs/promises';
import { context, SpanKind, SpanStatusCode, trace } from '@opentelemetry/api';
import {
  assertLangfuseEnvironment,
  registerLangfuseNodeTelemetry,
  setGenerationAttributes,
  shutdownLangfuseNodeTelemetry,
} from '../src/otel/langfuse';
import type { Usage } from '../src/cost';

const INPUT_PATH = 'docs/lab2/eval-run.json';
const EXPECTED_MODEL = 'nvidia/nemotron-3-ultra-550b-a55b:free';
const SYSTEM_PROMPT = 'Answer the user query concisely. If the answer is not known, say so plainly.';

interface EvalResult {
  readonly id: string;
  readonly usage: Usage;
  readonly costUsd: number;
  readonly latencyMs: number;
  readonly responseSource?: string;
  readonly verdict: string | null;
  readonly error?: { readonly type: string; readonly message: string };
}

interface EvalRun {
  readonly model: string;
  readonly provider: string;
  readonly system: string;
  readonly querySha256: string;
  readonly results: readonly EvalResult[];
}

async function main(): Promise<void> {
  const run = JSON.parse(await readFile(INPUT_PATH, 'utf8')) as EvalRun;
  if (
    run.model !== EXPECTED_MODEL
    || run.provider !== 'openrouter'
    || run.system !== SYSTEM_PROMPT
  ) {
    throw new Error('eval-run.json does not match the recorded RAG configuration');
  }

  assertLangfuseEnvironment();
  registerLangfuseNodeTelemetry();
  const tracer = trace.getTracer('lab2-eval-retrospective');
  const root = tracer.startSpan('lab2.eval-run.retrospective-import', {
    kind: SpanKind.INTERNAL,
  });
  if (!root.isRecording()) {
    throw new Error('Langfuse telemetry provider did not create a recording import span');
  }
  root.setAttributes({
    'gen_ai.operation.name': 'invoke_agent',
    'gen_ai.provider.name': 'openrouter',
    'gen_ai.system': 'openrouter',
    'gen_ai.request.model': run.model,
    'lab2.retrospective_import': true,
    'lab2.source_file': INPUT_PATH,
    'lab2.query_sha256': run.querySha256,
    'lab2.timestamp_source': 'not-recorded-in-eval-run',
  });

  try {
    await context.with(trace.setSpan(context.active(), root), async () => {
      for (const result of run.results) {
        const span = tracer.startSpan('lab2.eval.query.retrospective', {
          kind: SpanKind.CLIENT,
        });
        span.setAttributes({
          'lab2.retrospective_import': true,
          'lab2.query_id': result.id,
          'lab2.latency_ms': result.latencyMs,
          'lab2.input_tokens': result.usage.inputTokens,
          'lab2.cached_tokens': result.usage.cachedTokens,
          'lab2.output_tokens': result.usage.outputTokens,
          'lab2.cost_usd': result.costUsd,
        });
        if (result.responseSource === 'retrieval-threshold') {
          span.setAttribute('gen_ai.operation.name', 'retrieval_threshold');
        } else {
          setGenerationAttributes(span, {
            model: run.model,
            inputTokens: result.usage.inputTokens,
            cachedTokens: result.usage.cachedTokens,
            outputTokens: result.usage.outputTokens,
            costUsd: result.costUsd,
          });
        }
        if (result.verdict !== null) {
          span.setAttribute('lab2.verdict', result.verdict);
        }
        if (result.error !== undefined) {
          span.setAttributes({
            'lab2.error.type': result.error.type,
            'lab2.error.message': result.error.message,
          });
          span.setStatus({
            code: SpanStatusCode.ERROR,
            message: result.error.message,
          });
        } else {
          span.setStatus({ code: SpanStatusCode.OK });
        }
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

await main();
