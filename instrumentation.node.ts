import { registerTelemetry } from 'ai';
import { LangfuseVercelAiSdkIntegration } from '@langfuse/vercel-ai-sdk';

import { registerLangfuseNodeTelemetry } from './src/otel/langfuse';

registerLangfuseNodeTelemetry();
registerTelemetry(new LangfuseVercelAiSdkIntegration());
