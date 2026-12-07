'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { Icon } from './icon';
import { CAFE_VOLUNTEER_BOARD, isMobileUserAgent } from '@/boards/cafe-url';
import { INSTAGRAM_URL } from '@/org/channels';

/**
 * 공개 화면(모집 공고 · ABOUT · CONTACT) 공통 상단 메뉴.
 *
 * 로그인 없이 들어오는 사람이 보는 **동아리 표면 전체**를 잇는다. 콘솔 내비(console-nav)와 달리
 * 랜딩 페이지 방식이다 — 메뉴를 누르면 **각자의 화면으로 이동한다**(같은 페이지 안 앵커가 아니다).
 *
 * 활동 사진만 드롭다운인 이유: 우리가 사진을 다시 호스팅하지 않고, 봉사 기록과 행사 기록이
 * 서로 다른 곳(네이버 카페 / 인스타그램)에 쌓여 있어 한 링크로 묶을 수 없다.
 */

/** 공개 화면의 첫 문. 로고를 누르면 여기로 돌아온다. */
export const PUBLIC_HOME = '/recruit/notice';

const PAGE_LINKS = [
  { href: '/about', label: 'ABOUT' },
  { href: '/contact', label: 'CONTACT' },
];

/**
 * 봉사 기록만 기기에 따라 주소가 갈린다(카페 PC 경로는 휴대폰에서도 PC 화면으로 뜬다 —
 * `CAFE_VOLUNTEER_BOARD` 주석). 인스타그램은 자기가 알아서 기기에 맞춰 준다.
 */
const photoLinks = (mobile: boolean) => [
  {
    href: mobile ? CAFE_VOLUNTEER_BOARD.mobile : CAFE_VOLUNTEER_BOARD.pc,
    label: '봉사 기록',
    hint: '네이버 카페',
  },
  { href: INSTAGRAM_URL, label: '행사 기록', hint: '인스타그램' },
];

// whitespace-nowrap: 320px 폰에서 "활동 사진"이 두 줄로 접혔다. 좁은 화면은 좌우 여백을 줄여 한 줄에 넣는다.
// 마우스를 올렸을 때의 바탕색은 여기 넣지 않는다 — 메뉴 바탕보다 한 단계 진해야 보이는데, 메뉴 바탕이
// 화면마다 다르다(PublicNav 의 sticky 참고).
const linkBase =
  'flex min-h-tap items-center gap-1 whitespace-nowrap rounded-xl px-2 py-2 text-[13px] font-bold tracking-wide no-underline transition-colors hover:text-ink-900 hover:no-underline min-[380px]:px-2.5 sm:px-3 sm:text-sm';
// 현재 화면은 색을 채우지 않고 밑줄로 표시한다 — 알약 배경을 깔면 세 칸 중 하나만 도드라져
// 나머지가 비활성처럼 보인다(콘솔 내비에서 같은 이유로 테두리 방식을 쓴다).
const linkIdle = (hover: string) => `${linkBase} ${hover} text-ink-700`;
const linkActive = (hover: string) =>
  `${linkBase} ${hover} text-ink-900 underline decoration-coral-500 decoration-2 underline-offset-[6px]`;

/**
 * "활동 사진" 드롭다운(봉사 기록 = 카페, 행사 기록 = 인스타). 상단 메뉴, 모집 공고 바닥글, 모집 공고의
 * "우리가 하는 일" 아래 "더 자세히 보기"가 함께 쓴다 — 링크가 한 곳에서 바뀌게.
 *
 * @param up 메뉴를 **위로** 펼친다 — 페이지 맨 아래(바닥글)에서 아래로 펼치면 화면 밖으로 나간다.
 * @param center 메뉴를 버튼 가운데 아래에 둔다(가운데 정렬된 버튼 밑). 기본은 오른쪽 끝 맞춤.
 * @param buttonClassName 버튼 모양. 기본은 상단 메뉴의 다른 링크와 같다.
 * @param label 버튼 글자. 기본 "활동 사진". 펼친 항목 이름은 어디서나 "봉사 기록·행사 기록"으로 같다.
 * @param icon 버튼 글자 앞에 붙일 것(아이콘 등).
 */
