'use client';

import { useEffect, useRef } from 'react';

/**
 * 스크롤을 내리는 만큼 글자가 한 자씩 차오르는 제목(소개 섹션).
 *
 * - **서버는 다 찬 상태로 그린다.** 스크립트가 돈다는 것이 확인된 뒤에야 흐리게 만든다 —
 *   스크립트가 죽으면 제목이 흐린 채로 남는 일이 없다(reveal.tsx 와 같은 원칙).
 * - 움직임 줄이기를 켠 사람에게는 효과 없이 처음부터 다 찬 제목을 보여 준다.
 * - 화면 읽기 프로그램은 글자 조각이 아니라 제목 한 줄을 읽는다(aria-label + 조각은 aria-hidden).
 * - 매 프레임 React 상태를 바꾸지 않는다. 스크롤마다 글자 수십 개를 다시 렌더하면 버벅인다 —
 *   조각의 opacity 만 직접 바꾼다.
 */
export function FillText({
  lines,
  className = '',
  dim = 0.3,
}: {
  /** 줄마다 한 문자열. 줄바꿈 자리를 글쓴이가 정한다(한국어는 아무 데서나 접히면 어색하다). */
  lines: string[];
  className?: string;
  /** 아직 안 찬 글자의 불투명도. */
  dim?: number;
}) {
  const ref = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const chars = Array.from(el.querySelectorAll<HTMLElement>('[data-ch]'));
    if (chars.length === 0) return;

    let raf = 0;
    const update = () => {
      raf = 0;
      const rect = el.getBoundingClientRect();
      const vh = window.innerHeight;
      // 제목 윗변이 화면 아래 85% 에 닿으면 차기 시작해 화면 35% 에 오면 다 찬다.
      const progress = Math.min(1, Math.max(0, (vh * 0.85 - rect.top) / (vh * 0.5)));
      const filled = progress * chars.length;
      chars.forEach((c, i) => {
        const v = Math.min(1, Math.max(0, filled - i));
        c.style.opacity = String(dim + (1 - dim) * v);
      });
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      chars.forEach((c) => (c.style.opacity = ''));
    };
  }, [dim]);

  return (
    <h2 ref={ref} aria-label={lines.join(' ')} className={className}>
      {lines.map((line, li) => (
        <span key={li} aria-hidden="true" className="block">
          {Array.from(line).map((ch, ci) => (
            <span key={ci} data-ch="" className="transition-opacity duration-150">
              {ch}
            </span>
          ))}
        </span>
      ))}
    </h2>
  );
}
