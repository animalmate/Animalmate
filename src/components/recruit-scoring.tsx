'use client';

import type { ReactNode } from 'react';
import { Icon } from './icon';

/**
 * 서류 심사·면접 콘솔이 함께 쓰는 채점 화면 조각.
 *
 * 두 화면은 "목록에서 한 명 고르기 → 지원서 읽기 → 점수 매기기"라는 같은 동작을 수백 번 되풀이한다.
 * 모양이 화면마다 다르면 손에 익은 위치가 화면을 옮길 때마다 바뀌므로 여기서 한 벌만 정의한다.
 */

/**
 * 지원자 정보 한 칸(라벨 위, 값 아래). 값마다 이름을 붙여 세워야 "생년월일이 뭐였지"를
 * 눈으로 찾지 않는다.
 *
 * 값은 `line-clamp-4` 로 묶는다 — 학교·학과는 한글이라 어절 사이 공백이 드물어 한 이름이 두 줄을
 * 먹고, 실측 최대 54자를 담으려면 4줄이 필요하다. `truncate` 로 자르면 절반 가까이가 잘린다.
 * 최대치일 뿐이라 짧은 값의 높이는 그대로다.
 */
export function Fact({
  label,
  value,
  className = '',
}: {
  label: string;
  value: string | null | undefined;
  /** 칸 폭(그리드 span). 값 길이가 제각각이라 칸마다 다르게 준다. */
  className?: string;
}) {
  return (
    <div className={`min-w-0 ${className}`}>
      <dt className="text-[12px] font-medium text-ink-500">{label}</dt>
      <dd className="mt-0.5 line-clamp-4 break-words text-[15px] font-semibold text-ink-900" title={value ?? undefined}>
        {value?.trim() ? value : <span className="font-medium text-ink-300">미기재</span>}
      </dd>
    </div>
  );
}

/**
 * 내 채점 진척. 숫자만 있으면 "51명 중 5명"을 머릿속으로 비율로 바꿔야 한다 —
 * 막대가 있으면 얼마나 남았는지가 한눈에 들어온다. 다 끝나면 초록으로 바뀐다.
 */
