'use client';
// 팝업(모달) — 잠깐 확인하고 닫는 내용에 쓴다. 배경 클릭·Esc·닫기 버튼 셋 다로 닫힌다.
import { useEffect, useRef, type ReactNode } from 'react';
import { Icon } from './icon';
import { SecondaryButton } from './ui';

// 팝업 안에서 Tab 으로 갈 수 있는 요소들. disabled 와 화면에서 빠진 것은 뺀다.
const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function Modal({
  title,
  onClose,
  children,
  // 도움말처럼 읽을거리가 들어가는 팝업은 넓어야 줄이 짧게 끊기지 않는다.
  // xl 은 표(면접 시간표)처럼 가로로 넓은 내용용.
  size = 'md',
  fill = false,
  footer,
  headerExtra,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  /** 2xl 은 **화면 캡처를 읽어야 하는** 팝업용(둘러보기) — 1280px 캡처가 절반으로 줄면 글씨가 안 보인다. */
  size?: 'md' | 'lg' | 'xl' | '2xl';
  /**
   * 내용이 **스스로 높이를 나눠 쓰는** 팝업(둘러보기)용.
   *
   * 기본값(false)은 본문 칸이 스크롤 상자다 — 내용이 길면 아래로 밀리고 스크롤이 생긴다.
   * 그런데 그림과 글이 같이 있는 팝업에서는 그러면 안 된다: 그림이 자기 높이를 먼저 정하면
   * 남는 자리가 얼마든 글이 스크롤 밖으로 밀려난다(2026-08-19, 둘러보기 실측 — 쓸 수 있는
   * 527px 중 그림이 497px 을 가져가 글에 30px 만 남았다).
   *
   * `fill` 을 주면 본문 칸을 **높이가 정해진 상자**로 넘긴다(스크롤 없음). 그러면 안에서
   * `flex-1 min-h-0` 이 "글이 쓰고 남은 자리"를 실제로 계산할 수 있어, 글이 밀려나는 일이
   * 구조적으로 불가능해진다. 팝업 높이도 슬라이드마다 흔들리지 않게 고정으로 잡는다.
   */
  fill?: boolean;
  /**
   * 바닥 줄을 통째로 바꾼다. 안 주면 지금까지처럼 폭 전체 `닫기` 버튼 하나다.
   * 슬라이드(둘러보기)처럼 **닫기 말고 다른 동작이 바닥에 있어야 하는** 팝업에만 쓴다 —
   * 이 자리는 스크롤 밖에 고정돼 있어서, 내용이 길어도 '다음'이 늘 손 닿는 곳에 있다.
   */
  footer?: ReactNode;
  /** 제목 오른쪽(닫기 버튼 왼쪽)에 붙는 것. 쪽수(`3 / 9`) 같은 짧은 표시용. */
  headerExtra?: ReactNode;
}) {
  const panelRef = useRef<HTMLDivElement>(null);

  // onClose 는 호출부에서 인라인 화살표(`onClose={() => setX(null)}`)로 넘어온다 = 렌더마다 새 함수다.
  // 이걸 아래 effect 의 의존성에 두면 **부모가 리렌더될 때마다 정리 → 재실행**이 돌고, 재실행이
  // 초점을 팝업 첫 요소(헤더의 닫기 버튼)로 끌어간다. 그래서 팝업 안 입력창에 한 글자를 칠 때마다
  // 초점이 튀어 더 입력할 수 없었다 — 한글은 조합 중이던 자모가 그대로 확정된다("ㅌ" 만 남는다).
  // 탈퇴 확인창 2곳(`/admin/members`, `/profile`)이 이것 때문에 아예 쓸 수 없었다(2026-07-31).
  // 최신 함수는 ref 로 들고, effect 는 **열릴 때·닫힐 때 한 번씩만** 돈다.
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    // 열기 직전에 어디 있었는지 기억해 두고, 닫을 때 그 자리로 초점을 돌려준다.
    // 이게 없으면 팝업을 닫은 뒤 초점이 <body> 로 떨어져, 키보드 사용자는 페이지 맨 위부터
    // 다시 Tab 을 눌러 내려와야 한다.
    const opener = document.activeElement as HTMLElement | null;

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onCloseRef.current();
        return;
      }
      // 초점 가두기: aria-modal 은 보조기기에만 "뒤는 없는 셈 치라"고 알릴 뿐,
      // 실제 Tab 이동까지 막아 주지는 않는다. 그래서 팝업이 떠 있는데도 Tab 을 누르면
      // 뒤 화면의 버튼으로 초점이 새어 나가, 보이지도 않는 것을 조작하게 된다.
      if (e.key !== 'Tab' || !panelRef.current) return;
      const items = [...panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
        (el) => el.offsetParent !== null || el === document.activeElement
      );
      if (items.length === 0) return;
      const first = items[0]!;
      const last = items[items.length - 1]!;
      // 양 끝에서 넘어가려 하면 반대쪽 끝으로 돌린다(순환).
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };

    window.addEventListener('keydown', onKey);
    // 팝업 뒤 본문이 같이 스크롤되지 않게.
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    // 첫 초점은 팝업 안으로. 입력이 주인공인 팝업은 그 칸에 `data-autofocus` 를 달아 열자마자 칠 수 있게 한다
    // (바깥에서 focus() 를 부르면 개발 모드 StrictMode 가 이 effect 를 다시 돌려 닫기 버튼으로 되돌린다).
    // 내용에 초점 받을 게 없으면 패널 자체가 받는다(tabIndex={-1}).
    const firstInside =
      panelRef.current?.querySelector<HTMLElement>('[data-autofocus]') ??
      panelRef.current?.querySelector<HTMLElement>(FOCUSABLE);
    (firstInside ?? panelRef.current)?.focus();

    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
      opener?.focus?.();
    };
    // 의존성 없음이 의도다 — 위 주석 참고. onClose 는 onCloseRef 로 최신 값을 읽는다.
  }, []);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink-900/45 p-4 backdrop-blur-[2px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose(); // 배경을 눌렀을 때만 닫는다.
      }}
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        // `fill` 은 높이를 **고정**한다(92vh). 내용에 맡기면 슬라이드를 넘길 때마다 팝업이
        // 늘었다 줄었다 해서 눈이 '다음' 버튼을 매번 다시 찾는다. `max-h-full` 은 배경 여백(p-4)
        // 까지 더해 화면 밖으로 나가는 것을 막는 안전선이다.
        className={`flex w-full flex-col overflow-hidden rounded-[20px] bg-white shadow-modal outline-none ${
          fill ? 'h-[92vh] max-h-full' : 'max-h-[85vh]'
        } ${size === '2xl' ? 'max-w-[92rem]' : size === 'xl' ? 'max-w-5xl' : size === 'lg' ? 'max-w-2xl' : 'max-w-lg'}`}
      >
        <div className="flex items-center justify-between gap-2 border-b border-ink-100 px-5 py-3.5">
          <h2 className="text-base font-semibold text-ink-900">{title}</h2>
          <div className="flex shrink-0 items-center gap-2">
            {headerExtra}
            <button
              type="button"
              onClick={onClose}
              aria-label="닫기"
              className="-mr-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-ink-500 transition-colors hover:bg-cream-100 hover:text-ink-900"
            >
              <Icon name="x" size={18} />
            </button>
          </div>
        </div>
        <div className={`min-h-0 flex-1 px-5 py-4 ${fill ? 'flex flex-col overflow-hidden' : 'overflow-y-auto'}`}>
          {children}
        </div>
        <div className="border-t border-ink-100 bg-cream-25/60 px-5 py-3">
          {footer ?? (
            <SecondaryButton type="button" onClick={onClose} className="w-full">
              닫기
            </SecondaryButton>
          )}
        </div>
      </div>
    </div>
  );
}
