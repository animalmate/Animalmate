import type { CSSProperties } from 'react';
import type { Metadata } from 'next';
import { Jua } from 'next/font/google';
import { getCohortById, getPublicNoticeCohort } from '@/recruit/cohorts';
import { Icon } from '@/components/icon';
import { ctaSecondary } from '@/components/ui';
import { PhotosMenu, PublicNav } from '@/components/public-nav';
import { ACTIVITY_PHOTOS } from '@/app/about/photos';
import { ApplyButton } from './apply-button';
import { FillText } from './fill-text';
import { JellyStage } from './jelly-stage';
import { JumpLink } from './jump-link';
import { Reveal } from './reveal';

export const dynamic = 'force-dynamic';

/**
 * 제목용 글꼴 — 주아체(Jua, OFL). 제목·딱지·카드 제목에만 쓰고, 긴 공고 본문은 Pretendard 그대로 둔다.
 * next/font 가 빌드 때 받아 우리 도메인에서 내주므로 CSP 의 font-src 를 넓히지 않아도 된다.
 * 굵기가 400 하나뿐이라 font-bold 를 붙이면 가짜 굵기가 칠해진다 — 이 글꼴 자리엔 굵기를 주지 말 것.
 * preload 를 끈 이유: 한글은 글자 범위별로 수십 조각이라 미리 받을 "한 벌"이 없다(쓰는 조각만 받는다).
 */
const jua = Jua({ weight: '400', display: 'swap', preload: false });
const display = `${jua.className} font-normal`;

// 공개 모집 공고에서 지원자에게 보여도 되는 필드만 추린다.
// (합격 축하 멘트·면접 장소 프리셋 같은 내부 값은 여기로 넘어오지 않는다.)
async function loadNotice(cohortId?: string) {
  // 기수를 지정하지 않으면 **본문이 채워진 최신 기수**를 본다(getPublicNoticeCohort 주석).
  // 그냥 최신 기수를 집으면 다음 기수를 만드는 순간 진행 중이던 공고가 내려간다.
  const cohort = cohortId ? await getCohortById(cohortId) : await getPublicNoticeCohort();
  if (!cohort) return null;
  return {
    label: cohort.label,
    noticeContent: cohort.noticeContent,
    noticeImages: cohort.noticeImages ?? [],
    isClosed: cohort.isClosed || cohort.archivedStats !== null,
  };
}

export async function generateMetadata(): Promise<Metadata> {
  const notice = await loadNotice();
  return {
    title: notice
      ? `${notice.label} 신입 부원 모집 | 애니멀메이트`
      : '신입 부원 모집 | 애니멀메이트',
    description: '유기동물 봉사 동아리 애니멀메이트가 함께할 신입 부원을 모집합니다.',
  };
}

/**
 * 모집 공고 = 공개 화면의 첫 문(랜딩 페이지).
 *
 *   히어로(3D 젤리 + 지원) → 소개 → 우리가 하는 일 → 모집 안내 → 지원(두 번째 버튼) → 바닥글
 *
 * - **기수마다 바뀌는 내용은 코드에 쓰지 않는다.** 기수 이름·포스터·본문은 관리자 화면(notice-edit)이
 *   고치는 DB 값뿐이다. 이 화면은 손대지 않고 여러 기수를 넘겨야 한다.
 * - 더 많은 활동 사진은 카페·인스타에 쌓이고 "활동 사진" 메뉴가 거기로 보낸다. 카페 글을 읽어 와
 *   띄우는 것은 규칙 #1 위반이라 할 수 없다.
 */
