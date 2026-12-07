'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';

/**
 * 화면에 들어올 때 아래에서 살짝 떠오르며 나타난다.
 *
 * ── 왜 CSS 스크롤 타임라인이 아니라 IntersectionObserver 인가 ──
 * `animation-timeline: view()` 만으로 만들면 **두 개의 조용한 스위치**가 달린다:
 *   ① `@supports` — 지원하지 않는 브라우저에서는 아무 일도 안 일어난다.
 *   ② `prefers-reduced-motion` — 움직임 줄이기 설정이면 효과가 통째로 꺼진다.
 * 움직임 배려는 끄는 것이 아니라 **줄이는 것**이다: 움직임 줄이기 설정이면 밀려 올라오는 이동만 빼고
 * 서서히 나타나는 것은 둔다(WCAG 2.3.3 이 걱정하는 것은 이동·확대 같은 모션이지 투명도가 아니다).
 *
 * 서버는 **보이는 상태로** 그리고, 스크립트가 도는 것이
 * 확인된 뒤에야 아직 화면 밖인 것만 숨긴다. 이미 화면에 걸린 것은 숨기지 않는다(깜빡임).
 * 움직임 줄이기를 켠 사람에게는 이동만 빼고 서서히 나타나는 것은 남긴다.
 */
export function Reveal({
  children,
  className = '',
  delay = 0,
}: {
  children: ReactNode;
  className?: string;
  /** ms. 나란히 선 카드를 차례로 띄울 때. */
  delay?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    if (el.getBoundingClientRect().top < window.innerHeight * 0.88) return; // 이미 보인다
    setHidden(true);
    const io = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return;
        setHidden(false);
        io.disconnect(); // 한 번 나타난 것은 다시 숨기지 않는다
      },
      { rootMargin: '0px 0px -12% 0px' }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      style={delay ? { transitionDelay: `${delay}ms` } : undefined}
      className={`transition-[opacity,transform] duration-700 ease-out motion-reduce:duration-500 ${
        hidden ? 'translate-y-8 opacity-0 motion-reduce:translate-y-0' : 'translate-y-0 opacity-100'
      } ${className}`}
    >
      {children}
    </div>
  );
}
