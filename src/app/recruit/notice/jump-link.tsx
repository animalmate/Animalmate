'use client';

import type { ReactNode } from 'react';

/**
 * 같은 페이지 아래 섹션으로 내려가는 링크.
 *
 * 진짜 앵커(`href="#…"`)로 둬서 스크립트가 없어도 내려간다. 스크립트가 있으면 부드럽게 내려가고
 * 주소창에 `#…` 을 남기지 않는다(새로고침하면 첫 화면이 아니라 중간에서 열리게 된다).
 * 움직임 줄이기를 켠 사람에게는 바로 내려간다.
 *
 * @param ariaLabel 글자 없이 그림(화살표)만 있을 때 읽어 줄 이름.
 */
export function JumpLink({
  targetId,
  className,
  ariaLabel,
  children,
}: {
  targetId: string;
  className?: string;
  ariaLabel?: string;
  children: ReactNode;
}) {
  return (
    <a
      href={`#${targetId}`}
      aria-label={ariaLabel}
      className={className}
      onClick={(e) => {
        const target = document.getElementById(targetId);
        if (!target) return;
        e.preventDefault();
        const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        target.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth' });
      }}
    >
      {children}
    </a>
  );
}
