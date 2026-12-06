import { describe, expect, it } from 'vitest';
import {
  chunkDocument,
  DEFAULT_CHUNKING_RULE,
  normalize,
} from '../src/rag/chunk';

describe('chunkDocument', () => {
  it('normalizes BOM, line endings, and trailing line whitespace', () => {
    const raw = '\uFEFF# Heading  \r\n\r\nParagraph  \rSecond line\t';
    expect(normalize(raw)).toBe('# Heading\n\nParagraph\nSecond line');
  });

  it('keeps exact normalized offsets and stable IDs', () => {
    const raw = '\uFEFF# Heading\r\n\nA paragraph with facts.  \r\nMore text.';
    const normalized = normalize(raw);
    const chunks = chunkDocument('doc-03', raw, {
      maxChars: 20,
      minChars: 8,
      overlapChars: 4,
    });
    expect(chunks[0]?.id).toBe('doc-03#0000');
    expect(chunks.every((chunk) => chunk.text === normalized.slice(chunk.start, chunk.end))).toBe(true);
    expect(chunks[0]?.start).toBe(0);
    expect(chunks.at(-1)?.end).toBe(normalized.length);
    expect(chunks.every((chunk) => chunk.end > chunk.start && chunk.text.length <= 20)).toBe(true);
  });

  it('tracks the nearest Markdown heading and does not trim fragments', () => {
    const chunks = chunkDocument(
      'doc-01',
      '# Architecture\n\nContent with trailing space\n\n## Details\n\n   More content.',
      { ...DEFAULT_CHUNKING_RULE, maxChars: 30, minChars: 8, overlapChars: 3 },
    );
    expect(chunks[0]?.heading).toBe('Architecture');
    expect(chunks.some((chunk) => chunk.heading === 'Details')).toBe(true);
    expect(chunks.some((chunk) => chunk.text.includes('   More content.'))).toBe(true);
  });

  it('terminates on text without boundaries and validates rules', () => {
    const raw = 'x'.repeat(2501);
    const chunks = chunkDocument('doc-10', raw, {
      maxChars: 1000,
      minChars: 200,
      overlapChars: 150,
    });
    expect(chunks.at(-1)?.end).toBe(raw.length);
    expect(chunks.every((chunk) => chunk.text.length <= 1000)).toBe(true);
    expect(() => chunkDocument('doc-01', 'text', {
      maxChars: 10,
      minChars: 11,
      overlapChars: 2,
    })).toThrow('Invalid chunking rule');
  });
});