export default async function PublicRecruitNoticePage() {
  const notice = await loadNotice();

  return (
    <main className="min-h-screen font-sans">
      {/* 커서 따라다니는 강아지(CursorDog)는 두지 않는다 — 3D 젤리가 이미 포인터에 반응한다.
          상단 메뉴는 화면에 붙어 따라오지 않으므로 같은 메뉴를 바닥글에도 둔다. */}
      <PublicNav wide sticky={false} />

      <Hero notice={notice} />
      <Intro />
      <Activities />
      {notice ? (
        <>
          <NoticeSection notice={notice} />
          <JoinSection notice={notice} />
        </>
      ) : (
        <LandingFooter />
      )}
    </main>
  );
}

type Notice = NonNullable<Awaited<ReturnType<typeof loadNotice>>>;

const sectionTitle = `${display} text-balance text-[32px] leading-tight text-ink-900 sm:text-[46px]`;

/** 히어로 바탕의 점무늬(3D 가 없을 때). 3D 장면이 같은 간격(15px)으로 다시 그린다 — jelly-scene.ts. */
function dots(center: string): CSSProperties {
  // 아래 가장자리에서는 점이 다 사라지게 둔다 — 히어로 끝에서 점이 뚝 끊기면 소개 섹션과의 경계가 도드라진다.
  const mask = `radial-gradient(ellipse 58% 62% at ${center}, #000 0%, transparent 75%)`;
  return {
    backgroundImage: 'radial-gradient(circle, #D9D5CC 1.5px, transparent 1.9px)',
    backgroundSize: '15px 15px',
    maskImage: mask,
    WebkitMaskImage: mask,
  };
}

/**
 * 지원하러 온 사람과 결과를 보러 온 사람이 **같은 자리에서** 갈린다.
 * 결과 조회를 맨 아래에 두면 발표 날 스크롤을 끝까지 내려야 찾는다.
 *
 * 젤리는 넓은 화면에서 오른쪽, 휴대폰에서는 제목 위에 선다. 휴대폰에서 그림이 커지면 제목과 지원 버튼이
 * 첫 화면 밖으로 밀리므로 폭을 20rem 에서 멈춘다.
 */
