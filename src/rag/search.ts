// RAG 검색 — 질문 임베딩 → 코사인 top-k. **visibility 필터를 SQL WHERE 로 강제**한다.
//
// 규칙(03 접근 규칙 4, 절대 금지): 질문자 역할 이하의 문서만 검색된다. 이 필터는 반드시
// **쿼리 레벨**에서 건다 — 검색 후 코드로 걸러내면(post-filter) 실수 한 번에 상위 등급 문서가
// 새어 나간다. 여기서는 역할이 볼 수 있는 visibility 값만 WHERE inArray 로 제한해, 애초에
// 그 행들이 결과에 들어오지 않게 한다.

import { and, eq, inArray, sql } from 'drizzle-orm';
import type { Db } from '@/db/types';
import { docChunks, documents } from '@/db/schema';
import type { Actor } from '@/auth/permissions';
import { currentEmbeddingModel, embedQuery } from './gemini';
import { allowedVisibilities, type Visibility } from '@/auth/visibility';

// 문서 검색이 쓰는 등급 필터는 일정 캘린더와 **같은 정의**를 본다(@/auth/visibility).
// 기존 import 경로(`@/rag/search` 에서 allowedVisibilities)를 깨지 않도록 다시 내보낸다.
export { allowedVisibilities };

export interface SearchHit {
  /** 조각 id — 여러 번 검색한 결과를 합칠 때 같은 조각을 한 번만 세는 데 쓴다. */
  chunkId: string;
  documentId: string;
  title: string;
  visibility: Visibility;
  content: string;
  similarity: number; // 1=동일, 0=무관(정규화 벡터 코사인)
}

/**
 * 모델에게 넘길 조각 수.
 *
 * 5 → 8 (2026-08-28). 청킹이 제목 없는 `##` 구분선을 인정하게 되면서 조각이 **잘아졌다**
 * (`33기 동아리 기본 정보` 2개 → 14개). 조각 하나가 좁고 선명해진 대신 자리를 다투는 조각이
 * 늘어, 5칸으로는 답이 있는 조각이 밀려난다 — 평가셋에서 "인스타그램 계정 알려주세요" 가
 * **7위**로 밀려 핸드오프됐다. 조각당 길이가 줄었으니 같은 프롬프트 예산으로 더 담을 수 있다.
 *
 * 무한정 넓히지 않는 이유: 무관한 자료를 잔뜩 넣으면 모델이 "자료에 없으면 핸드오프" 를 덜
 * 하게 되어 **지어낼 위험**이 커진다. 그 경계는 평가셋의 handoff·refuse 문항이 지킨다
 * (`npm run eval` — 8 로 올린 뒤 전부 통과하는 것을 확인했다).
 */
export const TOP_K = 8;
// 노이즈 바닥값(관련도 판단용 아님). 짧은 한국어 질문은 관련 문서와의 코사인이 0.45~0.65,
// **무관한 문서와도 0.4~0.55** 로 겹쳐서(2026-07-24 실측) 유사도로는 관련/무관을 못 가른다.
// 그래서 컷오프로 관련성을 판단하지 않고, 가까운 top-k 를 그대로 모델에 넘겨 **모델이** 답할 수 있는지
// 판단하게 한다(시스템 프롬프트가 "자료에 없으면 핸드오프"를 강제). 이 값은 "DB 에 아무것도 안 가까울 때"
// 만 거르는 낮은 바닥이다. 이걸 0.55 로 잡았다가 "OT 언제야?"(0.49) 같은 정상 질문이 걸러지는 버그가 있었다.
export const MIN_SIMILARITY = 0.3;

/**
 * 질문과 가까운 문서 조각 top-k. visibility 는 SQL 에서 강제, 관련도 컷오프는 그 뒤에 적용한다
 * (컷오프는 보안이 아니라 품질 필터라 후처리해도 안전 — 보안 필터인 visibility 만 WHERE 에 둔다).
 */
