import { NodeSDK } from '@opentelemetry/sdk-node';
import { LangfuseSpanProcessor } from '@langfuse/otel';
import type { Span } from '@opentelemetry/api';

const globalWithLangfuse = globalThis as typeof globalThis & {
  __lab01LangfuseSpanProcessor?: LangfuseSpanProcessor;
};

export const langfuseSpanProcessor = globalWithLangfuse.__lab01LangfuseSpanProcessor
  ?? (globalWithLangfuse.__lab01LangfuseSpanProcessor = new LangfuseSpanProcessor({
    exportMode: 'immediate',
  }));

let sdk: NodeSDK | undefined;

export function assertLangfuseEnvironment(): void {
  const missing = ['LANGFUSE_PUBLIC_KEY', 'LANGFUSE_SECRET_KEY']
    .filter((name) => !process.env[name]);
  if (missing.length > 0) {
    throw new Error(`Missing Langfuse environment variables: ${missing.join(', ')}`);
  }
}

export function registerLangfuseNodeTelemetry(): void {
  if (sdk !== undefined) {
    return;
  }
  sdk = new NodeSDK({
    spanProcessors: [langfuseSpanProcessor],
  });
  sdk.start();
}

export async function shutdownLangfuseNodeTelemetry(): Promise<void> {
  await langfuseSpanProcessor.forceFlush();
  if (sdk !== undefined) {
    await sdk.shutdown();
    sdk = undefined;
  }
}

export function setGenerationAttributes(
  span: Span,
  measurement: {
    readonly model: string;
    readonly inputTokens: number;
    readonly cachedTokens: number;
    readonly outputTokens: number;
    readonly costUsd: number;
  },
): void {
  span.setAttributes({
    'gen_ai.operation.name': 'chat',
    'gen_ai.provider.name': 'openrouter',
    'gen_ai.system': 'openrouter',
    'gen_ai.request.model': measurement.model,
    'gen_ai.response.model': measurement.model,
    'gen_ai.usage.input_tokens': measurement.inputTokens,
    'gen_ai.usage.cache_read.input_tokens': measurement.cachedTokens,
    'gen_ai.usage.output_tokens': measurement.outputTokens,
    'lab2.cost_usd': measurement.costUsd,
    'langfuse.observation.type': 'GENERATION',
    'langfuse.observation.model.name': measurement.model,
    'langfuse.observation.usage.input': measurement.inputTokens,
    'langfuse.observation.usage.input_cached': measurement.cachedTokens,
    'langfuse.observation.usage.output': measurement.outputTokens,
    'langfuse.observation.cost': measurement.costUsd,
  });
}
