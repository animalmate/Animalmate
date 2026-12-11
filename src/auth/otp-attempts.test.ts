import { describe, expect, it } from 'vitest';
import { otpAddressTag } from './otp-attempts';

describe('otpAddressTag — 감사 로그의 주소 표식', () => {
  const SECRET = 'unit-test-secret';

  it('같은 주소면 같고, 다른 주소면 다르다', () => {
    expect(otpAddressTag('a@example.invalid', SECRET)).toBe(otpAddressTag('a@example.invalid', SECRET));
    expect(otpAddressTag('a@example.invalid', SECRET)).not.toBe(otpAddressTag('b@example.invalid', SECRET));
  });

  it('주소 원문이 남지 않고, 비밀키가 다르면 값도 다르다', () => {
    const tag = otpAddressTag('victim@example.invalid', SECRET);
    expect(tag).toMatch(/^[0-9a-f]{12}$/);
    expect(tag).not.toContain('victim');
    expect(otpAddressTag('victim@example.invalid', 'other-secret')).not.toBe(tag);
  });
});
