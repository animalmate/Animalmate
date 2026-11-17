import { describe, it, expect } from 'vitest';
import {
  WALK_STEPS,
  shotPath,
  autoShotFile,
} from './reservation-walkthrough';

describe('예약 흐름 둘러보기 — 단계 목록', () => {
  it('키가 겹치지 않는다(캡처 파일 이름이 키라서 겹치면 한 장이 다른 장을 덮어쓴다)', () => {
    const keys = WALK_STEPS.map((s) => s.key);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('키는 파일 이름으로 쓸 수 있는 모양이다', () => {
    for (const s of WALK_STEPS) expect(s.key).toMatch(/^[a-z][a-z0-9-]*$/);
  });

  it('그림이 하나도 없는 단계는 그 자리에 넣을 안내를 가지고 있다', () => {
    for (const s of WALK_STEPS) {
      const none = !s.shots.pc && !s.shots.mobile;
      if (none) expect(s.pending, `${s.key} 에 pending 이 없다`).toBeTruthy();
    }
  });

  it('모든 단계가 PC·휴대폰 두 장을 가진다 — 한쪽만 있으면 다른 기기를 쓰는 사람이 막힌다', () => {
    for (const s of WALK_STEPS) {
      expect(s.shots.pc, `${s.key} 에 PC 캡처가 없다`).toBeTruthy();
      expect(s.shots.mobile, `${s.key} 에 휴대폰 캡처가 없다`).toBeTruthy();
    }
  });

  it('전 과정이 예약 큐에서 시작해 카카오톡 예약으로 끝난다', () => {
    expect(WALK_STEPS[0]!.key).toBe('queue');
    expect(WALK_STEPS[WALK_STEPS.length - 1]!.key).toBe('kakao-send');
  });

  it('캡처 경로는 public 아래 한 곳으로 모인다', () => {
    expect(shotPath('queue.pc.png')).toBe('/help/reservations/queue.pc.png');
    expect(autoShotFile('queue', 'mobile')).toBe('queue.mobile.png');
  });

  it('자동 캡처 단계의 파일 이름은 캡처 스크립트 규칙과 같다', () => {
    // 카카오톡 두 장만 사람이 찍어 준 것이라 규칙 밖이다(앱 화면이라 자동으로 못 찍는다).
    for (const s of WALK_STEPS.filter((x) => !x.key.startsWith('kakao-o') && !x.key.startsWith('kakao-s'))) {
      expect(s.shots.pc).toBe(autoShotFile(s.key, 'pc'));
      expect(s.shots.mobile).toBe(autoShotFile(s.key, 'mobile'));
    }
  });
});
