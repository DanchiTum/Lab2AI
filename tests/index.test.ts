import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { chunkDocument, DEFAULT_CHUNKING_RULE, normalize } from '../src/rag/chunk';
import { fakeEmbedder, googleEmbedder } from '../src/rag/embed';
import { loadIndex, saveIndexAtomic, sha256, type RagIndex } from '../src/rag/store';

describe('RAG index store', () => {
  it('stores document hashes, vectors, dimensions, and chunking metadata', async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'lab2-index-'));
    try {
      const embedder = fakeEmbedder(4);
      const raw = '# Title\n\nA short technical document.';
      const chunks = chunkDocument('doc-01', raw);
      const vectors = await embedder.embedDocuments(chunks.map((chunk) => chunk.text));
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
        documents: [{
          docId: 'doc-01',
          path: 'corpus/doc-01.md',
          sha256: sha256(raw),
          chars: raw.length,
        }],
        chunks: chunks.map((chunk, index) => ({
          ...chunk,
          vector: vectors[index] ?? [],
        })),
      };
      const filePath = path.join(directory, 'index.json');
      await saveIndexAtomic(filePath, index);
      const loaded = await loadIndex(filePath, embedder);
      expect(loaded.embedder).toEqual({ id: 'fake:4', dimensions: 4 });
      expect(loaded.documents[0]?.sha256).toBe(sha256(raw));
      expect(loaded.chunks[0]?.vector).toHaveLength(4);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it('rejects an index built for another model or dimension', async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'lab2-index-'));
    try {
      const source = fakeEmbedder(4);
      const other = fakeEmbedder(8);
      const filePath = path.join(directory, 'index.json');
      const index: RagIndex = {
        version: 1,
        embedder: { id: source.id, dimensions: source.dimensions },
        dimensions: source.dimensions,
        chunking: DEFAULT_CHUNKING_RULE,
        normalization: {
          bom: 'removed',
          lineEndings: 'crlf-and-cr-normalized-to-lf',
          trailingLineWhitespace: 'removed',
        },
        documents: [],
        chunks: [],
      };
      await saveIndexAtomic(filePath, index);
      await expect(loadIndex(filePath, other)).rejects.toThrow('Incompatible index embedder');
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it('validates the committed production index against every corpus document and chunk', async () => {
    const indexPath = path.resolve('data/index.json');
    const index = await loadIndex(indexPath, googleEmbedder());
    const entries = (await readdir(path.resolve('corpus'), { withFileTypes: true }))
      .filter((entry) => entry.isFile() && entry.name.endsWith('.md'))
      .sort((left, right) => left.name.localeCompare(right.name));

    expect(entries).toHaveLength(10);
    expect(index.documents).toHaveLength(entries.length);
    expect(index.chunks).toHaveLength(30);
    expect(index.dimensions).toBe(768);
    expect(index.embedder).toEqual({
      id: 'google:gemini-embedding-2',
      dimensions: 768,
    });

    const expectedChunks = [];
    for (const entry of entries) {
      const source = await readFile(path.join('corpus', entry.name), 'utf8');
      const docId = path.basename(entry.name, '.md');
      const document = index.documents.find((item) => item.docId === docId);
      expect(document).toBeDefined();
      expect(document?.path).toBe(path.join('corpus', entry.name).replaceAll('\\', '/'));
      expect(document?.chars).toBe(source.length);
      expect(document?.sha256).toBe(sha256(source.replace(/^\uFEFF/, '').replaceAll('\r\n', '\n').replaceAll('\r', '\n')));

      const normalized = normalize(source);
      const chunks = chunkDocument(docId, source);
      expectedChunks.push(...chunks);
      for (const chunk of chunks) {
        expect(chunk.text).toBe(normalized.slice(chunk.start, chunk.end));
      }
    }

    expect(index.chunks.map(({ id, docId, heading, start, end, text }) => ({
      id,
      docId,
      heading,
      start,
      end,
      text,
    }))).toEqual(expectedChunks);
    expect(index.chunks.every((chunk) => (
      chunk.vector.length === 768
      && chunk.vector.every((value) => Number.isFinite(value))
    ))).toBe(true);

    const firstRunPath = path.join(os.tmpdir(), 'lab2-index-first.json');
    const firstRun = JSON.parse(await readFile(firstRunPath, 'utf8')) as RagIndex;
    expect(firstRun.chunks.map(({ id, docId, heading, start, end, text }) => ({
      id,
      docId,
      heading,
      start,
      end,
      text,
    }))).toEqual(index.chunks.map(({ id, docId, heading, start, end, text }) => ({
      id,
      docId,
      heading,
      start,
      end,
      text,
    })));
    expect(firstRun.documents.map(({ docId, sha256: hash }) => [docId, hash]))
      .toEqual(index.documents.map(({ docId, sha256: hash }) => [docId, hash]));
    expect(firstRun.chunks.every((chunk) => (
      chunk.vector.length === firstRun.dimensions
      && chunk.vector.every((value) => Number.isFinite(value))
    ))).toBe(true);
  });
});
