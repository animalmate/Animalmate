'use client';
import { useCallback, useEffect, useState } from 'react';
import { apiGet, apiPost, errorMessage } from '@/lib/api';
import {
  Card,
  CardSkeleton,
  EmptyState,
  Button,
  SecondaryButton,
  DangerButton,
  Field,
  Input,
  Textarea,
  Select,
  ErrorText,
} from '@/components/ui';
import { Icon } from '@/components/icon';
import { HelpButton } from '@/components/help-button';
import { TimeSelect } from '@/components/time-select';
import { Modal } from '@/components/modal';
import { Toast } from '@/components/toast';
import { monthCells, monthRange, shiftMonth, occursOn, monthOf, type MonthRef } from '@/schedules/calendar-grid';
import { kstToday } from '@/lib/kst-date';

type Visibility = 'member' | 'staff' | 'board';

interface ScheduleView {
  id: string;
  title: string;
  startDate: string;
  endDate: string | null;
  weekday: string;
  startTime: string | null;
  place: string | null;
  details: string | null;
  visibility: Visibility;
}

interface Draft {
  id: string | null;
  title: string;
  startDate: string;
  endDate: string;
  startTime: string;
  place: string;
  details: string;
  visibility: Visibility;
}

const VIS_LABEL: Record<Visibility, string> = { member: '부원·운영진', staff: '운영진', board: '회장단' };
const VIS_TONE: Record<Visibility, string> = {
  member: 'bg-success-100 text-success-700',
  staff: 'bg-blue-50 text-blue-700',
  board: 'bg-amber-50 text-amber-700',
};
// 좁은 화면의 달력 칸에서 제목 대신 찍는 점. 색은 위 VIS_TONE 과 같은 뜻(공개 범위)을 가리킨다.
const VIS_DOT: Record<Visibility, string> = {
  member: 'bg-success',
  staff: 'bg-blue-500',
  board: 'bg-amber-500',
};
const WEEKDAY_HEAD = ['일', '월', '화', '수', '목', '금', '토'];

function emptyDraft(day: string): Draft {
  return { id: null, title: '', startDate: day, endDate: '', startTime: '', place: '', details: '', visibility: 'member' };
}

function toDraft(s: ScheduleView): Draft {
  return {
    id: s.id,
    title: s.title,
    startDate: s.startDate,
    endDate: s.endDate ?? '',
    startTime: s.startTime ?? '',
    place: s.place ?? '',
    details: s.details ?? '',
    visibility: s.visibility,
  };
}

/** 'YYYY-MM-DD' → '8월 3일(월)'. 화면에서 날짜를 말할 때 쓰는 유일한 표기. */
function dayLabel(day: string, weekday?: string): string {
  const m = Number(day.slice(5, 7));
  const d = Number(day.slice(8, 10));
  return `${m}월 ${d}일${weekday ? `(${weekday})` : ''}`;
}

/** 짧은 월/일 배지용('YYYY-MM-DD' → '12/7'). */
function shortDay(day: string): string {
  return `${Number(day.slice(5, 7))}/${Number(day.slice(8, 10))}`;
}

/**
 * @param canEdit  등록·수정·삭제 버튼 노출(회장단). 실제 차단은 서버가 한다.
 * @param manager  운영진 이상. 도움말 버튼과 "여기 적으면 부원도 본다" 안내는 **적는 사람**에게만
 *                 의미가 있다(부원에게 도움말을 노출하지 않는 것은 가이드 원칙이기도 하다).
 */
