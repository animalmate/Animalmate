import { describe, it, expect } from 'vitest';
import { checkNaverToken, isKstMonday, shouldAlert, type TokenHealthDeps } from './token-health';
import type { Db } from '@/db/types';

// audit 기록만 받아 주는 최소한의 가짜 DB. 이 함수가 DB 에 직접 하는 일은 실패했을 때의 audit insert 뿐이다
// (토큰 읽기·갱신·알림은 전부 deps 로 주입한다).
function fakeDb() {
  const audits: unknown[] = [];
  const db = {
    insert: () => ({
      values: async (v: unknown) => {
        audits.push(v);
      },
    }),
  } as unknown as Db;
  return { db, audits };
}

const TUESDAY = new Date('2027-03-02T00:00:00Z'); // KST 화요일 09:00
const MONDAY = new Date('2027-03-01T00:00:00Z'); // KST 월요일 09:00

function deps(over: Partial<TokenHealthDeps>): TokenHealthDeps & { alerts: string[]; refreshCalls: () => number } {
  const alerts: string[] = [];
  let calls = 0;
  const base: TokenHealthDeps = {
    enabled: true,
    previousStatus: async () => 'ok',
    refresh: async () => {
      calls += 1;
    },
    alert: async (reason) => void alerts.push(reason),
    now: TUESDAY,
    sleep: async () => {},
  };
  const merged = { ...base, ...over };
  if (over.refresh) {
    const inner = over.refresh;
    merged.refresh = async () => {
      calls += 1;
      return inner();
    };
  }
  return Object.assign(merged, { alerts, refreshCalls: () => calls });
}

describe('checkNaverToken — 발행이 없는 동안에도 토큰이 살아 있는지 본다', () => {
  it('실게시가 꺼진 환경에서는 네이버를 부르지 않는다', async () => {
    const d = deps({ enabled: false });
    expect(await checkNaverToken(fakeDb().db, d)).toEqual({ checked: false, reason: 'dry_run' });
    expect(d.refreshCalls()).toBe(0);
  });

  it('토큰이 아예 없으면(아직 세팅 전) 점검하지 않는다', async () => {
    const d = deps({ previousStatus: async () => null });
    expect(await checkNaverToken(fakeDb().db, d)).toEqual({ checked: false, reason: 'no_token' });
    expect(d.refreshCalls()).toBe(0);
  });

  it('갱신되면 조용히 끝난다', async () => {
    const d = deps({});
    const { db, audits } = fakeDb();
    expect(await checkNaverToken(db, d)).toEqual({ checked: true, ok: true });
    expect(d.alerts).toEqual([]);
    expect(audits).toEqual([]);
  });

  it('한 번 실패하고 다시 해서 되면 알리지 않는다(네이버 쪽 순간 장애)', async () => {
    let n = 0;
    const d = deps({
      refresh: async () => {
        if (n++ === 0) throw new Error('네이버 토큰 갱신 실패 (status 503)');
      },
    });
    expect(await checkNaverToken(fakeDb().db, d)).toEqual({ checked: true, ok: true });
    expect(d.refreshCalls()).toBe(2);
    expect(d.alerts).toEqual([]);
  });

  it('두 번 다 실패하면 회장단에게 알리고 기록을 남긴다', async () => {
    const d = deps({
      refresh: async () => {
        throw new Error('네이버 토큰 갱신 실패 (status 401)');
      },
    });
    const { db, audits } = fakeDb();
    const r = await checkNaverToken(db, d);
    expect(r).toMatchObject({ checked: true, ok: false, alerted: true });
    expect(r.reason).toContain('401');
    expect(d.refreshCalls()).toBe(2);
    expect(d.alerts).toHaveLength(1);
    expect(audits).toHaveLength(1);
  });

  it('이미 죽어 있던 토큰은 매일 알리지 않는다 — 평일에는 기록만 남긴다', async () => {
    const d = deps({
      previousStatus: async () => 'error',
      refresh: async () => {
        throw new Error('still dead');
      },
      now: TUESDAY,
    });
    const { db, audits } = fakeDb();
    expect(await checkNaverToken(db, d)).toMatchObject({ ok: false, alerted: false });
    expect(d.alerts).toEqual([]);
    expect(audits).toHaveLength(1); // 알리지 않아도 실패 기록은 남는다
  });

  it('계속 죽어 있으면 월요일에 다시 알린다', async () => {
    const d = deps({
      previousStatus: async () => 'error',
      refresh: async () => {
        throw new Error('still dead');
      },
      now: MONDAY,
    });
    expect(await checkNaverToken(fakeDb().db, d)).toMatchObject({ ok: false, alerted: true });
    expect(d.alerts).toHaveLength(1);
  });

  it('알림 발송이 실패해도 점검 결과는 돌려주고, 그 실패도 기록한다', async () => {
    const d = deps({
      refresh: async () => {
        throw new Error('dead');
      },
      alert: async () => {
        throw new Error('SMTP down');
      },
    });
    const { db, audits } = fakeDb();
    expect(await checkNaverToken(db, d)).toMatchObject({ checked: true, ok: false, alerted: false });
    expect(audits).toHaveLength(2); // 알림 실패 + 점검 실패
  });
});

describe('shouldAlert · isKstMonday', () => {
  it('방금까지 멀쩡했다면 요일과 무관하게 알린다', () => {
    expect(shouldAlert('ok', TUESDAY)).toBe(true);
    expect(shouldAlert('ok', MONDAY)).toBe(true);
  });

  it('이미 오류였다면 월요일에만 알린다', () => {
    expect(shouldAlert('error', TUESDAY)).toBe(false);
    expect(shouldAlert('error', MONDAY)).toBe(true);
  });

  it('요일은 KST 로 센다 — UTC 일요일 15시는 KST 월요일 0시다', () => {
    expect(isKstMonday(new Date('2027-02-28T15:00:00Z'))).toBe(true);
    expect(isKstMonday(new Date('2027-02-28T14:59:00Z'))).toBe(false);
  });
});
