import { describe, it, expect } from 'vitest';
import { describeError, loggableError } from './error-text';

/** drizzle-orm 0.45 가 실제로 던지는 모양(2026-12-01 테스트 DB 실측)을 흉내 낸다. */
function queryError(query: string, params: unknown[], cause?: unknown): Error {
  const e = new Error(`Failed query: ${query}\nparams: ${params.join(',')}`);
  return Object.assign(e, { query, params, cause });
}

const PII = ['hong@example.com', '홍길동', '010-1234-5678'];
const INSERT = 'insert into "users" ("id", "email", "name", "phone") values (default, $1, $2, $3)';

describe('describeError — 기록에 실어도 되는 설명', () => {
  it('DB 오류면 파라미터 값을 싣지 않는다', () => {
    const cause = Object.assign(new Error('duplicate key value violates unique constraint "users_email_unique"'), {
      code: '23505',
      detail: 'Key (email)=(hong@example.com) already exists.',
    });
    const text = describeError(queryError(INSERT, PII, cause));
    for (const v of PII) expect(text).not.toContain(v);
    // 값이 든 detail 도 싣지 않는다.
    expect(text).not.toContain('already exists');
  });

  it('DB 오류면 원인(오류문·코드)과 어느 쿼리였는지는 남긴다', () => {
    const cause = Object.assign(new Error('duplicate key value violates unique constraint "users_email_unique"'), { code: '23505' });
    const text = describeError(queryError(INSERT, PII, cause));
    expect(text).toContain('[23505]');
    expect(text).toContain('users_email_unique');
    expect(text).toContain('insert into "users"');
  });

  it('긴 SQL 은 잘라서 한 줄로 남긴다', () => {
    const long = `select ${Array.from({ length: 80 }, (_, i) => `"col_${i}"`).join(',\n ')} from "t" where "id" = $1`;
    const text = describeError(queryError(long, ['x'], new Error('boom')));
    expect(text).not.toContain('\n');
    expect(text.endsWith('…')).toBe(true);
    expect(text.length).toBeLessThan(260);
  });

  it('원인이 없어도 죽지 않는다', () => {
    expect(describeError(queryError('select 1', []))).toContain('원인 미상');
  });

  it('평범한 오류는 message 그대로다', () => {
    expect(describeError(new Error('네이버 토큰 갱신 실패 (status 401)'))).toBe('네이버 토큰 갱신 실패 (status 401)');
    expect(describeError('문자열 오류')).toBe('문자열 오류');
    expect(describeError(null)).toBe('null');
  });
});

describe('loggableError — console.error 에 넘길 것', () => {
  it('DB 오류는 값이 빠진 새 오류로 바꾼다(원본을 넘기면 런타임이 params 까지 펼쳐 찍는다)', () => {
    const original = queryError(INSERT, PII, Object.assign(new Error('boom'), { detail: 'Key (email)=(hong@example.com)' }));
    const out = loggableError(original) as Error & { params?: unknown; cause?: unknown };
    expect(out).not.toBe(original);
    expect(out.params).toBeUndefined();
    expect(out.cause).toBeUndefined();
    const printed = `${out.name} ${out.message} ${out.stack}`;
    for (const v of PII) expect(printed).not.toContain(v);
  });

  it('스택은 호출 위치만 남긴다 — 첫 줄(값이 든 원래 메시지)은 버린다', () => {
    const out = loggableError(queryError(INSERT, PII, new Error('boom'))) as Error;
    expect(out.stack).toContain('DbError: DB 오류');
    expect(out.stack).not.toContain('Failed query');
    expect(out.stack).not.toContain('params:');
  });

  it('그 밖의 오류는 원본 그대로 돌려준다', () => {
    const e = new Error('boom');
    expect(loggableError(e)).toBe(e);
    expect(loggableError('x')).toBe('x');
  });
});
