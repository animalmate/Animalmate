'use client';

import { useEffect, useRef, useState } from 'react';

/**
 * 히어로의 젤리 마크 자리. 3D 젤리(jelly-scene.ts)가 준비되면 이 자리에 부드럽게 나타난다.
 *
 * 정지 그림(mark.webp, 같은 구도)은 **3D 를 못 띄울 때만** 보인다 — WebGL 이 없거나, 데이터 절약 모드이거나,
 * 파일을 못 받았거나, 몇 초가 지나도 3D 가 안 뜨거나, 자바스크립트가 꺼져 있을 때(noscript).
 * 평소에도 그림을 먼저 깔아 두면 새로고침할 때마다 "그림 → 3D"로 바뀌는 게 눈에 띈다.
 * 자리는 바깥에서 준 크기(aspect)로 미리 잡혀 있어 3D 가 나타나도 아래 내용이 밀리지 않는다.
 *
 * ⚠ 이 요소에 `position`(relative 등)을 주지 말 것. 캔버스는 `absolute inset-0` 으로 **히어로 전체**를
 * 덮고 배경까지 그리는데, 이 요소가 위치 기준이 되면 캔버스가 무대 크기로 쪼그라든다.
 * 히어로(`data-jelly-host`)가 위치 기준이다.
 */
type Phase = 'loading' | 'ready' | 'fallback';

/** 이만큼 지나도 3D 가 안 뜨면 그림을 보여 준다(느린 기기·네트워크). */
const FALLBACK_AFTER_MS = 4000;

export function JellyStage({ className = '' }: { className?: string }) {
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [phase, setPhase] = useState<Phase>('loading');

  useEffect(() => {
    const stage = stageRef.current;
    const canvas = canvasRef.current;
    const host = stage?.closest<HTMLElement>('[data-jelly-host]');
    if (!stage || !canvas || !host) return;

    // 데이터 절약 모드면 three(약 170KB)를 받지 않는다. (실험적 API 라 타입에 없다.)
    const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
    if (connection?.saveData) {
      setPhase('fallback');
      return;
    }

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let cancelled = false;
    let dispose: (() => void) | undefined;
    const timer = window.setTimeout(() => {
      if (!cancelled) setPhase((p) => (p === 'loading' ? 'fallback' : p));
    }, FALLBACK_AFTER_MS);

    void (async () => {
      try {
        const [{ createJellyScene }, { parseJellyOutlines }, outlines] = await Promise.all([
          import('./jelly-scene'),
          import('./jelly-mesh'),
          fetch('/landing/jelly-outlines.json').then((r) => {
            if (!r.ok) throw new Error(`jelly-outlines.json ${r.status}`);
            return r.json() as Promise<unknown>;
          }),
        ]);
        if (cancelled) return;
        const scene = createJellyScene({
          canvas,
          host,
          stage,
          outlines: parseJellyOutlines(outlines),
          // 움직임 줄이기: 3D 는 보여 주되 한 장으로 멈춰 둔다.
          animate: !reduced,
          onReady: () => {
            if (!cancelled) setPhase('ready');
          },
          onFail: () => {
            if (!cancelled) setPhase('fallback');
          },
        });
        dispose = scene.dispose;
      } catch (err) {
        // WebGL 이 없거나 파일을 못 받았다 — 그림으로 둔다. 장식이라 사용자에게 알릴 일은 아니다.
        console.warn('[jelly] 3D 를 띄우지 못해 정지 그림을 둡니다:', err);
        if (!cancelled) setPhase('fallback');
      }
    })();

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      dispose?.();
    };
  }, []);

  // 그림은 마우스가 닿지 않게 한다 — 이미지 위에 버튼을 띄우는 브라우저 확장이 있다.
  const imgClass = 'pointer-events-none h-full w-full select-none object-contain';
  return (
    <div ref={stageRef} aria-hidden="true" className={className}>
      {phase === 'fallback' ? (
        <img
          src="/mark.webp"
          alt=""
          width={640}
          height={399}
          decoding="async"
          draggable={false}
          className={imgClass}
        />
      ) : null}
      <noscript>
        <img src="/mark.webp" alt="" width={640} height={399} className={imgClass} />
      </noscript>
      <canvas
        ref={canvasRef}
        className={`pointer-events-none absolute inset-0 -z-10 h-full w-full transition-opacity duration-500 ${
          phase === 'ready' ? 'opacity-100' : 'opacity-0'
        }`}
      />
    </div>
  );
}
