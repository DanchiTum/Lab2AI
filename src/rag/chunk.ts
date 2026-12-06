export interface ChunkingRule {
  readonly maxChars: number;
  readonly minChars: number;
  readonly overlapChars: number;
}

export const DEFAULT_CHUNKING_RULE: ChunkingRule = {
  maxChars: 1000,
  minChars: 200,
  overlapChars: 150,
};

export interface DocumentChunk {
  readonly id: string;
  readonly docId: string;
  readonly heading: string | null;
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

export function normalize(raw: string): string {
  return raw
    .replace(/^\uFEFF/, '')
    .replaceAll('\r\n', '\n')
    .replaceAll('\r', '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/g, ''))
    .join('\n');
}

function isBoundary(text: string, position: number): boolean {
  if (position <= 0 || position >= text.length) {
    return false;
  }
  const before = text[position - 1];
  const after = text[position];
  if (before === '\n' && after === '#') {
    return true;
  }
  if (before === '\n' && after === '\n') {
    return true;
  }
  if (/\s/.test(before ?? '') && /\S/.test(after ?? '')) {
    return true;
  }
  if (/[.!?。！？]/.test(before ?? '') && /\s/.test(after ?? '')) {
    return true;
  }
  return false;
}

function chooseEnd(text: string, start: number, rule: ChunkingRule): number {
  const hardEnd = Math.min(start + rule.maxChars, text.length);
  if (hardEnd === text.length) {
    return hardEnd;
  }
  const minimumEnd = Math.min(start + rule.minChars, hardEnd);
  for (let position = hardEnd; position >= minimumEnd; position -= 1) {
    if (isBoundary(text, position)) {
      return position;
    }
  }
  return hardEnd;
}

function headingAt(text: string, position: number): string | null {
  let heading: string | null = null;
  let lineStart = 0;
  while (lineStart <= position) {
    const lineEnd = text.indexOf('\n', lineStart);
    const end = lineEnd === -1 ? text.length : lineEnd;
    const line = text.slice(lineStart, end);
    const match = /^(#{1,6})[ \t]+(.+?)\s*$/.exec(line);
    if (match?.[2] !== undefined) {
      heading = match[2];
    }
    if (lineEnd === -1) {
      break;
    }
    lineStart = lineEnd + 1;
  }
  return heading;
}

function validateRule(rule: ChunkingRule): void {
  if (
    !Number.isInteger(rule.maxChars)
    || !Number.isInteger(rule.minChars)
    || !Number.isInteger(rule.overlapChars)
    || rule.maxChars <= 0
    || rule.minChars <= 0
    || rule.minChars > rule.maxChars
    || rule.overlapChars < 0
    || rule.overlapChars >= rule.maxChars
  ) {
    throw new Error('Invalid chunking rule');
  }
}

export function chunkDocument(
  docId: string,
  raw: string,
  rule: ChunkingRule = DEFAULT_CHUNKING_RULE,
): DocumentChunk[] {
  validateRule(rule);
  const text = normalize(raw);
  if (text.length === 0) {
    return [];
  }

  const chunks: DocumentChunk[] = [];
  let start = 0;
  while (start < text.length) {
    const end = chooseEnd(text, start, rule);
    if (end <= start) {
      throw new Error('Chunking failed to make progress');
    }
    chunks.push({
      id: `${docId}#${String(chunks.length).padStart(4, '0')}`,
      docId,
      heading: headingAt(text, start),
      start,
      end,
      text: text.slice(start, end),
    });
    if (end === text.length) {
      break;
    }
    const nextStart = Math.max(start + 1, end - rule.overlapChars);
    start = nextStart;
  }
  return chunks;
}
