import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseJellyOutlines, signedArea } from './jelly-mesh';

// 커밋된 산출물을 그대로 읽는다 — 스크립트를 다시 돌려 파일이 바뀌어도 이 검사가 다시 돈다.
function loadShipped() {
  const file = readFileSync(new URL('../../../../public/landing/jelly-outlines.json', import.meta.url), 'utf-8');
  return parseJellyOutlines(JSON.parse(file));
}

describe('jelly-outlines.json', () => {
  const { bevel, shapes } = loadShipped();

  it('둥근 테두리 폭이 들어 있다', () => {
    expect(bevel).toBeGreaterThan(0.02);
    expect(bevel).toBeLessThan(0.2);
  });

  it('토끼·고양이·강아지 세 윤곽이 이 순서로 들어 있다(런타임 색 순서)', () => {
    expect(shapes.map((s) => s.name)).toEqual(['rabbit', 'cat', 'dog']);
    for (const s of shapes) expect(s.points.length / 2).toBeGreaterThanOrEqual(100);
  });

  // three 의 ExtrudeGeometry 는 방향을 스스로 맞추지만, 앞뒤 면이 뒤집히지 않게 반시계로 고정해 둔다.
  it('윤곽은 반시계 방향이다', () => {
    for (const s of shapes) expect(signedArea(s.points)).toBeGreaterThan(0);
  });

  // 윤곽은 심(침식한 것)이라 bevel 만큼 부풀리면 구도 폭 2(x ∈ [-1, 1])가 된다.
  it('부풀린 크기가 구도 폭 2 에 맞는다', () => {
    const xs = shapes.flatMap((s) => s.points.filter((_, i) => i % 2 === 0));
    expect(Math.min(...xs) - bevel).toBeCloseTo(-1, 1);
    expect(Math.max(...xs) + bevel).toBeCloseTo(1, 1);
  });

  // 매끈해야 한다: 이웃한 세 점이 이루는 꺾임이 작다(잔물결·뾰족한 모서리·시작점 이음매가 없다).
  // 심(침식한 윤곽)은 귀 끝이 실루엣보다 뾰족해지는데, 너무 뾰족하면 three 가 둥글게 감싸지 못하고 귀 끝을
  // 모서리 지게 부풀린다. 이 검사가 그걸 막는다.
  it('윤곽에 급하게 꺾이는 곳이 없다', () => {
    for (const s of shapes) {
      const n = s.points.length / 2;
      let worst = 0;
      for (let i = 0; i < n; i++) {
        const p = (k: number): [number, number] => [
          s.points[((k + n) % n) * 2] ?? 0,
          s.points[((k + n) % n) * 2 + 1] ?? 0,
        ];
        const [ax, ay] = p(i - 1);
        const [bx, by] = p(i);
        const [cx, cy] = p(i + 1);
        const a1 = Math.atan2(by - ay, bx - ax);
        const a2 = Math.atan2(cy - by, cx - bx);
        const turn = Math.abs(Math.atan2(Math.sin(a2 - a1), Math.cos(a2 - a1)));
        worst = Math.max(worst, turn);
      }
      expect(worst).toBeLessThan(0.6); // 점 하나에서 35° 넘게 꺾이지 않는다
    }
  });

  // 원본 그림의 앞뒤: 고양이가 맨 앞, 토끼가 맨 뒤.
  it('고양이가 토끼·강아지보다 카메라 쪽에 있다', () => {
    const [rabbit, cat, dog] = shapes;
    if (!rabbit || !cat || !dog) throw new Error('도형이 모자란다');
    expect(cat.z).toBeGreaterThan(rabbit.z);
    expect(cat.z).toBeGreaterThan(dog.z);
  });
});

describe('parseJellyOutlines', () => {
  it('형식이 다른 데이터는 거부한다', () => {
    expect(() => parseJellyOutlines({ version: 2, shapes: [] })).toThrow();
    expect(() => parseJellyOutlines({ version: 3, shapes: [] })).toThrow(); // bevel 없음
    expect(() =>
      parseJellyOutlines({ version: 3, bevel: 0.08, shapes: [{ name: 'x', z: 0, points: [0, 1] }] })
    ).toThrow();
  });
});
