import { describe, expect, it } from 'vitest';
import postgres from 'postgres';
import { PG_SSL, withTls } from './tls';

const BASE = 'postgresql://postgres.abcdefghijklmnopqrst:pw@aws-0-ap-northeast-2.pooler.supabase.com:5432/postgres';

describe('withTls', () => {
  it('쿼리가 없으면 sslmode=require 를 붙인다', () => {
    expect(withTls(BASE)).toBe(`${BASE}?sslmode=require`);
  });

  it('다른 쿼리가 있으면 뒤에 이어 붙인다(트랜잭션 풀러 주소)', () => {
    expect(withTls(`${BASE}?pgbouncer=true`)).toBe(`${BASE}?pgbouncer=true&sslmode=require`);
  });

  it('이미 sslmode·ssl 이 있으면 건드리지 않는다', () => {
    expect(withTls(`${BASE}?sslmode=verify-full`)).toBe(`${BASE}?sslmode=verify-full`);
    expect(withTls(`${BASE}?pgbouncer=true&SSLMODE=disable`)).toBe(`${BASE}?pgbouncer=true&SSLMODE=disable`);
    expect(withTls(`${BASE}?ssl=true`)).toBe(`${BASE}?ssl=true`);
  });

  it('빈 값은 그대로 돌려준다', () => {
    expect(withTls('')).toBe('');
  });

  it('붙인 주소를 postgres.js 가 TLS 필수로 읽는다(연결은 열지 않는다)', () => {
    const sql = postgres(withTls(`${BASE}?pgbouncer=true`), { max: 1 });
    expect(sql.options.ssl).toBe(PG_SSL);
  });
});
