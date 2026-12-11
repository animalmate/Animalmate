import 'server-only'; // 이 모듈이 클라이언트 번들에 들어가면 빌드 에러(서버 전용 강제).
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema';
import { PG_SSL } from './tls';

// 데이터 접근은 전부 서버(service role) 경유(규칙 #8, 02-TECH-STACK §4).
// DATABASE_URL = Supabase Postgres 연결 문자열. 브라우저에 절대 노출하지 않는다.
//
// **연결 묶음이 둘이다 — 일반 쿼리용과 트랜잭션용.** 둘 다 같은 DATABASE_URL(트랜잭션 풀러 6543)에 붙는다.
// `docs/11-INCIDENT-RESPONSE.md` §11.6.
//
// 1) 일반 쿼리: 연결 하나에 쿼리를 하나씩만 보낸다(max_pipeline 0). 트랜잭션 풀러는 한 연결에 응답을 기다리는
//    쿼리를 둘 이상 겹쳐 보내면(파이프라이닝) 그 연결을 영영 멈춘다. 동시 쿼리가 풀 크기를 넘는 순간(화면 하나가
//    API 를 여럿 부르면 바로 넘는다) 페이지가 끝없이 로딩됐다. 1 이 아니라 0 이다 — 이 라이브러리는 1 이어도
//    실행 중 1 + 대기 1 을 겹쳐 보낸다. 넘치는 쿼리는 연결이 빌 때까지 줄을 선다.
// 2) 트랜잭션: **max_pipeline 0 에서는 트랜잭션이 깨진다.** 이 라이브러리의 sql.begin 은 BEGIN 을 보낼 때 그 연결을
//    자기 것으로 잡아 두는데, 그 처리가 "더 겹쳐 보내도 되나" 판정 뒤에 붙어 있어 0 이면 건너뛴다. 그러면 모든
//    트랜잭션이 UNSAFE_TRANSACTION 으로 실패하고, 실패한 BEGIN 이 연결을 '트랜잭션 중'으로 남겨 그 연결로 나간
//    다음 쓰기가 커밋되지 않을 수 있다. 그래서 트랜잭션은 기본값(겹쳐 보내기 허용) 묶음으로 보낸다.
//    트랜잭션 안에서는 겹쳐 보내도 풀러가 멈추지 않는다 — 트랜잭션이 끝날 때까지 서버 연결을 놓지 않기 때문이다
//    (트랜잭션 40개 × 안에서 동시 쿼리 4개를 실측으로 확인). 트랜잭션끼리는 연결을 하나씩 잡으므로 겹치지 않는다.
const POOL_MAX = 5;
const TX_POOL_MAX = 3;

function createDb() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error('DATABASE_URL 이 설정되지 않았습니다(서버 환경변수). .env 를 확인하세요.');
  }
  // max_pipeline 은 런타임이 읽는 옵션인데 이 라이브러리의 타입 선언에는 빠져 있다. 객체 리터럴을 곧바로
  // 넘기면 초과 속성 검사에 걸리므로 변수로 만들어 넘긴다.
  // 서버리스(Vercel)에서 커넥션 폭주를 막기 위해 두 묶음 모두 크기를 제한한다.
  // TLS 는 주소가 아니라 여기서 강제한다(이유는 ./tls.ts).
  const queryOptions = { prepare: false, max: POOL_MAX, max_pipeline: 0, ssl: PG_SSL };
  const queries = drizzle(postgres(connectionString, queryOptions), { schema, casing: 'snake_case' });
  const tx = drizzle(postgres(connectionString, { prepare: false, max: TX_POOL_MAX, ssl: PG_SSL }), {
    schema,
    casing: 'snake_case',
  });
  return { queries, tx };
}

type Dbs = ReturnType<typeof createDb>;
type Db = Dbs['queries'];

// 개발 서버는 파일을 고칠 때마다 모듈을 다시 읽어 이 변수가 비워진다. 그때마다 새 연결 묶음이 생기고
// 옛 연결은 닫히지 않은 채 남으므로, 개발에서는 프로세스 전역(globalThis)에 하나만 둔다.
const globalForDb = globalThis as unknown as { __animalmateDbs?: Dbs };
let instance: Dbs | null = null;

function getDbs(): Dbs {
  if (process.env.NODE_ENV !== 'production') {
    globalForDb.__animalmateDbs ??= createDb();
    return globalForDb.__animalmateDbs;
  }
  instance ??= createDb();
  return instance;
}

// **연결은 import 시점이 아니라 첫 사용 시점에 만든다.**
// 예전에는 모듈 최상단에서 DATABASE_URL 을 검사하고 없으면 곧바로 throw 했다. 그런데 recruit
// 서비스들(lookup/scores/purge…)은 이 싱글턴을 top-level import 하므로, DATABASE_URL 없는
// 환경에서는 "파일을 import 했다"는 사실만으로 터졌다. 통합 테스트는 env 가 없으면 스스로
// describe.skip 으로 건너뛰게 설계돼 있는데, 그 가드는 import 가 끝난 뒤에야 평가되므로
// 아무 소용이 없었다 — 시크릿 미등록 CI 에서 수집 단계가 통째로 실패했다(2026-07-27).
// Proxy 로 감싸 첫 프로퍼티 접근까지 연결 생성을 미루면, 실제로 DB 를 쓰는 코드에서만
// 같은 에러가 나고 단순 import 는 안전해진다.
//
// `db.transaction` 만 트랜잭션용 묶음으로 보내고, 나머지는 전부 일반 쿼리용 묶음으로 보낸다(위 1·2).
export const db = new Proxy({} as Db, {
  get(_target, prop) {
    const { queries, tx } = getDbs();
    const target = prop === 'transaction' ? tx : queries;
    // 메서드는 실제 drizzle 인스턴스에 바인딩한다. this 가 Proxy 로 새면 drizzle 내부의
    // private 필드 접근이 깨진다.
    const value = Reflect.get(target as object, prop) as unknown;
    return typeof value === 'function' ? value.bind(target) : value;
  },
  has(_target, prop) {
    return Reflect.has(getDbs().queries as object, prop);
  },
});

export { schema };
