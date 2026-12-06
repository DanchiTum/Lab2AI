import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { bm25Search, tokenize } from '../src/rag/bm25';
import { validateCitedAnswer } from '../src/rag/cite';
import { chunkDocument } from '../src/rag/chunk';
import { fakeEmbedder } from '../src/rag/embed';
import { reciprocalRankFusion } from '../src/rag/rrf';
import { searchHybrid } from '../src/rag/search';
import { saveIndexAtomic, type RagIndex } from '../src/rag/store';

describe('hybrid retrieval', () => {
  it('computes deterministic RRF ranks and scores', () => {
    const result = reciprocalRankFusion([
      [{ id: 'A' }, { id: 'B' }, { id: 'C' }],
      [{ id: 'C' }, { id: 'A' }, { id: 'D' }],
    ]);
    expect(result.map((item) => item.id)).toEqual(['A', 'C', 'B', 'D']);
    expect(result[0]?.score).toBeCloseTo((1 / 61) + (1 / 62), 12);
  });

  it('tokenizes Cyrillic and excludes one-character tokens', () => {
    expect(tokenize('Аналіз системи QA, і x2')).toEqual(['аналіз', 'системи', 'qa', 'x2']);
    expect(bm25Search([
      { id: 'a', text: 'Система має швидкий пошук' },
      { id: 'b', text: 'Інша документація' },
    ], 'швидкий пошук')[0]?.id).toBe('a');
    expect(bm25Search([
      { id: 'a', text: 'Система має швидкий пошук' },
    ], 'несумісний термін')).toEqual([]);
  });

  it('rejects fabricated and missing citations but allows a refusal', () => {
    const chunk = {
      id: 'doc-01#0000',
      docId: 'doc-01',
      heading: 'Architecture',
      start: 0,
      end: 10,
      text: 'Architecture',
      vector: [1, 0],
    };
    expect(validateCitedAnswer('The system uses this design [doc-99#0000].', [chunk]).ok).toBe(false);
    expect(validateCitedAnswer('The system uses this design.', [chunk]).ok).toBe(false);
    expect(validateCitedAnswer('I do not know.', [chunk]).ok).toBe(true);
    expect(validateCitedAnswer('Я не знаю на основі наданого контексту.', [chunk]).ok).toBe(true);
    expect(validateCitedAnswer('Я не знаю, але система має 10 тестів.', [chunk]).ok).toBe(false);
    expect(validateCitedAnswer('The system uses this design [doc-01#0000].', [chunk]).ok).toBe(true);
  });

  it('runs hybrid retrieval on a mini corpus and applies the refusal rule', async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'lab2-retrieval-'));
    try {
      const embedder = fakeEmbedder(8);
      const texts = [
        ['doc-a', '# Alpha\n\nAlpha architecture details.'],
        ['doc-b', '# Beta\n\nBeta cost details.'],
      ] as const;
      const chunks = texts.flatMap(([docId, text]) => chunkDocument(docId, text));
      const vectors = await embedder.embedDocuments(chunks.map((chunk) => chunk.text));
      const index: RagIndex = {
        version: 1,
        embedder: { id: embedder.id, dimensions: embedder.dimensions },
        dimensions: embedder.dimensions,
        chunking: { maxChars: 1000, minChars: 200, overlapChars: 150 },
        normalization: {
          bom: 'removed',
          lineEndings: 'crlf-and-cr-normalized-to-lf',
          trailingLineWhitespace: 'removed',
        },
        documents: texts.map(([docId, text]) => ({
          docId,
          path: `corpus/${docId}.md`,
          sha256: 'test',
          chars: text.length,
        })),
        chunks: chunks.map((chunk, index) => ({
          ...chunk,
          vector: vectors[index] ?? [],
        })),
      };
      const indexPath = path.join(directory, 'index.json');
      await saveIndexAtomic(indexPath, index);
      const response = await searchHybrid('Alpha architecture', {
        indexPath,
        embedder,
        refusal: { cosineThreshold: -1 },
      });
      expect(response.results.length).toBeGreaterThan(0);
      expect(response.results.length).toBeLessThanOrEqual(5);
      expect(response.results[0]?.rrfRank).toBe(1);
      expect(response.results[0]?.cosine).toBeTypeOf('number');
      expect(response.results[0]?.bm25).toBeGreaterThan(0);
      expect(response.results[0]?.rrf).toBeGreaterThan(0);

      const refused = await searchHybrid('no matching vocabulary', {
        indexPath,
        embedder,
        refusal: { lexicalScoreThreshold: 0.01 },
      });
      expect(refused.refused).toBe(true);
      await expect(searchHybrid('Alpha', {
        indexPath,
        embedder: fakeEmbedder(4),
      })).rejects.toThrow('Incompatible index embedder');
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