function Hero({ notice }: { notice: Notice | null }) {
  return (
    <header
      data-jelly-host
      className="relative isolate overflow-hidden bg-gradient-to-b from-cream-100 to-cream-25"
    >
      <div aria-hidden="true" className="absolute inset-0 -z-20 lg:hidden" style={dots('50% 22%')} />
      <div aria-hidden="true" className="absolute inset-0 -z-20 hidden lg:block" style={dots('72% 42%')} />

      <div className="mx-auto grid max-w-6xl items-center gap-4 px-4 pb-24 pt-6 sm:px-6 sm:pb-28 sm:pt-10 lg:min-h-[calc(100svh-4rem)] lg:grid-cols-[1.1fr_1fr] lg:gap-8 lg:py-16">
        <JellyStage className="mx-auto aspect-[1.6] w-full max-w-[20rem] sm:max-w-[26rem] lg:order-last lg:max-w-none" />

        {notice ? (
          <div className="space-y-6 text-center lg:text-left">
            <span
              className={`${display} inline-flex items-center rounded-full bg-white px-4 py-1.5 text-sm text-coral-700 shadow-card`}
            >
              {notice.label} 신입 모집
            </span>
            <h1 className={`${display} text-balance text-[32px] leading-[1.25] text-ink-900 sm:text-[44px] lg:text-[52px]`}>
              <span className="lg:block">애니멀메이트에서</span>{' '}
              <span className="lg:block">신입기수를 모집합니다!</span>
            </h1>
            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1 lg:justify-start">
              <ApplyButton isClosed={notice.isClosed} />
              {/* 크림 바탕·점무늬 위에서는 공용 보조 버튼의 옅은 테두리(ink-200)가 묻힌다 — 테두리를 진하게(ink-400).
                  `!` 는 공용 클래스의 border 색을 확실히 이기려고. */}
              <a href="/recruit" className={`${ctaSecondary} !border-ink-400 shadow-card`}>
                <Icon name="doc" size={18} />
                지원 결과 조회하기
              </a>
            </div>
          </div>
        ) : (
          // 모집 기간이 아닐 때. 문을 닫았다는 말보다 **다음에 다시 오라**는 말이 먼저 오게 쓴다.
          <div className="space-y-4 text-center lg:text-left">
            <h1 className={`${display} text-balance text-[32px] leading-[1.25] text-ink-900 sm:text-[44px] lg:text-[52px]`}>
              다음 모집에서 만나요
            </h1>
            <p className="text-[15px] leading-relaxed text-ink-500 sm:text-base">
              새 모집이 시작되면 이 페이지에서 안내드릴게요. 어떤 활동을 하는지는 아래에서, 더 많은 사진은
              위 메뉴의 활동 사진에서 볼 수 있어요.
            </p>
          </div>
        )}
      </div>

      {/* 첫 화면 가운데 아래의 까딱이는 안내. 모집 중이면 모집 안내로, 아니면 소개로 내려간다.
          화면에 고정하지 않고 히어로 안에 둔다 — 내리면 히어로와 함께 지나가고, 새로고침으로 중간에서
          열려도 떴다 사라지지 않는다. 움직임 줄이기를 켜면 까딱이지 않는다.
          까딱임은 안쪽 span 에 건다: 바깥 링크의 가운데 맞춤(-translate-x-1/2)을 애니메이션이 덮어쓰지 않게. */}
      <JumpLink
        targetId={notice ? 'notice' : 'intro'}
        ariaLabel={notice ? undefined : '아래로 스크롤'}
        className="absolute bottom-4 left-1/2 -translate-x-1/2 px-3 py-2 text-ink-500 no-underline hover:text-ink-900 hover:no-underline sm:bottom-6"
      >
        <span className="flex animate-[scroll-hint_1.8s_ease-in-out_infinite] flex-col items-center gap-0.5 motion-reduce:animate-none">
          {notice ? <span className="whitespace-nowrap text-[12px] font-semibold sm:text-[13px]">모집 공고 보기</span> : null}
          <svg
            width={18}
            height={18}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={2.2}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M12 5v13" />
            <path d="m6 12 6 6 6-6" />
          </svg>
        </span>
      </JumpLink>
    </header>
  );
}

/**
 * 소개 — 위아래 크림에서 로고 원판의 하늘색(#5D91E3, α 0.5)으로 서서히 넘어가는 띠.
 * 옅은 바탕이라 흰 글씨는 대비가 안 나와(1.8:1) 진한 남색(blue-900, 6.2:1)을 쓴다.
 * 위아래 여백을 넉넉히 두는 이유: 색이 번지는 구간에 글씨가 걸리면 반쯤 크림 위에 앉는다.
 * 문장은 ABOUT 소개글 그대로다.
 */
function Intro() {
  // 하늘색 50% 를 크림(cream-50) 위에 얹은 색을 불투명하게 미리 계산해 둔 값.
  const sky = '#AAC3EA';
  return (
    <section
      id="intro"
      style={{
        // 위는 히어로 맨 아래 색(cream-25)에서, 아래는 페이지 바탕(cream-50)으로 이어져야 경계에 단차가 없다.
        backgroundImage: `linear-gradient(180deg, #FCFBF8 0%, ${sky} 18%, ${sky} 88%, #F8F5F0 100%)`,
      }}
    >
      <div className="mx-auto max-w-4xl px-4 py-40 text-center sm:px-6 sm:py-56 lg:py-64">
        <FillText
          lines={['2010년부터', '유기견 곁에서']}
          dim={0.22}
          className={`${display} text-[40px] leading-[1.15] text-blue-900 min-[380px]:text-[46px] sm:text-[68px] lg:text-[86px]`}
        />
        <p className="mx-auto mt-8 max-w-xl text-balance text-[18px] font-semibold leading-[1.75] text-ink-700 sm:mt-10 sm:text-[20px]">
          애니멀메이트는 수도권 최장, 최대 규모의 대학생 연합 유기견 봉사 동아리로 동물과 사람이 조화롭게 살
          수 있는 세상을 지향하고 있습니다.
        </p>
      </div>
    </section>
  );
}

