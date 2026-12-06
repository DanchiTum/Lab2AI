import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { ChunkingRule, DocumentChunk } from './chunk';
import type { Embedder } from './embed';

export const INDEX_VERSION = 1;

export interface IndexedDocument {
  readonly docId: string;
  readonly path: string;
  readonly sha256: string;
  readonly chars: number;
}

export interface IndexedChunk extends DocumentChunk {
  readonly vector: readonly number[];
}

export interface RagIndex {
  readonly version: number;
  readonly embedder: {
    readonly id: string;
    readonly dimensions: number;
  };
  readonly dimensions: number;
  readonly chunking: ChunkingRule;
  readonly normalization: {
    readonly bom: 'removed';
    readonly lineEndings: 'crlf-and-cr-normalized-to-lf';
    readonly trailingLineWhitespace: 'removed';
  };
  readonly documents: readonly IndexedDocument[];
  readonly chunks: readonly IndexedChunk[];
}

export function sha256(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function validateIndex(index: RagIndex, expected?: Embedder): RagIndex {
  if (index.version !== INDEX_VERSION) {
    throw new Error(`Unsupported index version: ${index.version}`);
  }
  if (index.dimensions !== index.embedder.dimensions) {
    throw new Error('Index dimensions do not match embedder dimensions');
  }
  if (expected !== undefined && (
    index.embedder.id !== expected.id
    || index.dimensions !== expected.dimensions
  )) {
    throw new Error(`Incompatible index embedder: ${index.embedder.id}/${index.dimensions}`);
  }
  for (const chunk of index.chunks) {
    if (
      chunk.vector.length !== index.dimensions
      || chunk.vector.some((value) => !Number.isFinite(value))
    ) {
      throw new Error(`Invalid vector in index chunk ${chunk.id}`);
    }
  }
  return index;
}

export async function loadIndex(
  filePath: string,
  expected?: Embedder,
): Promise<RagIndex> {
  const parsed = JSON.parse(await readFile(filePath, 'utf8')) as RagIndex;
  return validateIndex(parsed, expected);
}

export async function saveIndexAtomic(filePath: string, index: RagIndex): Promise<void> {
  validateIndex(index);
  await mkdir(path.dirname(filePath), { recursive: true });
  const temporary = `${filePath}.${process.pid}.tmp`;
  await writeFile(temporary, `${JSON.stringify(index, null, 2)}\n`, 'utf8');
  await rename(temporary, filePath);
}