export function PhotosMenu({
  up = false,
  center = false,
  buttonClassName = linkIdle('hover:bg-cream-100'),
  label = '활동 사진',
  icon,
}: {
  up?: boolean;
  center?: boolean;
  buttonClassName?: string;
  label?: string;
  icon?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  /**
   * 기기 판정은 **그리고 나서** 한다. 서버에는 navigator 가 없으니 첫 렌더는 무조건 PC 주소이고,
   * 브라우저에서 한 번 더 그리며 휴대폰이면 모바일 주소로 바꾼다. 처음부터 판정하려 들면
   * 서버가 그린 HTML 과 어긋나 hydration 이 깨진다(그러면 이 메뉴의 JS 가 통째로 죽는다).
   * 클릭 시점이 아니라 마운트 시점에 바꾸는 이유: 길게 눌러 '주소 복사'를 해도 맞는 주소가 나온다.
   */
  const [mobile, setMobile] = useState(false);
  useEffect(() => {
    setMobile(isMobileUserAgent(navigator.userAgent));
  }, []);

  // 바깥을 누르거나 Esc 를 누르면 닫는다. 드롭다운을 열어 둔 채로 페이지를 스크롤하면
  // 메뉴만 화면에 떠 있어 무엇에 딸린 메뉴인지 알 수 없다.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  // 위로 펼칠 때는 화살표도 반대로 — 열면 아래를 본다.
  const turned = up ? !open : open;
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => setOpen((v) => !v)}
        className={buttonClassName}
      >
        {icon}
        {label}
        <Icon name="chevronDown" size={14} className={`transition-transform ${turned ? 'rotate-180' : ''}`} />
      </button>

      {open ? (
        <div
          role="menu"
          className={`absolute z-50 w-52 overflow-hidden rounded-2xl border border-cream-200 bg-white p-1.5 text-left shadow-raised ${
            up ? 'bottom-full mb-1' : 'top-full mt-1'
          } ${center ? 'left-1/2 -translate-x-1/2' : 'right-0'}`}
        >
          {photoLinks(mobile).map((l) => (
            <a
              key={l.label}
              role="menuitem"
              href={l.href}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => setOpen(false)}
              className="flex min-h-tap items-center justify-between gap-2 rounded-xl px-3 py-2 text-sm font-semibold text-ink-700 no-underline transition-colors hover:bg-cream-100 hover:text-ink-900 hover:no-underline"
            >
              <span>
                {l.label}
                <span className="ml-1.5 text-[12px] font-medium text-ink-400">{l.hint}</span>
              </span>
              <Icon name="external" size={14} className="text-ink-400" />
            </a>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/**
 * @param wide 모집 공고(랜딩)처럼 본문이 넓은 화면. 로고·메뉴 폭을 본문(max-w-6xl)에 맞춘다 —
 *   좁은 내비를 넓은 본문 위에 얹으면 로고가 본문 왼쪽 끝보다 한참 안쪽에 떠 보인다.
 * @param sticky 스크롤해도 화면 위에 붙어 있을지. 모집 공고(랜딩)는 false — 내리면 사라지고, 같은 메뉴를 바닥글에 둔다.
 *   false 일 때는 바로 아래 히어로의 맨 위 색(cream-100)을 바탕으로 깔고 경계선도 두지 않아 히어로와
 *   한 면으로 잇는다 — 밝은 띠(cream-25)를 따로 깔면 메뉴만 떨어져 나온 흰 판처럼 보인다.
 */
export function PublicNav({ wide = false, sticky = true }: { wide?: boolean; sticky?: boolean } = {}) {
  const pathname = usePathname();
  const hover = sticky ? 'hover:bg-cream-100' : 'hover:bg-cream-200';

  return (
    <nav
      aria-label="동아리 소개"
      className={`z-40 ${
        sticky ? 'sticky top-0 border-b border-cream-200 bg-cream-25/90 backdrop-blur' : 'relative bg-cream-100'
      }`}
    >
      {/* 폭·좌우 여백을 아래 본문과 맞춘다 — 어긋나면 로고가 본문 밖으로 튀어나온다. */}
      <div
        className={`mx-auto flex h-14 items-center justify-between gap-2 px-4 sm:h-16 ${
          wide ? 'max-w-6xl sm:px-6' : 'max-w-2xl'
        }`}
      >
        <a
          href={PUBLIC_HOME}
          className="flex min-h-tap shrink-0 items-center gap-2 rounded-xl px-1 no-underline hover:no-underline"
        >
          <img src="/logo.png" alt="" className="h-8 w-8 rounded-full" />
          {/* 좁은 화면에서는 로고만 남긴다 — 이름까지 두면 메뉴 3개가 접힌다(360px 기준).
              지우지 않고 sr-only 로 두는 이유: 로고 alt 가 비어 있어 이걸 숨기면 이 링크에
              읽어 줄 이름이 하나도 남지 않는다. */}
          <span className="sr-only text-[15px] font-bold text-ink-900 sm:not-sr-only">
            애니멀메이트
          </span>
        </a>

        <div className="flex items-center gap-0.5 sm:gap-1">
          {PAGE_LINKS.map((l) => {
            const active = pathname === l.href;
            return (
              <a
                key={l.href}
                href={l.href}
                aria-current={active ? 'page' : undefined}
                className={active ? linkActive(hover) : linkIdle(hover)}
              >
                {l.label}
              </a>
            );
          })}
          <PhotosMenu buttonClassName={linkIdle(hover)} />
        </div>
      </div>
    </nav>
  );
}