/** 우리가 하는 일 — 활동 사진 세 장 + 짧은 제목(about/photos.ts). */
function Activities() {
  return (
    <section className="px-4 py-20 sm:px-6 sm:py-28">
      <div className="mx-auto max-w-6xl">
        <Reveal className="space-y-3 text-center">
          <h2 className={sectionTitle}>우리가 하는 일</h2>
          <p className="text-[15px] text-ink-500 sm:text-base">보호소에 찾아가 이런 일을 함께해요.</p>
        </Reveal>

        <ul className="mt-12 grid gap-10 sm:mt-16 sm:grid-cols-3 sm:gap-6">
          {ACTIVITY_PHOTOS.map((p, i) => (
            <li key={p.src}>
              <Reveal delay={i * 120}>
                <img
                  src={p.src}
                  width={p.width}
                  height={p.height}
                  alt={p.alt}
                  loading="lazy"
                  decoding="async"
                  className="aspect-[4/3] w-full rounded-3xl border border-cream-200 object-cover shadow-card sm:aspect-[4/5]"
                />
                <h3 className={`${display} mt-5 text-center text-xl text-ink-900`}>{p.title}</h3>
              </Reveal>
            </li>
          ))}
        </ul>

        {/* 사진은 세 장뿐이다 — 더 많은 기록은 카페(봉사)·인스타(행사)에 쌓인다. 상단 "활동 사진"과 같은 메뉴다. */}
        <div className="mt-12 flex justify-center sm:mt-14">
          <PhotosMenu
            center
            label="더 자세히 보기"
            buttonClassName={`${ctaSecondary} !border-ink-400 shadow-card`}
          />
        </div>
      </div>
    </section>
  );
}

function NoticeSection({ notice }: { notice: Notice }) {
  return (
    <section id="notice" className="border-t border-cream-200 px-4 py-20 sm:px-6 sm:py-28">
      <div className="mx-auto max-w-2xl space-y-10">
        <Reveal className="space-y-3 text-center">
          <h2 className={sectionTitle}>모집 안내</h2>
          <p className="text-[15px] text-ink-500 sm:text-base">{notice.label} 신입 모집 공고예요.</p>
        </Reveal>
        <NoticeBody notice={notice} />
      </div>
    </section>
  );
}

function NoticeBody({ notice }: { notice: Notice }) {
  if (notice.noticeImages.length === 0 && !notice.noticeContent) {
    return <p className="text-center text-sm text-ink-400">상세 모집 요강이 준비 중입니다.</p>;
  }
  return (
    <div className="space-y-6">
      {notice.noticeImages.map((url, idx) => (
        // 외부/데이터 URL 포스터라 next/image 대신 img 를 쓴다. 첫 화면 밖이라 전부 lazy.
        <img
          key={url}
          src={url}
          alt={`${notice.label} 모집 공고 이미지 ${idx + 1}`}
          loading="lazy"
          decoding="async"
          className="w-full rounded-3xl border border-cream-200 shadow-card"
        />
      ))}

      {notice.noticeContent ? (
        <div className="whitespace-pre-wrap rounded-3xl border border-cream-200 bg-white p-6 text-[15px] leading-[1.75] text-ink-700 shadow-card sm:p-9">
          {notice.noticeContent}
        </div>
      ) : null}
    </div>
  );
}

