import { cosineSimilarity } from 'ai';
import { bm25Search, type BM25Result } from './bm25';
import { googleEmbedder, type Embedder } from './embed';
import { reciprocalRankFusion } from './rrf';
import { loadIndex, type IndexedChunk, type RagIndex } from './store';

export interface RefusalPolicy {
  readonly cosineThreshold?: number;
  readonly lexicalScoreThreshold?: number;
}

export const DEFAULT_REFUSAL_POLICY: RefusalPolicy = {
  cosineThreshold: 0.66,
};

export interface SearchOptions {
  readonly indexPath?: string;
  readonly embedder?: Embedder;
  readonly topK?: number;
  readonly branchK?: number;
  readonly refusal?: RefusalPolicy;
}

export interface SearchResult {
  readonly chunk: IndexedChunk;
  readonly cosine: number;
  readonly cosineRank: number | null;
  readonly bm25: number;
  readonly bm25Rank: number | null;
  readonly rrf: number;
  readonly rrfRank: number;
}

export interface SearchResponse {
  readonly query: string;
  readonly results: readonly SearchResult[];
  readonly cosineRanking: readonly SearchResult[];
  readonly bm25Ranking: readonly SearchResult[];
  readonly rrfRanking: readonly SearchResult[];
  readonly bestCosine: number;
  readonly bestBm25: number;
  readonly refused: boolean;
  readonly index: RagIndex;
}

const DEFAULT_INDEX_PATH = 'data/index.json';

function rankByScore(
  chunks: readonly IndexedChunk[],
  scores: readonly number[],
  limit: number,
): SearchResult[] {
  return chunks
    .map((chunk, index) => ({ chunk, score: scores[index] ?? 0 }))
    .sort((left, right) => right.score - left.score || left.chunk.id.localeCompare(right.chunk.id))
    .slice(0, limit)
    .map((item, index) => ({
      chunk: item.chunk,
      cosine: item.score,
      cosineRank: index + 1,
      bm25: 0,
      bm25Rank: null,
      rrf: 0,
      rrfRank: 0,
    }));
}

export async function searchHybrid(
  query: string,
  options: SearchOptions = {},
): Promise<SearchResponse> {
  const embedder = options.embedder ?? googleEmbedder();
  const index = await loadIndex(options.indexPath ?? DEFAULT_INDEX_PATH, embedder);
  const branchK = options.branchK ?? 20;
  const topK = options.topK ?? 5;
  const queryVector = await embedder.embedQuery(query);
  const cosineScores = index.chunks.map((chunk) => cosineSimilarity(queryVector, [...chunk.vector]));
  const cosineRanking = rankByScore(index.chunks, cosineScores, branchK);
  const lexicalRanking: BM25Result[] = bm25Search(
    index.chunks.map((chunk) => ({ id: chunk.id, text: chunk.text })),
    query,
  ).slice(0, branchK);
  const bm25ById = new Map(lexicalRanking.map((item, index) => [item.id, {
    score: item.score,
    rank: index + 1,
  }]));
  const cosineById = new Map(cosineRanking.map((item, index) => [item.chunk.id, {
    score: item.cosine,
    rank: index + 1,
  }]));
  const rrfRanking = reciprocalRankFusion([
    cosineRanking.map((item) => ({ id: item.chunk.id })),
    lexicalRanking,
  ]);
  const chunkById = new Map(index.chunks.map((chunk) => [chunk.id, chunk]));
  const combined = rrfRanking.map((item, index) => {
    const chunk = chunkById.get(item.id);
    if (chunk === undefined) {
      throw new Error(`RRF returned unknown chunk ${item.id}`);
    }
    return {
      chunk,
      cosine: cosineById.get(item.id)?.score ?? 0,
      cosineRank: cosineById.get(item.id)?.rank ?? null,
      bm25: bm25ById.get(item.id)?.score ?? 0,
      bm25Rank: bm25ById.get(item.id)?.rank ?? null,
      rrf: item.score,
      rrfRank: index + 1,
    };
  });
  const results = combined.slice(0, topK);
  const bestCosine = cosineScores.length === 0 ? 0 : Math.max(...cosineScores);
  const bestBm25 = Math.max(0, ...lexicalRanking.map((item) => item.score));
  const refusal = options.refusal ?? DEFAULT_REFUSAL_POLICY;
  const refused = results.length === 0
    || (refusal?.cosineThreshold !== undefined && bestCosine < refusal.cosineThreshold)
    || (refusal?.lexicalScoreThreshold !== undefined && bestBm25 < refusal.lexicalScoreThreshold);
  return {
    query,
    results,
    cosineRanking,
    bm25Ranking: lexicalRanking.map((item, index) => {
      const chunk = chunkById.get(item.id);
      if (chunk === undefined) {
        throw new Error(`BM25 returned unknown chunk ${item.id}`);
      }
      return {
        chunk,
        cosine: cosineById.get(item.id)?.score ?? 0,
        cosineRank: cosineById.get(item.id)?.rank ?? null,
        bm25: item.score,
        bm25Rank: index + 1,
        rrf: rrfRanking.find((rrf) => rrf.id === item.id)?.score ?? 0,
        rrfRank: rrfRanking.findIndex((rrf) => rrf.id === item.id) + 1,
      };
    }),
    rrfRanking: combined,
    bestCosine,
    bestBm25,
    refused,
    index,
  };
}