export function CalendarPanel({ canEdit, manager }: { canEdit: boolean; manager: boolean }) {
  const today = kstToday();
  const [ref, setRef] = useState<MonthRef>(monthOf(today));
  const [items, setItems] = useState<ScheduleView[]>([]);
  const [selected, setSelected] = useState<string>(today);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState('');
  const [confirmDelete, setConfirmDelete] = useState<{ id: string; title: string } | null>(null);
  const [deleteError, setDeleteError] = useState('');

  const load = useCallback(async (m: MonthRef) => {
    const { from, to } = monthRange(m);
    setLoading(true);
    setError('');
    try {
      const r = await apiGet<{ schedules: ScheduleView[] }>(`/api/schedules?from=${from}&to=${to}`);
      if (r.ok) setItems(r.data.schedules ?? []);
      else setError(errorMessage(r.data.error));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(ref);
  }, [ref, load]);

  function go(delta: number) {
    setRef((m) => shiftMonth(m, delta));
  }

  function openNew(day: string) {
    setError('');
    setDraft(emptyDraft(day));
  }

  function openEdit(s: ScheduleView) {
    setError('');
    setDraft(toDraft(s));
  }

  async function save() {
    if (!draft) return;
    setError('');
    setBusy(true);
    const body = {
      title: draft.title,
      startDate: draft.startDate,
      endDate: draft.endDate || null,
      startTime: draft.startTime || null,
      place: draft.place || null,
      details: draft.details || null,
      visibility: draft.visibility,
    };
    const r = draft.id ? await apiPost(`/api/schedules/${draft.id}`, body, 'PATCH') : await apiPost('/api/schedules', body);
    setBusy(false);
    if (!r.ok) {
      // 서버가 사람 말로 준 사유(bad_input)를 그대로 보여준다 — 사용자가 고칠 수 있는 입력 오류다.
      const msg = (r.data as { message?: string }).message;
      return setError(msg ?? errorMessage(r.data.error));
    }
    // 저장한 일정이 있는 달로 옮겨 보여준다(다른 달 날짜로 바꿔 저장했을 때 사라진 것처럼 보이지 않게).
    const saved = monthOf(draft.startDate);
    const wasEdit = Boolean(draft.id);
    setSelected(draft.startDate);
    setDraft(null);
    setToast(wasEdit ? '일정을 수정했어요.' : '일정을 추가했어요.');
    if (saved.year !== ref.year || saved.month !== ref.month) setRef(saved);
    else void load(ref);
  }

  async function del(id: string) {
    setDeleteError('');
    setBusy(true);
    try {
      const r = await fetch(`/api/schedules/${id}`, { method: 'DELETE' });
      if (r.ok) {
        setConfirmDelete(null);
        setDraft(null);
        setToast('일정을 지웠어요.');
        void load(ref);
      } else {
        const body = (await r.json().catch(() => ({}))) as { error?: string; message?: string };
        setDeleteError(body.message ?? errorMessage(body.error, '일정을 지우지 못했어요.'));
      }
    } catch {
      setDeleteError('네트워크 오류가 발생했어요. 연결을 확인한 뒤 다시 시도해 주세요.');
    } finally {
      setBusy(false);
    }
  }

  const cells = monthCells(ref);
  const { from: monthStart } = monthRange(ref);
  const onSelected = items.filter((s) => occursOn(s, selected));
  const sortedMonthItems = [...items].sort(
    (a, b) => a.startDate.localeCompare(b.startDate) || (a.startTime ?? '').localeCompare(b.startTime ?? '')
  );

  // PC 에서 일정을 추가·수정하는 동안에도 왼쪽 달력에 현재 입력 중인 날짜(범위)가 표시된다.
  const isInDraftRange = (day: string): boolean => {
    if (!draft?.startDate) return false;
    if (draft.endDate && draft.endDate >= draft.startDate) {
      return day >= draft.startDate && day <= draft.endDate;
    }
    return day === draft.startDate;
  };

  return (
    <div className="space-y-5">
      {/* 상단 머리글 */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          {/* 화면 이름은 메뉴와 같아야 한다 — 다르면 같은 곳을 두 이름으로 부르게 된다.
              낱개(일정 추가·새 일정)는 그대로 "일정" 이다: 담는 곳이 캘린더, 담기는 것이 일정. */}
          <div className="flex items-center gap-2">
            <h1 className="text-[22px] font-bold text-ink-900">캘린더</h1>
            {manager ? <HelpButton screen="calendar" /> : null}
          </div>
          <p className="mt-1 text-[13px] text-ink-500">
            총회·MT·정기회의 같은 동아리 일정이에요.{manager ? ' 여기에 적으면 부원도 바로 봐요.' : ''}
          </p>
        </div>

        {/* PC 상단 기본 진입 버튼. 모바일에서는 선택한 날 헤더의 '이 날에 추가' 하나만 노출한다. */}
        {canEdit && !draft ? (
          <Button type="button" onClick={() => openNew(selected)} className="hidden sm:inline-flex">
            <Icon name="plus" size={16} /> 일정 추가
          </Button>
        ) : null}
      </div>

      {!draft ? <ErrorText>{error}</ErrorText> : null}

      {/* PC 2단 분할: 좌(7~8칸) 달력 · 우(5~4칸) 선택한 날 상세 / 이달 목록 / 인라인 편집기.
          모바일에서는 편집 중일 때 달력을 감춰 폼에 집중한다. */}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        {/* ── 좌측: 월간 달력 ─────────────────────────────────────────── */}
        <div className={`${draft ? 'hidden lg:block' : ''} lg:col-span-7 xl:col-span-8`}>
          <Card className="space-y-3.5">
            {/* 달 이동 컨트롤을 달력 카드 상단에 통합한다 */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ink-100 pb-3.5">
              <div className="flex items-center gap-2">
                <SecondaryButton type="button" onClick={() => go(-1)} aria-label="이전 달">
                  <Icon name="chevronRight" size={15} className="rotate-180" />
                </SecondaryButton>
                <strong className="min-w-[108px] text-center text-[17px] font-bold tabular-nums text-ink-900">
                  {ref.year}년 {ref.month}월
                </strong>
                <SecondaryButton type="button" onClick={() => go(1)} aria-label="다음 달">
                  <Icon name="chevronRight" size={15} />
                </SecondaryButton>
                <SecondaryButton
                  type="button"
                  onClick={() => {
                    setRef(monthOf(today));
                    setSelected(today);
                  }}
                >
                  오늘
                </SecondaryButton>
              </div>

              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-ink-500">
                <span className="rounded-full bg-cream-100 px-2.5 py-1 font-semibold tabular-nums text-ink-700">
                  이번 달 {items.length}건
                </span>
                {manager ? (
                  <div className="hidden items-center gap-3 sm:flex">
                    {(['member', 'staff', 'board'] as const).map((v) => (
                      <span key={v} className="inline-flex items-center gap-1.5">
                        <i className={`h-2 w-2 rounded-full ${VIS_DOT[v]}`} />
                        {VIS_LABEL[v]}
                      </span>
                    ))}
                  </div>
                ) : null}
              </div>
            </div>

            <div className="grid grid-cols-7 gap-1 pb-1 text-center text-[12px] font-semibold">
              {WEEKDAY_HEAD.map((w, i) => (
                <div key={w} className={i === 0 ? 'text-coral-600' : i === 6 ? 'text-blue-600' : 'text-ink-500'}>
                  {w}
                </div>
              ))}
            </div>

            <div className={`grid grid-cols-7 gap-1 transition-opacity ${loading ? 'opacity-60' : ''}`}>
              {cells.map((day, i) => {
                if (day === null) return <div key={`pad-${i}`} />;
                const onDay = items.filter((s) => occursOn(s, day));
                const isToday = day === today;
                const isSelected = day === selected;
                const inDraft = isInDraftRange(day);
                return (
                  <button
                    key={day}
                    type="button"
                    onClick={() => {
                      setSelected(day);
                      // 새 일정을 작성 중이라면 달력 날짜 클릭으로 시작일을 바로 옮길 수 있어 편하다.
                      if (draft && !draft.id) {
                        setDraft((prev) => (prev ? { ...prev, startDate: day } : prev));
                      }
                    }}
                    aria-pressed={isSelected}
                    className={`flex min-h-tap flex-col rounded-xl border p-1 text-left transition-colors md:min-h-[84px] md:p-1.5 xl:min-h-[96px] ${
                      inDraft
                        ? 'border-blue-500 bg-blue-100/60 ring-1 ring-blue-300'
                        : isSelected
                          ? 'border-blue-500 bg-blue-50/75 ring-1 ring-blue-200'
                          : 'border-ink-100/60 bg-white hover:border-ink-200 hover:bg-cream-50'
                    }`}
                    aria-label={`${dayLabel(day)}${isToday ? ' (오늘)' : ''}${onDay.length ? ` 일정 ${onDay.length}건` : ''}`}
                  >
                    <span
                      className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-[12px] font-semibold tabular-nums ${
                        isToday
                          ? 'bg-blue-600 text-white'
                          : i % 7 === 0
                            ? 'text-coral-600'
                            : i % 7 === 6
                              ? 'text-blue-600'
                              : 'text-ink-700'
                      }`}
                    >
                      {Number(day.slice(8, 10))}
                    </span>

                    {/* 좁은 화면(태블릿 세로 미만)에서는 제목 대신 공개 범위 점을 찍는다. */}
                    <span className="mt-1 flex flex-wrap gap-0.5 pl-1 md:hidden">
                      {onDay.slice(0, 3).map((s) => (
                        <i key={s.id} className={`h-1.5 w-1.5 rounded-full ${VIS_DOT[s.visibility]}`} />
                      ))}
                      {onDay.length > 3 ? <i className="h-1.5 w-1.5 rounded-full bg-ink-300" /> : null}
                    </span>

                    <span className="mt-1 hidden w-full space-y-0.5 md:block">
                      {onDay.slice(0, 3).map((s) => (
                        <span
                          key={s.id}
                          className={`block truncate rounded-md px-1.5 py-0.5 text-[11px] font-medium ${VIS_TONE[s.visibility]}`}
                        >
                          {s.title}
                        </span>
                      ))}
                      {onDay.length > 3 ? (
                        <span className="block px-1 text-[11px] font-medium tabular-nums text-ink-500">+{onDay.length - 3}</span>
                      ) : null}
                    </span>
                  </button>
                );
              })}
            </div>

            {manager ? (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-ink-100 pt-2.5 text-[12px] text-ink-500 sm:hidden">
                {(['member', 'staff', 'board'] as const).map((v) => (
                  <span key={v} className="inline-flex items-center gap-1.5">
                    <i className={`h-2 w-2 rounded-full ${VIS_DOT[v]}`} />
                    {VIS_LABEL[v]}
                  </span>
                ))}
              </div>
            ) : null}
          </Card>
        </div>

        {/* ── 우측: 선택한 날 상세 · 이달 일정 요약 · 인라인 편집기 ────── */}
        <div className="space-y-4 lg:sticky lg:top-20 lg:col-span-5 xl:col-span-4">
          {draft ? (
            <Card className="space-y-4 border-blue-200 ring-1 ring-blue-100">
              <div className="flex items-center justify-between gap-2 border-b border-ink-100 pb-3">
                <div>
                  <button
                    type="button"
                    onClick={() => {
                      setError('');
                      setDraft(null);
                    }}
                    className="-ml-1.5 inline-flex items-center gap-1 rounded-lg px-1.5 py-1 text-[13px] font-semibold text-ink-500 transition-colors hover:text-ink-900"
                  >
                    <Icon name="chevronRight" size={14} className="rotate-180" />
                    <span className="lg:hidden">달력으로</span>
                    <span className="hidden lg:inline">선택한 날로</span>
                  </button>
                  <h2 className="mt-0.5 text-[18px] font-bold text-ink-900">{draft.id ? '일정 수정' : '새 일정'}</h2>
                </div>
                {!draft.id ? (
                  <span className="hidden rounded-lg bg-blue-50 px-2.5 py-1 text-[11px] font-medium text-blue-700 lg:inline-block">
                    달력 날짜 클릭으로 선택 가능
                  </span>
                ) : null}
              </div>

              <Field label="일정 이름" required>
                <Input
                  value={draft.title}
                  onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                  placeholder="예: 가을 정기총회"
                />
              </Field>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="날짜" required>
                  <Input
                    type="date"
                    value={draft.startDate}
                    onChange={(e) => setDraft({ ...draft, startDate: e.target.value })}
                  />
                </Field>
                <Field label="종료 날짜" hint="하루 일정이면 비워 두세요">
                  <Input
                    type="date"
                    value={draft.endDate}
                    onChange={(e) => setDraft({ ...draft, endDate: e.target.value })}
                  />
                </Field>
                <Field label="시간" hint="미정이면 비워 두세요">
                  <TimeSelect value={draft.startTime} onChange={(v) => setDraft({ ...draft, startTime: v })} />
                </Field>
                <Field label="장소">
                  <Input
                    value={draft.place}
                    onChange={(e) => setDraft({ ...draft, place: e.target.value })}
                    placeholder="예: 학생회관 3층"
                  />
                </Field>
              </div>
              <Field
                label="공개 범위"
                hint="부원 공개면 부원이 챗봇으로 물었을 때 답해 줘요. 운영진·회장단 공개는 해당 역할에게만 답해요."
              >
                <Select
                  value={draft.visibility}
                  onChange={(e) => setDraft({ ...draft, visibility: e.target.value as Visibility })}
                >
                  <option value="member">부원·운영진 공개</option>
                  <option value="staff">운영진 공개</option>
                  <option value="board">회장단 공개</option>
                </Select>
              </Field>
              <Field label="세부사항" hint="준비물·회비·집합 방법 등을 적어 두면 챗봇이 이 내용으로 답해요.">
                <Textarea
                  value={draft.details}
                  onChange={(e) => setDraft({ ...draft, details: e.target.value })}
                  rows={5}
                  placeholder={'회비 1만원, 당일 현장 수납\n준비물: 편한 옷, 개인 물병\n학생회관 앞 9시 50분 집합'}
                />
              </Field>
              <ErrorText>{error}</ErrorText>
              <div className="flex flex-wrap items-center gap-2 border-t border-ink-100 pt-3">
                <Button type="button" disabled={busy || !draft.title.trim() || !draft.startDate} onClick={() => void save()}>
                  {busy ? '저장 중…' : '저장'}
                </Button>
                <SecondaryButton
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setError('');
                    setDraft(null);
                  }}
                >
                  취소
                </SecondaryButton>
                {draft.id ? (
                  <DangerButton
                    type="button"
                    disabled={busy}
                    className="ml-auto"
                    onClick={() => {
                      setDeleteError('');
                      setConfirmDelete({ id: draft.id!, title: draft.title });
                    }}
                  >
                    삭제
                  </DangerButton>
                ) : null}
              </div>
            </Card>
          ) : (
            <>
              {/* 선택한 날의 일정 상세 */}
              <Card className="space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ink-100 pb-3">
                  <div className="flex items-center gap-2">
                    <h2 className="text-[16px] font-bold tabular-nums text-ink-900">{dayLabel(selected)}</h2>
                    {selected === today ? (
                      <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-700">
                        오늘
                      </span>
                    ) : null}
                  </div>
                  {canEdit ? (
                    <SecondaryButton type="button" onClick={() => openNew(selected)}>
                      <Icon name="plus" size={15} /> 이 날에 추가
                    </SecondaryButton>
                  ) : null}
                </div>

                {loading && items.length === 0 ? (
                  <CardSkeleton rows={1} label="일정 불러오는 중" />
                ) : onSelected.length === 0 ? (
                  <EmptyState
                    plain
                    icon="calendar"
                    title="이 날에는 등록된 일정이 없어요."
                    description={canEdit ? '오른쪽 위 버튼으로 새 일정을 등록할 수 있어요.' : undefined}
                  />
                ) : (
                  <div className="space-y-3">
                    {onSelected.map((s) => (
                      <div key={s.id} className="space-y-2.5 rounded-xl border border-ink-200/80 bg-cream-25 p-3.5">
                        <div className="flex items-start gap-2.5">
                          <div className="min-w-0 flex-1">
                            <strong className="block text-[15px] font-semibold text-ink-900">{s.title}</strong>
                            <p className="mt-0.5 text-[13px] tabular-nums text-ink-500">
                              {dayLabel(s.startDate, s.weekday)}
                              {s.endDate ? ` ~ ${dayLabel(s.endDate)}` : ''}
                              {s.startTime ? ` · ${s.startTime}` : ' · 시간 미정'}
                              {s.place ? ` · ${s.place}` : ''}
                            </p>
                          </div>
                          {manager ? (
                            <span
                              className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold ${VIS_TONE[s.visibility]}`}
                            >
                              {VIS_LABEL[s.visibility]}
                            </span>
                          ) : null}
                        </div>
                        {s.details ? (
                          <p className="whitespace-pre-wrap border-t border-ink-100 pt-2.5 text-[13px] leading-relaxed text-ink-700">
                            {s.details}
                          </p>
                        ) : null}
                        {canEdit ? (
                          <div className="flex flex-wrap gap-2 pt-0.5">
                            <SecondaryButton type="button" onClick={() => openEdit(s)}>
                              <Icon name="edit" size={15} /> 수정
                            </SecondaryButton>
                            <DangerButton
                              type="button"
                              onClick={() => {
                                setDeleteError('');
                                setConfirmDelete({ id: s.id, title: s.title });
                              }}
                            >
                              <Icon name="trash" size={15} /> 삭제
                            </DangerButton>
                          </div>
                        ) : null}
                      </div>
                    ))}
                  </div>
                )}
              </Card>

              {/* 이번 달 전체 일정 한눈에 보기 (클릭하면 해당 날짜로 바로 이동) */}
              {sortedMonthItems.length > 0 ? (
                <Card className="space-y-2.5">
                  <div className="flex items-center justify-between border-b border-ink-100 pb-2.5">
                    <h2 className="text-[14px] font-bold text-ink-900">
                      {ref.month}월 전체 일정
                    </h2>
                    <span className="text-[12px] font-semibold tabular-nums text-ink-500">
                      {sortedMonthItems.length}건
                    </span>
                  </div>
                  <ul className="max-h-[300px] space-y-1 overflow-y-auto pr-0.5">
                    {sortedMonthItems.map((s) => {
                      const active = occursOn(s, selected);
                      return (
                        <li key={s.id}>
                          <button
                            type="button"
                            // 지난달에 시작해 이번 달까지 이어지는 일정은 이번 달 첫날로 맞춰 달력 안에 표시한다.
                            onClick={() => setSelected(s.startDate < monthStart ? monthStart : s.startDate)}
                            aria-current={active ? 'true' : undefined}
                            className={`flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors ${
                              active ? 'bg-blue-50 text-blue-800' : 'hover:bg-cream-50'
                            }`}
                          >
                            <span
                              className={`flex w-11 shrink-0 flex-col items-center rounded-lg py-1 text-[11px] font-bold tabular-nums ${
                                active ? 'bg-blue-600 text-white' : 'bg-cream-100 text-ink-700'
                              }`}
                            >
                              <span>{shortDay(s.startDate)}</span>
                              <span className={`text-[10px] font-medium ${active ? 'text-white/85' : 'text-ink-500'}`}>
                                {s.weekday}
                              </span>
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-[13px] font-semibold text-ink-900">{s.title}</span>
                              <span className="block truncate text-[12px] text-ink-500">
                                {s.startTime || '시간 미정'}
                                {s.place ? ` · ${s.place}` : ''}
                              </span>
                            </span>
                            {manager ? (
                              <i
                                className={`h-2 w-2 shrink-0 rounded-full ${VIS_DOT[s.visibility]}`}
                                title={VIS_LABEL[s.visibility]}
                              />
                            ) : null}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </Card>
              ) : null}
            </>
          )}
        </div>
      </div>

      {confirmDelete ? (
        <Modal
          title="일정을 지울까요?"
          onClose={() => {
            if (!busy) {
              setDeleteError('');
              setConfirmDelete(null);
            }
          }}
          footer={
            <div className="flex gap-2">
              <SecondaryButton
                type="button"
                onClick={() => {
                  setDeleteError('');
                  setConfirmDelete(null);
                }}
                disabled={busy}
                className="flex-1"
              >
                취소
              </SecondaryButton>
              <DangerButton type="button" onClick={() => void del(confirmDelete.id)} disabled={busy} className="flex-1">
                {busy ? '지우는 중…' : '삭제'}
              </DangerButton>
            </div>
          }
        >
          <div className="space-y-3">
            <p className="text-[14px] leading-relaxed text-ink-700">
              <strong>{confirmDelete.title}</strong> 일정을 지워요. 챗봇 답변에서도 바로 사라져요.
            </p>
            <ErrorText>{deleteError}</ErrorText>
          </div>
        </Modal>
      ) : null}
      <Toast text={toast} onDone={() => setToast('')} />
    </div>
  );
}
