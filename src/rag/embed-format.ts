// 임베딩 입력 형식(순수 함수) — 글이 **질문인지 문서인지**를 임베딩 모델에 알려 주는 접두사.
//
// 왜 필요한가(2026-12-01, 07-DECISIONS 178): `gemini-embedding-2` 는 `taskType` 파라미터를 **받지 않는다.**
// 보내도 오류 없이 무시된다 — 같은 문장을 RETRIEVAL_QUERY / RETRIEVAL_DOCUMENT / 미지정으로 임베딩하면
// 벡터가 완전히 같다(실측, 코사인 1.000000). 이 프로젝트는 처음부터 taskType 을 보내고 있었고, 그래서
// 질문과 문서를 구분해 임베딩한다고 믿었지만 실제로는 아무 구분 없이 돌고 있었다.
// 이 모델에서 용도는 **입력 글 앞에 붙이는 문구**로 알린다(Gemini 임베딩 문서 "Task types with Embeddings 2").
//
// 실측(운영 지식베이스 77조각, 평가셋 answer 16문항 — 답이 든 조각의 검색 순위):
//   접두사 없음(예전)      1위 11/16 · 8위 안 15/16 · MRR 0.819
//   search result          1위 14/16 · 8위 안 16/16 · MRR 0.927
//   question answering     1위 15/16 · 8위 안 16/16 · MRR 0.969   ← 채택
// 예전 방식에서 "인스타그램 계정 알려주세요" 의 답 조각이 9위(TOP_K=8 바로 밖)라 챗봇이 핸드오프했다.
//
// ⚠ **이 형식을 바꾸면 저장된 조각을 전부 다시 임베딩해야 한다.** 질문과 문서는 짝이 맞는 형식으로
//   임베딩돼야 하고(문서도 "일관되게 쓰라"고 적는다), 이미 저장된 벡터는 옛 형식 그대로 남는다.
//   `npx tsx --conditions=react-server scripts/reindex-docs.ts --actor <회장단 계정> --apply`
//
// 저장하는 조각 본문(`doc_chunks.content`)에는 접두사를 넣지 않는다 — 접두사는 임베딩 입력에만 붙는다.
// 본문은 챗봇에게 그대로 건네는 자료라, 거기에 `title: … | text: …` 가 섞이면 답변에 딸려 나온다.

/** 제목·질문 안의 줄바꿈을 한 칸으로 접는다 — 접두사 형식은 한 줄 머리말을 전제한다. */
const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim();

/**
 * 질문 쪽 임베딩 입력.
 *
 * 문서가 제시하는 검색용 문구는 `search result` 와 `question answering` 둘이다. 이 챗봇에 들어오는 것은
 * 검색어가 아니라 **질문**이고("회비는 언제까지 내요?"), 실측도 이쪽이 조금 높았다(위 표).
 * 16문항짜리 차이라 결정적이지는 않다 — 바꾸려면 재색인 없이 이 줄만 고치고 `npm run eval` 로 비교하면 된다
 * (문서 쪽 형식은 두 문구가 같다).
 */
export function queryEmbedInput(question: string): string {
  return `task: question answering | query: ${question.trim()}`;
}

/**
 * 문서(조각) 쪽 임베딩 입력. 제목이 비면 문서가 정한 대로 `none` 을 쓴다.
 * `content` 는 손대지 않는다 — 조각 본문은 이미 `[제목 › 헤딩경로]` 머리말을 달고 온다(chunking.ts).
 */
export function documentEmbedInput(title: string, content: string): string {
  return `title: ${oneLine(title) || 'none'} | text: ${content}`;
}
