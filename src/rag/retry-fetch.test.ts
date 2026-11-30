import { describe, it, expect } from 'vitest';
import { fetchWithRetry, isTransientStatus, RETRY_DELAYS_MS } from './retry-fetch';

/** 차례대로 정해진 결과를 내는 가짜 fetch. 숫자는 그 상태 코드의 응답, Error 는 네트워크 오류. */
function fakeFetch(script: (number | Error)[]) {
  let calls = 0;
  const fn = (async () => {
    const step = script[Math.min(calls, script.length - 1)]!;
    calls += 1;
    if (step instanceof Error) throw step;
    return new Response(JSON.stringify({ status: step }), { status: step });
  }) as unknown as typeof fetch;
  return { fn, calls: () => calls };
}

function recorder() {
  const slept: number[] = [];
  return { slept, sleep: async (ms: number) => void slept.push(ms) };
}

describe('fetchWithRetry — 일시 오류에만 다시 건다(규칙 #5)', () => {
  it('바로 성공하면 한 번만 부르고 쉬지 않는다', async () => {
    const f = fakeFetch([200]);
    const r = recorder();
    const res = await fetchWithRetry('u', {}, { fetch: f.fn, sleep: r.sleep });
    expect(res.status).toBe(200);
    expect(f.calls()).toBe(1);
    expect(r.slept).toEqual([]);
  });

  it('503 뒤에 성공하면 한 번 쉬고 성공을 돌려준다', async () => {
    const f = fakeFetch([503, 200]);
    const r = recorder();
    const res = await fetchWithRetry('u', {}, { fetch: f.fn, sleep: r.sleep });
    expect(res.status).toBe(200);
    expect(f.calls()).toBe(2);
    expect(r.slept).toEqual([RETRY_DELAYS_MS[0]]);
  });

  it('재시도는 최대 2회다 — 세 번째도 실패하면 그 응답을 그대로 돌려준다', async () => {
    const f = fakeFetch([503, 503, 503, 200]);
    const r = recorder();
    const res = await fetchWithRetry('u', {}, { fetch: f.fn, sleep: r.sleep });
    expect(res.status).toBe(503); // 네 번째(200)까지 가지 않는다
    expect(f.calls()).toBe(3);
    expect(r.slept).toEqual([...RETRY_DELAYS_MS]);
    // 호출부가 오류 메시지를 읽을 수 있어야 한다 — 마지막 응답의 본문은 닫지 않는다.
    await expect(res.json()).resolves.toEqual({ status: 503 });
  });

  it('대기는 뒤로 갈수록 길어진다(지수 백오프)', () => {
    expect(RETRY_DELAYS_MS.length).toBe(2);
    expect(RETRY_DELAYS_MS[1]).toBeGreaterThan(RETRY_DELAYS_MS[0]);
  });

  it('429 도 다시 건다', async () => {
    const f = fakeFetch([429, 200]);
    const res = await fetchWithRetry('u', {}, { fetch: f.fn, sleep: recorder().sleep });
    expect(res.status).toBe(200);
    expect(f.calls()).toBe(2);
  });

  it.each([400, 401, 403, 404])('%i 은 다시 걸지 않는다 — 같은 요청은 같은 답을 받는다', async (status) => {
    const f = fakeFetch([status, 200]);
    const r = recorder();
    const res = await fetchWithRetry('u', {}, { fetch: f.fn, sleep: r.sleep });
    expect(res.status).toBe(status);
    expect(f.calls()).toBe(1);
    expect(r.slept).toEqual([]);
  });

  it('네트워크 오류 뒤에 성공하면 성공을 돌려준다', async () => {
    const f = fakeFetch([new TypeError('fetch failed'), 200]);
    const res = await fetchWithRetry('u', {}, { fetch: f.fn, sleep: recorder().sleep });
    expect(res.status).toBe(200);
    expect(f.calls()).toBe(2);
  });

  it('네트워크 오류가 끝까지 이어지면 삼키지 않고 던진다', async () => {
    const f = fakeFetch([new TypeError('fetch failed')]);
    await expect(fetchWithRetry('u', {}, { fetch: f.fn, sleep: recorder().sleep })).rejects.toThrow('fetch failed');
    expect(f.calls()).toBe(3);
  });

  describe('시도별 타임아웃', () => {
    /** 정해진 횟수만큼은 응답 없이 매달리다가(신호가 터질 때만 끝난다) 그 뒤로는 200 을 준다. */
    function hangingFetch(hangs: number) {
      let calls = 0;
      const fn = ((_: string, init?: RequestInit) => {
        calls += 1;
        if (calls > hangs) return Promise.resolve(new Response('{}', { status: 200 }));
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(init.signal!.reason), { once: true });
        });
      }) as unknown as typeof fetch;
      return { fn, calls: () => calls };
    }

    it('응답 없이 매달린 시도는 끊고 다시 건다', async () => {
      const f = hangingFetch(1);
      const res = await fetchWithRetry('u', {}, { fetch: f.fn, sleep: recorder().sleep, timeoutMs: 20 });
      expect(res.status).toBe(200);
      expect(f.calls()).toBe(2);
    });

    it('끝까지 매달리면 세 번 만에 타임아웃 오류를 던진다 — 한없이 기다리지 않는다', async () => {
      const f = hangingFetch(99);
      await expect(fetchWithRetry('u', {}, { fetch: f.fn, sleep: recorder().sleep, timeoutMs: 20 })).rejects.toMatchObject({
        name: 'TimeoutError',
      });
      expect(f.calls()).toBe(3);
    });

    it('timeoutMs 를 주지 않으면 신호를 붙이지 않는다(기존 동작)', async () => {
      let seen: AbortSignal | null | undefined = null;
      const fn = (async (_: string, init?: RequestInit) => {
        seen = init?.signal;
        return new Response('{}', { status: 200 });
      }) as unknown as typeof fetch;
      await fetchWithRetry('u', {}, { fetch: fn });
      expect(seen).toBeUndefined();
    });
  });

  it('isTransientStatus: 429 와 5xx 만 일시 오류로 본다', () => {
    expect([429, 500, 502, 503, 504].every(isTransientStatus)).toBe(true);
    expect([200, 204, 400, 401, 403, 404, 422].some(isTransientStatus)).toBe(false);
  });
});
