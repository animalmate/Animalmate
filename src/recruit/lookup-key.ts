// 결과 조회 실패 카운터의 식별자 — **조회 대상(이름)** 기준. 순수 모듈(단위 테스트 대상).
//
// 왜 IP 가 아니라 이름인가(2026-07-31, 07-DECISIONS 80):
// 열거 공격은 "특정인의 전화번호를 맞히는" 일이다. 대상 단위로 세면
//  ① IP 를 바꿔 가며 하는 시도까지 한 통에 모여 막힌다(IP 기준보다 강하다).
//  ② 같은 IP 뒤 서로 다른 사람은 서로의 예산을 깎지 않는다 — 발표 직후 한 공인 IP 로
//     수십 명이 몰려도, 남의 오타 때문에 내가 잠기지 않는다.
//
// 왜 원문이 아니라 HMAC 인가: 조회 실패 입력은 곧 **비지원자의 개인정보**일 수 있어
// 그대로 저장하지 않기로 했다(결정 25). 그렇다고 무염 해시를 쓰면 한국 이름은 후보가 적어
// 사전 대입으로 바로 되돌아간다 — 서버 비밀키로 HMAC 해야 저장된 값이 이름을 되돌려주지 않는다.

import { createHmac } from 'node:crypto';

/** 다른 용도의 HMAC 과 값이 겹치지 않게 하는 도메인 구분자(같은 비밀키를 쓰므로 필요하다). */
const DOMAIN = 'recruit-lookup-fail:v1:';

/**
 * 이름 → 실패 카운터 식별자. 같은 이름이면 항상 같은 값, 다른 이름이면 다른 값.
 * 결과에 이름 원문이 남지 않는다.
 *
 * 이름 정규화는 DB 매칭(`name.trim()`)과 같게 맞춘다 — 대조하는 값과 세는 값이 어긋나면
 * 공백 하나로 카운터를 우회할 수 있다.
 */
export function lookupFailKey(name: string, secret: string): string {
  if (!secret) throw new Error('SESSION_SECRET 가 필요합니다(조회 실패 카운터 해시).');
  return createHmac('sha256', secret).update(`${DOMAIN}${name.trim()}`).digest('base64url').slice(0, 32);
}

/** IP+이름 통의 도메인 구분자. 이름 통과 같은 비밀키를 쓰므로 값이 겹치지 않게 따로 둔다. */
const IP_DOMAIN = 'recruit-lookup-fail-ip:v1:';

/**
 * (조회하는 곳, 조회 대상) → 실패 카운터 식별자(2026-10-17, 결정 169).
 *
 * 이름만으로 세면 **남이** 그 이름으로 틀린 번호를 넣어 본인의 조회를 막을 수 있었다(표적 잠금).
 * 조회하는 곳(IP)을 함께 묶으면, 틀린 시도가 깎는 것은 그 곳의 통뿐이다. 이름은 lookupFailKey 와
 * 같게 정규화한다 — 공백 하나로 매번 새 통을 받는 우회를 막는다. IP 와 이름 사이에 줄바꿈을 둬
 * "1.2.3.4"+"5홍길동"과 "1.2.3.45"+"홍길동"이 같은 값이 되지 않게 한다.
 */
export function lookupFailIpKey(name: string, ip: string, secret: string): string {
  if (!secret) throw new Error('SESSION_SECRET 가 필요합니다(조회 실패 카운터 해시).');
  return createHmac('sha256', secret).update(`${IP_DOMAIN}${ip}\n${name.trim()}`).digest('base64url').slice(0, 32);
}

/** 지원자 단위 알림 카운터의 도메인 구분자. */
const APPLICANT_DOMAIN = 'recruit-applicant:v1:';

/**
 * (기수, 이름, 전화) → 지원자 한 명을 가리키는 카운터 식별자. 재제출 알림 상한(`RULES.applicantEmailNotice`)에 쓴다.
 * 정규화는 지원서 매칭(`submitApplicant` — 이름 trim, 전화 숫자만)과 같게 맞춘다. 원문은 남지 않는다.
 */
export function applicantKey(cohortId: string, name: string, phone: string, secret: string): string {
  if (!secret) throw new Error('SESSION_SECRET 가 필요합니다(지원자 카운터 해시).');
  const digits = phone.replace(/[^0-9]/g, '');
  return createHmac('sha256', secret).update(`${APPLICANT_DOMAIN}${cohortId}\n${name.trim()}\n${digits}`).digest('base64url').slice(0, 32);
}
