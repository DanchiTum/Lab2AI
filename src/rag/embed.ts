import { embed, embedMany } from 'ai';
import { google } from '@ai-sdk/google';
import { createOllama } from 'ollama-ai-provider-v2';
import { createHash } from 'node:crypto';

export interface Embedder {
  readonly id: string;
  readonly dimensions: number;
  embedDocuments(values: readonly string[]): Promise<number[][]>;
  embedQuery(value: string): Promise<number[]>;
}

function validateVector(vector: readonly number[], dimensions: number, label: string): number[] {
  if (vector.length !== dimensions || vector.some((value) => !Number.isFinite(value))) {
    throw new Error(`${label} has invalid dimensions or non-finite values`);
  }
  return [...vector];
}

function validateVectors(
  vectors: readonly (readonly number[])[],
  expectedCount: number,
  dimensions: number,
  label: string,
): number[][] {
  if (vectors.length !== expectedCount) {
    throw new Error(`${label} returned ${vectors.length} vectors for ${expectedCount} values`);
  }
  return vectors.map((vector, index) => validateVector(vector, dimensions, `${label}[${index}]`));
}

const GOOGLE_DOCUMENT_PREFIX = 'title: none | text: ';
const GOOGLE_QUERY_PREFIX = 'task: search result | query: ';

export function googleEmbedder(): Embedder {
  const dimensions = 768;
  const model = google.embedding('gemini-embedding-2');
  return {
    id: 'google:gemini-embedding-2',
    dimensions,
    async embedDocuments(values) {
      const prepared = values.map((value) => `${GOOGLE_DOCUMENT_PREFIX}${value}`);
      if (prepared.length === 0) {
        return [];
      }
      const result = await embedMany({
        model,
        values: prepared,
        providerOptions: {
          google: { outputDimensionality: dimensions },
        },
      });
      return validateVectors(result.embeddings, values.length, dimensions, 'Google document embeddings');
    },
    async embedQuery(value) {
      const result = await embed({
        model,
        value: `${GOOGLE_QUERY_PREFIX}${value}`,
        providerOptions: {
          google: { outputDimensionality: dimensions },
        },
      });
      return validateVector(result.embedding, dimensions, 'Google query embedding');
    },
  };
}

export function ollamaEmbedder(
  modelId: string,
  baseUrl = 'http://localhost:11434',
  dimensions = 768,
): Embedder {
  const provider = createOllama({ baseURL: `${baseUrl.replace(/\/$/, '')}/api` });
  const model = provider.embedding(modelId, { truncate: false });
  return {
    id: `ollama:${modelId}`,
    dimensions,
    async embedDocuments(values) {
      const results = await Promise.all(values.map((value) => embed({ model, value })));
      return validateVectors(results.map((result) => result.embedding), values.length, dimensions, 'Ollama document embeddings');
    },
    async embedQuery(value) {
      const result = await embed({ model, value });
      return validateVector(result.embedding, dimensions, 'Ollama query embedding');
    },
  };
}

function fakeVector(value: string, dimensions: number): number[] {
  const output: number[] = [];
  let counter = 0;
  while (output.length < dimensions) {
    const digest = createHash('sha256').update(`${value}\0${counter}`).digest();
    for (const byte of digest) {
      output.push((byte / 127.5) - 1);
      if (output.length === dimensions) {
        break;
      }
    }
    counter += 1;
  }
  return output;
}

export function fakeEmbedder(dimensions = 8): Embedder {
  const id = `fake:${dimensions}`;
  return {
    id,
    dimensions,
    async embedDocuments(values) {
      return values.map((value) => fakeVector(value, dimensions));
    },
    async embedQuery(value) {
      return fakeVector(value, dimensions);
    },
  };
}
