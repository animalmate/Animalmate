import { describe, it, expect } from 'vitest';
import { isNewSupabaseKey, supabaseAuthHeaders } from './supabase-headers';

// 실제 키가 아니다 — 모양만 같은 가짜 값이다(규칙: 시크릿을 테스트에 넣지 않는다).
const NEW_SECRET = 'sb_secret_FAKEFAKEFAKEFAKEFAKEFAKEFAKE';
const NEW_PUBLISHABLE = 'sb_publishable_FAKEFAKEFAKEFAKEFAKEFAKEFAKE';
const LEGACY_JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoiYW5vbiJ9.fake-signature';

describe('supabaseAuthHeaders', () => {
  it('새 키는 apikey 헤더에만 싣는다 — Authorization 에 실으면 JWT 로 읽으려는 쪽에서 실패한다', () => {
    expect(supabaseAuthHeaders(NEW_SECRET)).toEqual({ apikey: NEW_SECRET });
    expect(supabaseAuthHeaders(NEW_PUBLISHABLE)).toEqual({ apikey: NEW_PUBLISHABLE });
    expect(supabaseAuthHeaders(NEW_SECRET)).not.toHaveProperty('Authorization');
  });

  it('옛 키(JWT)는 예전처럼 양쪽에 싣는다 — 전환 중에도 동작해야 한다', () => {
    expect(supabaseAuthHeaders(LEGACY_JWT)).toEqual({ apikey: LEGACY_JWT, Authorization: `Bearer ${LEGACY_JWT}` });
  });

  it('isNewSupabaseKey 는 접두사로 가른다', () => {
    expect(isNewSupabaseKey(NEW_SECRET)).toBe(true);
    expect(isNewSupabaseKey(NEW_PUBLISHABLE)).toBe(true);
    expect(isNewSupabaseKey(LEGACY_JWT)).toBe(false);
    expect(isNewSupabaseKey('')).toBe(false);
  });
});
