import type { IndexedChunk } from './store';

export interface CitationSource {
  readonly id: string;
  readonly docId: string;
  readonly heading: string | null;
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

export interface CitationValidation {
  readonly ok: boolean;
  readonly error?: string;
  readonly citations: readonly string[];
  readonly sources: readonly CitationSource[];
}

const REFUSAL_ONLY_PATTERN = /^\s*(?:(?:i (?:do not|don't) know|cannot answer|can't answer|not enough information|unable to answer|no relevant information)(?:\s+(?:based on|from|in) [^.!?]*)?|(?:я не знаю|не знаю|не можу відповісти|недостатньо інформації|немає достатньо даних|відсутні дані)(?:\s+(?:на основі|у наданому контексті|з доступних документів)[^.!?]*)?)[.!?]?\s*$/iu;

export function citationSources(chunks: readonly IndexedChunk[]): CitationSource[] {
  return chunks.map((chunk) => ({
    id: chunk.id,
    docId: chunk.docId,
    heading: chunk.heading,
    start: chunk.start,
    end: chunk.end,
    text: chunk.text,
  }));
}

export function buildCitationContext(chunks: readonly IndexedChunk[]): string {
  return citationSources(chunks)
    .map((source) => [
      `[${source.id}]`,
      `docId=${source.docId}`,
      `heading=${source.heading ?? '(none)'}`,
      `start=${source.start}`,
      `end=${source.end}`,
      'text:',
      source.text,
    ].join('\n'))
    .join('\n\n');
}

export function validateCitedAnswer(
  answer: string,
  chunks: readonly IndexedChunk[],
  allowRefusal = true,
): CitationValidation {
  const available = new Map(chunks.map((chunk) => [chunk.id, chunk]));
  const citations = [...answer.matchAll(/\[([^\]\n]+)\]/g)].map((match) => match[1] ?? '');
  const uniqueCitations = [...new Set(citations)];
  const unknown = uniqueCitations.filter((id) => !available.has(id));
  if (unknown.length > 0) {
    return {
      ok: false,
      error: `Unknown citation ID(s): ${unknown.join(', ')}`,
      citations: uniqueCitations,
      sources: [],
    };
  }
  if (uniqueCitations.length === 0) {
    if (allowRefusal && REFUSAL_ONLY_PATTERN.test(answer)) {
      return { ok: true, citations: [], sources: [] };
    }
    return {
      ok: false,
      error: 'Answer must contain at least one citation or an explicit refusal',
      citations: [],
      sources: [],
    };
  }
  const statements = answer
    .split(/(?<=[.!?])\s+|\n+/u)
    .map((statement) => statement.trim())
    .filter(Boolean);
  if (statements.some((statement) => !/\[[^\]\n]+\]/u.test(statement))) {
    return {
      ok: false,
      error: 'Every substantive statement must contain a citation',
      citations: uniqueCitations,
      sources: [],
    };
  }
  return {
    ok: true,
    citations: uniqueCitations,
    sources: uniqueCitations.flatMap((id) => {
      const chunk = available.get(id);
      return chunk === undefined ? [] : citationSources([chunk]);
    }),
  };
}
