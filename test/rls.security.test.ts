import 'dotenv/config';
import { describe, it, expect } from 'vitest';
import postgres from 'postgres';
import { RLS_ENV_READY } from './rls-env';
import { supabaseAuthHeaders } from '@/storage/supabase-headers';

// ── 목적 ───────────────────────────────────────────────────────────────
// CLAUDE.md 규칙 #8: 전 테이블 RLS 활성화(정책 미부여 = 기본 거부). anon key 로는 어떤
// 테이블도 직접 읽고 쓸 수 없어야 한다. 이 테스트는 그것을 "증명"하고, CI 에서 상시 돌린다.
//
// ── 구조적 자동 포함 ───────────────────────────────────────────────────
// 검사 대상 테이블을 코드에 하드코딩하지 않고 pg_tables 에서 런타임에 수집한다.
// → 새 테이블이 (마이그레이션이든 대시보드든 raw SQL 이든) 추가되면 자동으로 검사 대상이 되고,
//   RLS 를 깜빡하면 이 테스트가 즉시 실패한다(누락을 구조적으로 차단).

const SUPABASE_URL = process.env.SUPABASE_URL;
const ANON_KEY = process.env.SUPABASE_ANON_KEY;
const DIRECT_URL = process.env.DIRECT_URL ?? process.env.DATABASE_URL;

// 환경변수가 없으면(로컬 무설정) 건너뛴다. **CI 에서는 skip 을 금지한다(하드 실패)** —
// 시크릿이 사라지면 이 잡이 조용히 초록이 되고, 하필 이 잡은 2026-07-27 사고를 잡으라고
// 만든 것이라 가장 필요할 때 아무것도 못 잡는다. 대상이 정말 운영인지도 함께 검사한다
// (테스트 DB 를 상대로 82개가 통과해도 증명한 것이 없다). 자세한 사정은 rls-env.ts 주석 참고.
const suite = RLS_ENV_READY ? describe : describe.skip;

type PublicTable = { tablename: string; rowsecurity: boolean };

// public 스키마의 모든 테이블 + RLS 활성화 여부를 DB 에서 직접 읽는다(권위 있는 목록).
async function listPublicTables(): Promise<PublicTable[]> {
  const sql = postgres(DIRECT_URL!, { prepare: false, max: 1, ssl: 'require' });
  try {
    return await sql<PublicTable[]>`
      SELECT tablename, rowsecurity
      FROM pg_tables
      WHERE schemaname = 'public'
      ORDER BY tablename`;
  } finally {
    await sql.end({ timeout: 5 });
  }
}

// PostgREST 를 anon key 로 호출(브라우저가 할 수 있는 최대치를 재현).
function anonHeaders(): Record<string, string> {
  // 옛 anon(JWT) 키든 새 sb_publishable_ 키든 앱과 같은 규칙으로 싣는다(supabase-headers.ts).
  return supabaseAuthHeaders(ANON_KEY!);
}

async function anonSelect(table: string) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${table}?select=*&limit=1`, {
    headers: anonHeaders(),
  });
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    /* 본문 없음 */
  }
  return { status: res.status, body };
}

async function anonInsert(table: string) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${table}`, {
    method: 'POST',
    headers: { ...anonHeaders(), 'Content-Type': 'application/json', Prefer: 'return=representation' },
    body: JSON.stringify({}),
  });
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    /* 본문 없음 */
  }
  return { status: res.status, body };
}

// 테이블 목록을 모듈 로드 시점에 수집(top-level await) → 각 테이블별 테스트를 동적으로 생성.
const tables: PublicTable[] = RLS_ENV_READY ? await listPublicTables() : [];

suite('RLS 기본 거부 — 전 public 테이블', () => {
  it('public 테이블이 1개 이상 수집된다(수집 자체가 동작하는지 확인)', () => {
    expect(tables.length).toBeGreaterThan(0);
  });

  // **키가 살아 있는지 먼저 본다.** 이 스위트는 "거부되는가"만 확인하는데, 죽은 키(지워진 키·오타·다른
  // 프로젝트의 키)는 게이트웨이가 모든 요청을 401 로 돌려보낸다 — 그러면 아래 검사가 **전부 통과한다.**
  // RLS 가 꺼져 있어도 초록이다. 아무것도 증명하지 않는 초록이고, 이 리포가 가장 경계하는 종류다.
  // 2026-12-01 에 실제로 그렇게 됐다: 시크릿에 넣은 키가 그 사이 대시보드에서 지워져 `Unregistered API key`
  // 로 거부되고 있었는데 103개가 그대로 통과했다(07-DECISIONS 185).
  // 유효한 키는 `/auth/v1/health` 에서 200 을 받는다(죽은 키는 401). 테이블 권한과 무관한 경로라
  // "키는 살아 있고, 그 키로 테이블은 못 읽는다"를 따로따로 확인할 수 있다.
  it('API 키가 살아 있다 — 죽은 키로는 아래의 거부 증명이 성립하지 않는다', async () => {
    const res = await fetch(`${SUPABASE_URL}/auth/v1/health`, { headers: anonHeaders() });
    const text = res.ok ? '' : (await res.text()).slice(0, 160);
    expect(
      res.status,
      `SUPABASE_ANON_KEY 를 Supabase 가 받아 주지 않는다(${res.status} ${text}).\n` +
        '  키가 지워졌거나 값이 틀렸다. 이 상태에서는 모든 요청이 401 이라 나머지 검사가 헛통과한다.\n' +
        '  대시보드 Settings > API Keys 의 publishable 키를 .env 와 Actions 시크릿에 다시 넣을 것.'
    ).toBe(200);
  });

  for (const t of tables) {
    describe(`테이블: ${t.tablename}`, () => {
      it('RLS 가 활성화되어 있다(rowsecurity=true)', () => {
        expect(
          t.rowsecurity,
          `"${t.tablename}" 에 RLS 가 비활성 상태다. 마이그레이션에 ` +
            `ALTER TABLE "${t.tablename}" ENABLE ROW LEVEL SECURITY; 를 추가하라(규칙 #8).`
        ).toBe(true);
      });

      it('anon SELECT 은 어떤 행도 반환하지 않는다', async () => {
        const { status, body } = await anonSelect(t.tablename);
        if (status === 200) {
          const count = Array.isArray(body) ? body.length : 0;
          expect(count, `"${t.tablename}" anon SELECT 이 데이터를 노출했다(누출).`).toBe(0);
        } else {
          // 401/403/404 등도 안전(접근 거부). 유일한 위험은 200 + 행 반환.
          expect(status).toBeGreaterThanOrEqual(400);
        }
      });

      it('anon INSERT 은 거부된다(2xx 아님)', async () => {
        const { status } = await anonInsert(t.tablename);
        expect(
          status,
          `"${t.tablename}" anon INSERT 가 성공(2xx)했다. RLS WITH CHECK 정책이 쓰기를 막지 못한다.`
        ).toBeGreaterThanOrEqual(400);
      });
    });
  }
});