/**
 * 공고를 다 읽은 자리의 **두 번째 지원 버튼**. 페이지가 길어 히어로까지 올라가지 않아도 지원할 수 있게 한다.
 * 같은 ApplyButton 이라 마감·안내 동작도 똑같다. 마감 뒤에는 지원 버튼 대신 결과 조회를 둔다 — 마감 안내는
 * 히어로 버튼이 이미 하고, 그때 여기까지 내려온 사람이 찾는 것은 결과다.
 *
 * 바탕은 Aqua Splash(webgradients.com, 15° #13547a → #80d0c7)를 55% 로, 위쪽 크림에서 서서히 번지게 깐다.
 * 옅은 바탕이라 바닥글도 진한 글씨다(가장 짙은 왼쪽 아래에서도 5:1). 번지는 구간에 제목이 걸리지 않게 위 여백을 둔다.
 */
function JoinSection({ notice }: { notice: Notice }) {
  const fade = 'linear-gradient(180deg, transparent 0%, #000 30%)';
  return (
    <section className="relative isolate overflow-hidden px-4 pt-40 sm:px-6 sm:pt-56">
      <div
        aria-hidden="true"
        className="absolute inset-0 -z-10 opacity-[0.55]"
        style={{
          backgroundImage: 'linear-gradient(15deg, #13547a 0%, #80d0c7 100%)',
          maskImage: fade,
          WebkitMaskImage: fade,
        }}
      />
      <Reveal className="mx-auto max-w-2xl space-y-5 text-center">
        <h2 className={sectionTitle}>{notice.isClosed ? '이번 모집은 마감되었어요' : '지금 함께해요'}</h2>
        <p className="text-[15px] font-medium text-ink-900 sm:text-base">
          {notice.isClosed ? '다음 모집에서 만나요.' : `${notice.label} 신입 부원을 기다리고 있어요.`}
        </p>
        <div className="pt-3">
          {notice.isClosed ? (
            <a href="/recruit" className={ctaSecondary}>
              <Icon name="doc" size={18} />
              지원 결과 조회하기
            </a>
          ) : (
            <ApplyButton isClosed={false} />
          )}
        </div>
      </Reveal>
      <LandingFooter tinted />
    </section>
  );
}

/** @param tinted 지원 섹션의 청록 위에 놓일 때 — 글씨를 한 단계 진하게(ink-700 은 청록 위에서 대비가 모자란다). */
function LandingFooter({ tinted = false }: { tinted?: boolean }) {
  const tone = tinted
    ? { text: 'text-ink-900', brand: 'text-ink-900', link: 'text-ink-900 hover:text-ink-900', line: 'border-ink-900/15' }
    : { text: 'text-ink-700', brand: 'text-ink-900', link: 'text-ink-700 hover:text-ink-900', line: 'border-ink-900/10' };
  const link = `font-bold no-underline hover:underline ${tone.link}`;
  return (
    <footer
      className={`mx-auto mt-24 flex max-w-6xl flex-col items-center gap-4 border-t px-4 py-8 text-center text-[13px] sm:mt-32 sm:flex-row sm:justify-between sm:px-0 sm:text-left ${tone.line} ${tone.text}`}
    >
      {/* 휴대폰에서는 소개 문구가 이름 아래 한 줄로 내려간다. */}
      <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 sm:justify-start">
        <img src="/logo.png" alt="" className="h-7 w-7 rounded-full" />
        <span className={`${display} text-[15px] ${tone.brand}`}>애니멀메이트</span>
        <span className="basis-full whitespace-nowrap sm:basis-auto">
          <span className="hidden sm:inline">· </span>2010년부터 함께한 유기견 봉사 동아리
        </span>
      </div>
      <nav aria-label="바닥글" className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 whitespace-nowrap">
        <a href="/about" className={link}>
          ABOUT
        </a>
        <a href="/contact" className={link}>
          CONTACT
        </a>
        {/* 상단 메뉴가 스크롤과 함께 사라지므로 활동 사진도 여기서 열 수 있어야 한다. 맨 아래라 위로 펼친다. */}
        <PhotosMenu up buttonClassName={`inline-flex items-center gap-1 ${link}`} />
        <a href="/recruit" className={link}>
          지원 결과 조회
        </a>
      </nav>
    </footer>
  );
}
