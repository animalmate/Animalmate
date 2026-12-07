// 이메일 인증 코드 정리 — 만료된 지 오래된 행만 지우고, 아직 쓸 수 있거나 최근 것은 남긴다.
// 지우는 대상이 DB 행이라 실 DB(테스트 DB)로 검증한다.
//
// ⚠ `pruneEmailCodes` 는 **조건에 맞는 모든 행**을 지운다(이 테스트가 만든 것만이 아니다). 다른 테스트가
//   쓰는 행을 건드리지 않도록 기준 시각을 **2000년**으로 잡는다 — 그 시점보다 오래된 행은 이 파일이
//   만든 것뿐이다.

import 'dotenv/config';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { like } from 'drizzle-orm';
import * as schema from '@/db/schema';
import { emailCodes } from '@/db/schema';
import { pruneEmailCodes, EMAIL_CODE_RETENTION_DAYS } from '@/auth/otp';
import { TEST_DATABASE_URL } from './db-url';

const MARK = 'otp-prune-test-';
const NOW = new Date('2000-01-20T00:00:00Z');
const DAY = 86_400_000;

describe('이메일 인증 코드 정리', () => {
  let sql: ReturnType<typeof postgres>;
  let db: ReturnType<typeof drizzle<typeof schema>>;

  const cleanup = () => db.delete(emailCodes).where(like(emailCodes.email, `${MARK}%`));
  const remaining = async () =>
    (await db.select({ email: emailCodes.email }).from(emailCodes).where(like(emailCodes.email, `${MARK}%`)))
      .map((r) => r.email.replace(MARK, '').replace('@example.invalid', ''))
      .sort();

  beforeAll(async () => {
    sql = postgres(TEST_DATABASE_URL, { prepare: false, max: 1 });
    db = drizzle(sql, { schema, casing: 'snake_case' });
    await cleanup();
  });

  afterAll(async () => {
    await cleanup();
    await sql.end({ timeout: 5 });
  });

  it(`만료된 지 ${EMAIL_CODE_RETENTION_DAYS}일 넘은 행만 지운다`, async () => {
    const row = (name: string, expiresAt: Date) => ({
      email: `${MARK}${name}@example.invalid`,
      codeHash: 'x',
      purpose: 'login' as const,
      expiresAt,
    });
    await db.insert(emailCodes).values([
      row('old', new Date(NOW.getTime() - (EMAIL_CODE_RETENTION_DAYS + 1) * DAY)), // 8일 전에 만료 → 지운다
      row('edge', new Date(NOW.getTime() - (EMAIL_CODE_RETENTION_DAYS - 1) * DAY)), // 6일 전에 만료 → 남긴다
      row('fresh', new Date(NOW.getTime() + 10 * 60 * 1000)), // 아직 유효 → 남긴다
    ]);

    const removed = await pruneEmailCodes(db, NOW);
    expect(removed).toBeGreaterThanOrEqual(1);
    expect(await remaining()).toEqual(['edge', 'fresh']);
  });

  it('지울 것이 없으면 0 을 돌려주고 아무것도 건드리지 않는다', async () => {
    expect(await pruneEmailCodes(db, NOW)).toBe(0);
    expect(await remaining()).toEqual(['edge', 'fresh']);
  });
});
