import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { chunkDocument, DEFAULT_CHUNKING_RULE, type DocumentChunk } from '../src/rag/chunk';
import { googleEmbedder, ollamaEmbedder, type Embedder } from '../src/rag/embed';
import { saveIndexAtomic, sha256, type IndexedChunk, type IndexedDocument, type RagIndex } from '../src/rag/store';

const CORPUS_PATH = 'corpus';
const OUTPUT_PATH = 'data/index.json';

interface SourceDocument {
  readonly docId: string;
  readonly relativePath: string;
  readonly text: string;
}

async function readCorpus(): Promise<SourceDocument[]> {
  const entries = (await readdir(CORPUS_PATH, { withFileTypes: true }))
    .filter((entry) => entry.isFile() && entry.name.endsWith('.md'))
    .sort((left, right) => left.name.localeCompare(right.name));
  return Promise.all(entries.map(async (entry) => {
    const relativePath = path.join(CORPUS_PATH, entry.name);
    return {
      docId: path.basename(entry.name, '.md'),
      relativePath: relativePath.replaceAll('\\', '/'),
      text: await readFile(relativePath, 'utf8'),
    };
  }));
}

function chooseEmbedder(): Embedder {
  const provider = (process.env.RAG_EMBED_PROVIDER ?? 'google').trim().toLowerCase();
  if (provider === 'google') {
    return googleEmbedder();
  }
  if (provider === 'ollama') {
    return ollamaEmbedder(
      process.env.OLLAMA_EMBED_MODEL ?? 'nomic-embed-text',
      process.env.OLLAMA_BASE_URL ?? 'http://localhost:11434',
    );
  }
  throw new Error(`Unknown RAG_EMBED_PROVIDER: ${provider}`);
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2
    : sorted[middle] ?? 0;
}

async function main(): Promise<void> {
  const started = performance.now();
  const embedder = chooseEmbedder();
  const documents = await readCorpus();
  const allChunks: DocumentChunk[] = [];
  const indexedDocuments: IndexedDocument[] = [];
  for (const document of documents) {
    indexedDocuments.push({
      docId: document.docId,
      path: document.relativePath,
      sha256: sha256(document.text.replace(/^\uFEFF/, '').replaceAll('\r\n', '\n').replaceAll('\r', '\n')),
      chars: document.text.length,
    });
    allChunks.push(...chunkDocument(document.docId, document.text));
  }
  const vectors = await embedder.embedDocuments(allChunks.map((chunk) => chunk.text));
  const chunks: IndexedChunk[] = allChunks.map((chunk, index) => {
    const vector = vectors[index];
    if (vector === undefined) {
      throw new Error(`Missing embedding for ${chunk.id}`);
    }
    return {
      id: chunk.id,
      docId: chunk.docId,
      heading: chunk.heading,
      start: chunk.start,
      end: chunk.end,
      text: chunk.text,
      vector,
    };
  });
  const index: RagIndex = {
    version: 1,
    embedder: { id: embedder.id, dimensions: embedder.dimensions },
    dimensions: embedder.dimensions,
    chunking: DEFAULT_CHUNKING_RULE,
    normalization: {
      bom: 'removed',
      lineEndings: 'crlf-and-cr-normalized-to-lf',
      trailingLineWhitespace: 'removed',
    },
    documents: indexedDocuments,
    chunks,
  };
  await saveIndexAtomic(OUTPUT_PATH, index);
  const lengths = chunks.map((chunk) => chunk.text.length);
  const outputSize = (await stat(OUTPUT_PATH)).size;
  console.log(JSON.stringify({
    documents: documents.length,
    sourceChars: documents.reduce((sum, document) => sum + document.text.length, 0),
    fragments: chunks.length,
    minLength: Math.min(...lengths),
    medianLength: median(lengths),
    maxLength: Math.max(...lengths),
    model: embedder.id,
    dimensions: embedder.dimensions,
    indexBytes: outputSize,
    buildMs: Math.round(performance.now() - started),
  }, null, 2));
}

if (process.argv[1]?.replaceAll('\\', '/').endsWith('/build-index.ts')) {
  try {
    await main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