export async function searchChunks(db: Db, actor: Actor, question: string, k = TOP_K): Promise<SearchHit[]> {
  const q = question.trim();
  if (!q) return [];

  const queryVec = await embedQuery(q);
  const literal = `[${queryVec.join(',')}]`; // pgvector 리터럴
  const allowed = allowedVisibilities(actor);
  if (allowed.length === 0) return [];

  // <=> = 코사인 거리(0=동일). 정규화 벡터라 similarity = 1 - distance.
  const distance = sql<number>`${docChunks.embedding} <=> ${literal}::vector`;
  const rows = await db.transaction(async (tx) => {
    // **근사 인덱스(HNSW)가 공개 범위 필터 때문에 결과를 덜 주지 않게 한다.** HNSW 는 가까운 후보를
    // 일정 수(ef_search, 기본 40)만 먼저 뽑고 그 **뒤에** WHERE 로 거른다. 부원 검색에서 운영진·회장단
    // 조각이 후보를 차지하면 8개보다 적게, 혹은 답이 든 부원 조각을 빼고 돌려준다. iterative_scan 은
    // 걸러져 모자라면 인덱스를 더 훑는다(pgvector 0.8+). 조각이 적어 DB 가 인덱스 대신 전부 훑을 때는
    // 아무 영향이 없다. relaxed_order 라 순서가 살짝 어긋날 수 있어 아래에서 거리로 다시 줄 세운다.
    await tx.execute(sql`SET LOCAL hnsw.iterative_scan = relaxed_order`);
    return tx
      .select({
        chunkId: docChunks.id,
        documentId: documents.id,
        title: documents.title,
        visibility: documents.visibility,
        content: docChunks.content,
        distance,
      })
      .from(docChunks)
      .innerJoin(documents, eq(documents.id, docChunks.documentId))
      .where(
        and(
          inArray(documents.visibility, allowed), // ← 보안 필터(쿼리 레벨 강제)
          // 지금 모델로 만든 조각만 — 다른 모델의 벡터와 맞대면 오류 없이 엉뚱한 조각이 나온다.
          eq(docChunks.embeddingModel, currentEmbeddingModel())
        )
      )
      .orderBy(distance)
      .limit(k);
  });

  return rows
    .map((r) => ({
      chunkId: r.chunkId,
      documentId: r.documentId,
      title: r.title,
      visibility: r.visibility,
      content: r.content,
      similarity: 1 - Number(r.distance),
    }))
    .sort((a, b) => b.similarity - a.similarity)
    .filter((h) => h.similarity >= MIN_SIMILARITY);
}

/**
 * 여러 검색 결과를 합친다 — 같은 조각은 더 가까웠던 쪽 하나만 남기고, 가까운 순으로 k 개.
 * 이어지는 질문은 "지금 질문"과 "앞 질문 + 지금 질문" 두 번 검색해 합친다(chatbot.ts).
 */
export function mergeHits(lists: SearchHit[][], k = TOP_K): SearchHit[] {
  const best = new Map<string, SearchHit>();
  for (const list of lists) {
    for (const h of list) {
      const prev = best.get(h.chunkId);
      if (!prev || h.similarity > prev.similarity) best.set(h.chunkId, h);
    }
  }
  return [...best.values()].sort((a, b) => b.similarity - a.similarity).slice(0, k);
}

/**
 * 지금 임베딩 모델과 **다른 모델로 만든 조각** 수. 0 이 아니면 그 조각들은 검색에서 빠져 있다 —
 * 재색인(`scripts/reindex-docs.ts`)이 필요하다. 회장단 챗봇 화면이 경고로 띄운다.
 */
export async function staleEmbeddingStats(
  db: Db
): Promise<{ currentModel: string; staleChunks: number; staleDocuments: number }> {
  const currentModel = currentEmbeddingModel();
  const [row] = await db
    .select({
      staleChunks: sql<number>`count(*)::int`,
      staleDocuments: sql<number>`count(distinct ${docChunks.documentId})::int`,
    })
    .from(docChunks)
    .where(sql`${docChunks.embeddingModel} is distinct from ${currentModel}`);
  return { currentModel, staleChunks: row?.staleChunks ?? 0, staleDocuments: row?.staleDocuments ?? 0 };
}

/**
 * 검색 결과를 챗봇 프롬프트에 넣을 "자료" 블록 + 중복 제거된 출처 문서명.
 *
 * ⚠ **모델에게 주는 자료에는 문서명을 넣지 않는다.** 예전에는 조각마다
 * `[자료 1 · 출처: 회칙]` 처럼 붙였는데, 시스템 프롬프트로는 "출처를 쓰지 말라"고 하면서
 * 자료에는 `출처: X` 를 top-k 번 먹이는 셈이라 모델이 그대로 따라 썼다(2026-07-29 QA).
 * 그러니 모델은 문서명을 알 필요가 없다.
 *
 * 돌려주는 `sources` 는 **화면에 그리지 않는다**(2026-07-31, 결정 69 — 대화가 검색 결과처럼
 * 읽혔다). `chat_logs` 에만 남겨, 답이 이상할 때 무엇을 집어 왔는지 되짚고 평가셋을 돌리는 값이다.
 */
export function buildContextBlock(hits: SearchHit[]): { context: string; sources: string[] } {
  const sources = [...new Set(hits.map((h) => h.title))];
  const context = hits.map((h, i) => `[자료 ${i + 1}]\n${h.content}`).join('\n\n---\n\n');
  return { context, sources };
}