export function ProgressMeter({ label, done, total }: { label: string; done: number; total: number }) {
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;
  const complete = total > 0 && done >= total;
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[13px] font-bold text-ink-900">{label}</span>
        <span className="text-[13px] tabular-nums text-ink-500">
          <strong className={`text-[15px] font-bold ${complete ? 'text-success-700' : 'text-blue-700'}`}>{done}</strong>
          {' / '}
          {total}명
        </span>
      </div>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={done}
        className="h-1.5 overflow-hidden rounded-full bg-ink-100"
      >
        <div
          className={`h-full rounded-full transition-[width] duration-500 ${complete ? 'bg-success' : 'bg-blue-500'}`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

/**
 * 목록의 지원자 한 줄.
 *
 * 줄마다 테두리 상자를 두르면 수십 개가 이어질 때 상자 선만 보인다. 테두리를 빼고 간격으로 나누며,
 * 고른 줄만 바탕을 칠한다.
 *
 * 맨 앞 동그라미는 **내 채점 여부**다(채운 파랑 + 체크 = 매겼음, 빈 원 = 아직). 목록을 훑을 때
 * 찾는 것은 "누가 남았나"라서 이름보다 앞에 둔다. 오른쪽에는 내가 매긴 점수를 크게,
 * 아직이면 '채점 전'을 적는다 — 색만으로 뜻을 전하지 않는다.
 */
export function ApplicantPickItem({
  name,
  team,
  myScore,
  selected,
  onClick,
  meta,
  badge,
}: {
  name: string;
  team: string;
  myScore: number | undefined;
  selected: boolean;
  onClick: () => void;
  /** 이름 아래 보조 줄들(지망·평균 등). */
  meta?: ReactNode;
  /** 오른쪽 점수 아래에 붙는 상태 딱지(면접 불참 등). */
  badge?: ReactNode;
}) {
  const scored = myScore !== undefined;
  return (
    <button
      type="button"
      aria-current={selected ? 'true' : undefined}
      onClick={onClick}
      className={`flex w-full items-start gap-3 rounded-xl px-3 py-3 text-left transition-colors ${
        selected ? 'bg-blue-50 ring-1 ring-inset ring-blue-200' : 'hover:bg-cream-50'
      }`}
    >
      <span
        aria-hidden
        className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${
          scored ? 'bg-blue-600 text-white' : 'border-2 border-ink-200 bg-white'
        }`}
      >
        {scored ? <Icon name="check" size={14} /> : null}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex min-w-0 items-center gap-1.5">
          <span className="truncate text-[15px] font-bold text-ink-900">{name}</span>
          <span className="shrink-0 rounded-md bg-cream-100 px-1.5 py-0.5 text-[11px] font-semibold text-ink-700">
            {team}
          </span>
        </span>
        {meta ? <span className="mt-1 block space-y-0.5 text-[12px] leading-snug text-ink-500">{meta}</span> : null}
      </span>
      <span className="flex shrink-0 flex-col items-end gap-1">
        {scored ? (
          <span className="text-[16px] font-bold leading-tight tabular-nums text-blue-700">
            {myScore.toFixed(1)}
            <span className="ml-0.5 text-[12px] font-semibold">점</span>
          </span>
        ) : (
          <span className="text-[12px] font-bold leading-tight text-amber-700">채점 전</span>
        )}
        {badge}
      </span>
    </button>
  );
}

/**
 * 점수 고르기. 지금 몇 점이 들어가 있는지를 **가장 크게** 보여 준다 — 저장 직전에 확인하는 값이
 * 바로 이것인데, 작은 입력칸이나 눌린 버튼 색으로만 보이면 놓친다.
 *
 * 큰 숫자 자리가 곧 직접 입력칸이다. 자주 쓰는 점수 버튼은 5.0 부터라, 그 아래 점수는 여기에 친다.
 * 비어 있으면 비어 있는 그대로 둔다(미리 채운 값은 읽지 않고 저장만 눌러도 기록된다).
 */
export function ScorePicker({
  value,
  onChange,
  quickScores,
  inputId,
}: {
  value: string;
  onChange: (next: string) => void;
  quickScores: string[];
  inputId: string;
}) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-stretch">
      <label
        htmlFor={inputId}
        className="flex shrink-0 cursor-text flex-col items-center justify-center rounded-2xl bg-cream-50 px-5 py-3 transition-shadow focus-within:bg-white focus-within:ring-2 focus-within:ring-blue-400 sm:w-40"
      >
        <span className="text-[12px] font-semibold text-ink-500">{value.trim() ? '매길 점수' : '점수 직접 입력'}</span>
        <span className="flex items-baseline gap-1">
          <input
            id={inputId}
            type="number"
            inputMode="decimal"
            min="0"
            max="10"
            step="0.5"
            placeholder="–"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            // 폭을 글자 수에 맞춘다. 고정 폭이면 '8.5' 와 뒤의 '점' 사이가 벌어져 한 값으로 안 읽힌다.
            style={{ width: `${Math.max(value.length, 1) + 0.3}ch` }}
            className="bg-transparent text-right text-[40px] font-bold leading-tight tabular-nums text-blue-700 [appearance:textfield] placeholder:text-ink-300 focus:outline-none [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
          />
          <span className="text-[15px] font-bold text-ink-500">점</span>
        </span>
      </label>

      <div className="grid min-w-0 flex-1 grid-cols-5 gap-1.5">
        {quickScores.map((s) => {
          const on = value === s;
          return (
            <button
              key={s}
              type="button"
              onClick={() => onChange(s)}
              aria-pressed={on}
              className={`min-h-tap rounded-xl text-[14px] font-bold tabular-nums transition-colors ${
                on ? 'bg-blue-600 text-white shadow-card' : 'bg-cream-50 text-ink-700 hover:bg-blue-50 hover:text-blue-700'
              }`}
            >
              {s}
              <span className="text-[12px] font-semibold">점</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export interface ScoreRecordItem {
  id: string;
  score: string;
  scorerName: string;
  isMe?: boolean;
  comment?: string | null;
  updatedAt?: string;
}

/**
 * 다른 운영진이 매긴 점수 목록. 한 건마다 그림자 카드를 세우면 기록이 늘수록 상자만 쌓인다 —
 * 한 상자 안에 줄로 나눠 담는다. 누가 준 점수인지 없으면 조율도 정정도 못 하므로 이름을 앞에 둔다.
 */
export function ScoreRecordList({ records, emptyText }: { records: ScoreRecordItem[]; emptyText: string }) {
  if (records.length === 0) {
    return <p className="rounded-2xl bg-cream-25 px-4 py-3 text-[13px] text-ink-500">{emptyText}</p>;
  }
  return (
    <ul className="divide-y divide-ink-100 overflow-hidden rounded-2xl border border-ink-200 bg-white">
      {records.map((r) => (
        <li key={r.id} className="flex gap-3 px-4 py-3">
          <span
            aria-hidden
            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[13px] font-bold ${
              r.isMe ? 'bg-blue-600 text-white' : 'bg-cream-100 text-ink-700'
            }`}
          >
            {r.isMe ? '나' : r.scorerName.slice(0, 1)}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline justify-between gap-3">
              <span className="flex min-w-0 items-baseline gap-2">
                <span className="truncate text-[13px] font-semibold text-ink-900">{r.isMe ? '나' : r.scorerName}</span>
                {r.updatedAt ? (
                  <span className="shrink-0 text-[11px] tabular-nums text-ink-500">
                    {new Date(r.updatedAt).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' })}
                  </span>
                ) : null}
              </span>
              <span className="shrink-0 text-[16px] font-bold tabular-nums text-blue-700">
                {parseFloat(r.score).toFixed(1)}
                <span className="ml-0.5 text-[12px] font-semibold">점</span>
              </span>
            </div>
            {r.comment?.trim() ? (
              <p className="mt-1 whitespace-pre-wrap break-words text-[13px] leading-relaxed text-ink-700">{r.comment}</p>
            ) : (
              <p className="mt-1 text-[12px] text-ink-500">코멘트 없음</p>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}
