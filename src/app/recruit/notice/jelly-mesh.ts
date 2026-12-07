/**
 * 히어로 3D 젤리 윤곽(public/landing/jelly-outlines.json) 해석.
 *
 * 파일은 scripts/build-jelly-mesh.py 가 원본 젤리 마크에서 세 동물의 윤곽을 따 잔물결을 지워 만든다.
 * 입체는 런타임이 이 윤곽을 밀어내고 테두리를 둥글게 깎아 만든다(jelly-scene.ts) — 레퍼런스의 유리 `<>` 처럼
 * 매끈한 곡선에서 나온 면이라 표면·테두리에 굴곡이 없다.
 *
 * three 를 import 하지 않는다 — node 단위 테스트로 검증할 수 있다.
 */

export interface JellyOutline {
  name: string;
  /** 앞뒤 위치(카메라 쪽이 +). */
  z: number;
  /**
   * 반시계 방향 닫힌 윤곽 [x0, y0, x1, y1, …]. 구도 좌표(폭 2, 위가 +). 마지막 점은 첫 점과 다르다.
   * 실루엣을 bevel 만큼 **침식한 심**이다 — 런타임이 bevel 만큼 둥글게 부풀려 원래 크기가 된다.
   */
  points: number[];
}

export interface JellyOutlines {
  /** 둥근 테두리 폭(구도 단위). ExtrudeGeometry 의 bevelSize. */
  bevel: number;
  shapes: JellyOutline[];
}

function isOutline(v: unknown): v is JellyOutline {
  if (typeof v !== 'object' || v === null) return false;
  const o = v as Record<string, unknown>;
  return (
    typeof o.name === 'string' &&
    typeof o.z === 'number' &&
    Array.isArray(o.points) &&
    o.points.length >= 6 &&
    o.points.length % 2 === 0 &&
    o.points.every((n) => typeof n === 'number' && Number.isFinite(n))
  );
}

export function parseJellyOutlines(json: unknown): JellyOutlines {
  const data = json as { version?: unknown; bevel?: unknown; shapes?: unknown };
  if (
    data?.version !== 3 ||
    typeof data.bevel !== 'number' ||
    !(data.bevel > 0) ||
    !Array.isArray(data.shapes) ||
    !data.shapes.every(isOutline)
  ) {
    throw new Error('jelly-outlines.json 형식이 아니다');
  }
  return { bevel: data.bevel, shapes: data.shapes };
}

/** 윤곽의 부호 있는 넓이(반시계면 +). */
export function signedArea(points: number[]): number {
  let a = 0;
  const n = points.length / 2;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    a += (points[i * 2] ?? 0) * (points[j * 2 + 1] ?? 0) - (points[j * 2] ?? 0) * (points[i * 2 + 1] ?? 0);
  }
  return a / 2;
}
