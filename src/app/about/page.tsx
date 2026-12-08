import type { ReactNode } from 'react';
import type { Metadata } from 'next';
import { PublicShell } from '@/components/public-shell';

export const metadata: Metadata = {
  title: '동아리 소개 | 애니멀메이트',
  description:
    '애니멀메이트는 2010년에 결성된 수도권 최대 규모의 대학(원)생 연합 유기동물 봉사 동아리입니다.',
};

/**
 * ⚠ **이 화면은 DB 를 보지 않지만 정적으로 두면 안 된다.**
 *
 * 미들웨어가 요청마다 새 nonce 를 발급해 CSP 에 박는다(`strict-dynamic`, 07-DECISIONS 10).
 * 그런데 정적으로 뽑힌 HTML 은 빌드 때 굳은 것이라 그 nonce 를 가질 수 없다 —
 * 브라우저가 Next 스크립트를 **전부 차단**하고, 자바스크립트가 하나도 돌지 않는다
 * (2026-08-28 실측: /about 만 CSP 차단 13건, 나머지 공개 화면은 0건).
 * 화면은 멀쩡해 보이는데 스크롤 리빌 같은 클라이언트 동작만 조용히 죽는다.
 *
 * 이 리포의 모든 화면이 `force-dynamic` 인 것은 이 때문이다. 새 화면을 만들 때도 빼지 말 것.
 */
export const dynamic = 'force-dynamic';

/*
 * 동아리 소개는 기수마다 바뀌는 내용이 아니라서 관리 화면 없이 이 파일에 둔다.
 * 해가 바뀌면 틀려지는 숫자(창립 N주년 등)나 기수마다 달라지는 팀 수·지역 목록은 쓰지 않는다.
 */

const OVERVIEW = [
  { term: '결성', desc: '2010년' },
  { term: '규모', desc: '한 기수 평균 300명 이상' },
  { term: '목적', desc: '동물의 권리와 복지 향상, 사람과 동물의 조화로운 공존' },
  { term: '운영', desc: '대학(원)생 자치 운영 비영리 단체 (정치·종교·시민단체와 무관)' },
];

const OTHER_ACTIVITIES = [
  {
    title: '캠페인 · 수제 간식',
    body: '수제 간식을 만들어 보호소에 기부하고, 동물복지 인식을 높이는 캠페인을 엽니다.',
  },
  {
    title: '대외 연계',
    body: '외부 기관과 협력해 활동 지원을 받습니다.',
  },
  {
    title: '친목',
    body: 'OT, MT, 종강총회가 있고 소모임과 번개 모임도 열립니다.',
  },
];

const VALUES = [
  { title: '동물 복지 우선', body: '동물의 건강과 안전, 정서적 안정을 가장 먼저 생각합니다.' },
  { title: '꾸준함과 책임', body: '한 번의 관심으로 끝내지 않고 꾸준히 봉사하며, 책임 있는 반려 문화를 알립니다.' },
  { title: '존중과 안전', body: '부원과 동물 모두 안전하게 봉사할 수 있는 환경을 만듭니다.' },
  { title: '자율적인 참여', body: '참석을 강요하지 않습니다. 각자 할 수 있는 만큼 참여하며 서로 교류합니다.' },
];

const h3 = 'text-[15px] font-bold text-ink-900';
const body = 'mt-1 text-[15px] leading-[1.8] text-ink-700';

export default function AboutPage() {
  return (
    <PublicShell
      title="ABOUT"
      lead={
        <>
          애니멀메이트는 2010년에 결성된 수도권 최대 규모의
          <br className="hidden sm:inline" /> 대학(원)생 연합 유기동물 봉사 동아리입니다.
        </>
      }
    >
      {/* 개요만 바탕보다 한 단계 진한 크림 면에 얹어 첫눈에 들어오게 한다. 그라데이션·다른 색은 쓰지 않는다.
          음수 여백은 면만 밖으로 넓히고 글자 줄은 아래 섹션들과 맞추려는 것이다. */}
      <Section
        title="개요"
        className="-mx-4 bg-cream-100 px-4 py-8 sm:rounded-2xl md:-mx-8 md:px-8"
      >
        <dl className="space-y-2.5 text-[15px] leading-[1.7]">
          {OVERVIEW.map((o) => (
            <div key={o.term} className="grid grid-cols-[3rem_1fr] gap-3">
              <dt className="text-ink-500">{o.term}</dt>
              <dd className="text-ink-900">{o.desc}</dd>
            </div>
          ))}
        </dl>
      </Section>

      <div className="mt-12">
        <Section title="주요 활동" divided>
          <div className="space-y-7">
            <div>
              <h3 className={h3}>정기 보호소 봉사</h3>
              <p className={body}>
                봉사 팀을 꾸려 각자 맡은 보호소를 정기적으로 찾아가 견사 청소, 산책, 급식을 하고 동물들과
                시간을 보냅니다.
              </p>
              <p className="mt-2 text-[14px] text-ink-500">
                <span className="font-semibold text-ink-700">봉사 지역</span>
                <span className="mx-2 text-ink-300">|</span>
                수도권
              </p>
            </div>

            {OTHER_ACTIVITIES.map((a) => (
              <div key={a.title}>
                <h3 className={h3}>{a.title}</h3>
                <p className={body}>{a.body}</p>
              </div>
            ))}
          </div>
        </Section>

        <Section title="핵심 가치" divided>
          <ol className="space-y-5">
            {VALUES.map((v, i) => (
              <li key={v.title} className="grid grid-cols-[1.5rem_1fr]">
                <span aria-hidden="true" className="text-[15px] font-bold tabular-nums text-ink-500">
                  {i + 1}
                </span>
                <div>
                  <h3 className={h3}>{v.title}</h3>
                  <p className={body}>{v.body}</p>
                </div>
              </li>
            ))}
          </ol>
        </Section>
      </div>
    </PublicShell>
  );
}

/**
 * 왼쪽에 섹션 이름, 오른쪽에 내용. 휴대폰에서는 이름이 위로 올라간다.
 * @param divided 위에 구분선을 긋는다(묶음의 첫 섹션은 선 없이 시작한다).
 */
function Section({
  title,
  divided = false,
  className = '',
  children,
}: {
  title: string;
  divided?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const line = divided ? 'border-t border-cream-200 py-10 first:border-t-0 first:pt-0' : '';
  return (
    <section className={`grid gap-4 sm:grid-cols-[7rem_1fr] sm:gap-8 ${line} ${className}`}>
      <h2 className="text-[15px] font-bold text-ink-900">{title}</h2>
      <div>{children}</div>
    </section>
  );
}
