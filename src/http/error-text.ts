// 예외를 **로그·응답·알림에 실어도 되는 글**로 바꾼다.
//
// 왜 필요한가(2026-12-01, 07-DECISIONS 184): drizzle-orm 0.44 부터 DB 오류는 `DrizzleQueryError` 로
// 감싸여 오고, 그 `message` 가 `Failed query: <SQL>\nparams: <값들>` 이다. 실패한 쿼리의 **파라미터 값이
// 통째로** 들어 있다 — 회원 이메일, 지원자 이름·전화번호, 자기소개서 본문일 수 있다.
// 이 프로젝트는 예외의 `message` 를 여러 곳에 그대로 싣는다: 서버 로그(`console.error`), 크론 응답
// (`net._http_response` 에 6시간 남는다), 감사 로그의 `after.error`, 발행 실패 사유(`fail_reason` —
// 회장단에게 메일로도 간다). 버전을 올리면서 그 자리마다 개인정보가 실릴 수 있게 됐다.
//
// 여기서는 **값은 버리고 원인만 남긴다**: Postgres 가 준 오류문과 코드, 그리고 SQL 의 앞부분.
// SQL 본문은 `$1, $2` 자리표시자뿐이라 값이 없다(테이블·컬럼 이름은 남지만 서버 쪽 기록에만 쓴다).
// 드라이버 오류문 자체에는 값이 없다 — 값은 `detail` 에 따로 있고("Key (email)=(…)") 그건 싣지 않는다.

/** SQL 을 기록에 남길 때 자르는 길이. 어느 쿼리였는지 알아볼 만큼만. */
const SQL_PREVIEW = 160;

interface QueryErrorLike {
  query: string;
  params: unknown[];
  cause?: unknown;
}

/** drizzle 이 감싼 DB 오류의 모양인가(클래스를 import 하지 않고 모양으로 본다 — 버전이 바뀌어도 버틴다). */
function isQueryError(e: unknown): e is QueryErrorLike & Error {
  if (!(e instanceof Error)) return false;
  const q = e as unknown as Partial<QueryErrorLike>;
  return typeof q.query === 'string' && Array.isArray(q.params);
}

const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim();

/**
 * 기록에 남겨도 되는 한 줄 설명. DB 오류면 파라미터 값을 빼고 원인만, 그 밖에는 `message` 그대로.
 * 실패를 감추는 함수가 아니다 — 무엇이 왜 실패했는지는 남기고, 누구의 데이터였는지만 뺀다.
 */
export function describeError(e: unknown): string {
  if (isQueryError(e)) {
    const cause = e.cause as { message?: unknown; code?: unknown } | undefined;
    const why = typeof cause?.message === 'string' && cause.message ? oneLine(cause.message) : '원인 미상';
    const code = typeof cause?.code === 'string' ? ` [${cause.code}]` : '';
    const sql = oneLine(e.query);
    return `DB 오류${code}: ${why} — ${sql.length > SQL_PREVIEW ? `${sql.slice(0, SQL_PREVIEW)}…` : sql}`;
  }
  if (e instanceof Error) return e.message;
  return String(e);
}

/**
 * `console.error` 에 넘길 것. DB 오류는 설명 + 스택만 가진 새 객체로 바꾼다 — 원본을 그대로 넘기면
 * 런타임이 `params` 와 `cause.detail` 까지 펼쳐 찍는다. 그 밖의 오류는 원본 그대로(스택·원인이 필요하다).
 */
export function loggableError(e: unknown): unknown {
  if (!isQueryError(e)) return e;
  const out = new Error(describeError(e));
  out.name = 'DbError';
  out.stack = `${out.name}: ${out.message}\n${(e.stack ?? '').split('\n').filter((l) => l.trimStart().startsWith('at ')).join('\n')}`;
  return out;
}
