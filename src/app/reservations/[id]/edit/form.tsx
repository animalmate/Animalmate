'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { apiGet, errorMessage } from '@/lib/api';
import { Banner, Button, Card, CardSkeleton, ErrorText, Field, InfoText, Input, secondaryButtonLinkClass } from '@/components/ui';
import { Icon } from '@/components/icon';
import { AutoGrowTextarea } from '@/components/auto-grow-textarea';
import { TimeSelect } from '@/components/time-select';
import { renderTemplate, placeholderKeys } from '@/publishing/template-render';
import { dateVars } from '@/publishing/placeholders';
import { shortenValue, capacityText } from '@/publishing/placeholder-catalog';
import { instantToKstLocal, kstLocalToInstant } from '@/lib/kst-date';

interface Detail {
  post: { id: string; title: string; contentMd: string; publishAt: string | null; status: string; eventId: string | null };
  event: { eventDate: string | null; meetTime: string | null; place: string | null; capacity: number | null } | null;
  /** 발행 직전 치환에 쓰일 서버 값(팀장단 명단 등). 장소·정원은 아래 입력값으로 덮어쓴다. */
  vars: Record<string, string>;
}

/** ISO → 화면 입력용 날짜·시각 두 칸(KST 기준). */
function toDateTimeInputs(iso: string | null): { date: string; time: string } {
  if (!iso) return { date: '', time: '' };
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return { date: '', time: '' };
  const local = instantToKstLocal(d);
  return { date: local.slice(0, 10), time: local.slice(11, 16) };
}

export function EditReservationForm({ id }: { id: string }) {
  const router = useRouter();
  const [loaded, setLoaded] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [status, setStatus] = useState('');
  const [hasEvent, setHasEvent] = useState(false);
  const [title, setTitle] = useState('');
  const [contentMd, setContentMd] = useState('');
  const [publishDate, setPublishDate] = useState('');
  const [publishTime, setPublishTime] = useState('');
  const [eventDate, setEventDate] = useState('');
  const [meetTime, setMeetTime] = useState('');
  const [place, setPlace] = useState('');
  const [capacity, setCapacity] = useState('');
  const [vars, setVars] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // 불러온 시점의 업로드 시각. 이걸 바꾸면 이미 걸어 둔 카톡 예약 메시지와 어긋난다(아래 안내).
  const [loadedAt, setLoadedAt] = useState<{ date: string; time: string }>({ date: '', time: '' });

  useEffect(() => {
    void (async () => {
      const r = await apiGet<Detail>(`/api/reservations/${id}`);
      setLoaded(true);
      if (!r.ok) {
        setLoadFailed(true);
        return setError(errorMessage(r.data.error));
      }
      const { post, event } = r.data;
      setVars(r.data.vars ?? {});
      setStatus(post.status);
      setTitle(post.title);
      setContentMd(post.contentMd);
      const at = toDateTimeInputs(post.publishAt);
      setPublishDate(at.date);
      setPublishTime(at.time);
      setLoadedAt(at);
      setHasEvent(Boolean(post.eventId));
      if (event) {
        setEventDate(event.eventDate ?? '');
        setMeetTime(event.meetTime ? event.meetTime.slice(0, 5) : '');
        setPlace(event.place ?? '');
        setCapacity(event.capacity != null ? String(event.capacity) : '');
      }
    })();
  }, [id]);

  async function save() {
    setError('');
    setBusy(true);
    const res = await fetch(`/api/reservations/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title,
        contentMd,
        publishAt: publishDate && publishTime ? (kstLocalToInstant(`${publishDate}T${publishTime}`)?.toISOString() ?? null) : null,
        ...(hasEvent ? { eventDate: eventDate || null, meetTime: meetTime || null, place: place || null, capacity } : {}),
      }),
    });
    setBusy(false);
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      return setError(errorMessage(d.error, d.message));
    }
    router.push('/reservations');
    router.refresh();
  }

  // 카페에 실제로 나갈 최종본 — 발행 워커(publishVars)와 같은 치환 규칙을 폼의 현재 값으로 적용.
  // 일반 공지는 생성 시점에 한 번만 날짜를 치환하고 발행 시에는 날짜 변수를 만들지 않으므로,
  // 여기서 publishDate 로 dateVars 를 넣으면 실제 발행 결과와 어긋난다.
  const previewVars: Record<string, string> = { ...vars };
  if (hasEvent) {
    if (eventDate) Object.assign(previewVars, dateVars(eventDate));
    if (place.trim()) previewVars['장소'] = place.trim();
    else delete previewVars['장소'];
    if (capacity.trim()) previewVars['정원'] = capacityText(capacity.trim());
    else delete previewVars['정원'];
    if (meetTime) previewVars['집합시간'] = meetTime;
    else delete previewVars['집합시간'];
  }
  const previewTitle = renderTemplate(title, previewVars);
  const previewBody = renderTemplate(contentMd, previewVars);
  // 이 글이 쓰는 값과 각각 무엇으로 바뀌는지(비어 있으면 발행이 보류된다).
  const used = placeholderKeys(title, contentMd).map((key) => ({ key, value: previewVars[key] ?? null }));
  // 시각을 실제로 옮겼을 때만(불러온 값과 다를 때만) 카톡 예약 안내를 띄운다.
  const publishAtChanged = loaded && (publishDate !== loadedAt.date || publishTime !== loadedAt.time);

  const backLink = (
    <a
      href="/reservations"
      className="-ml-1.5 inline-flex min-h-tap items-center gap-1 rounded-xl px-1.5 text-[13px] font-semibold text-ink-500 no-underline transition-colors hover:text-ink-900 hover:no-underline"
    >
      <Icon name="chevronRight" size={14} className="rotate-180" />
      예약 큐
    </a>
  );

  if (!loaded) return <CardSkeleton rows={2} label="예약 정보 불러오는 중" />;
  if (loadFailed) {
    return (
      <div className="space-y-4">
        {backLink}
        <Card className="space-y-3">
          <ErrorText>{error || '예약을 불러오지 못했어요.'}</ErrorText>
        </Card>
      </div>
    );
  }
  if (status === 'published' || status === 'publishing')
    return (
      <div className="space-y-4">
        {backLink}
        <Card>
          <InfoText>
            {status === 'publishing'
              ? '지금 카페로 업로드 중인 예약이라 수정할 수 없어요.'
              : '이미 업로드된 예약은 수정할 수 없어요. 변경 사항은 카페 댓글로 안내해 주세요.'}
          </InfoText>
        </Card>
      </div>
    );

  return (
    <div className="space-y-4">
      {backLink}
      <h1 className="text-[22px] font-bold text-ink-900">예약 수정</h1>
      <Card className="space-y-4">
        <Field label="제목" required>
          <Input value={title} onChange={(e) => setTitle(e.target.value)} />
        </Field>
        <Field label="본문">
          <AutoGrowTextarea value={contentMd} onChange={(e) => setContentMd(e.target.value)} />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="업로드 날짜">
            <Input type="date" value={publishDate} onChange={(e) => setPublishDate(e.target.value)} />
          </Field>
          <Field label="업로드 시각">
            <TimeSelect value={publishTime} onChange={setPublishTime} warnEarlyMorning />
          </Field>
        </div>
        {/* 카톡 예약 메시지는 시스템이 모르는 곳(카톡)에 있다 — 여기서 시각을 옮기면 그쪽은 그대로다.
            시각 칸을 건드렸을 때만 나오고, 되돌리면 사라진다. */}
        {publishAtChanged ? (
          <Banner kind="warning">카톡 예약 메시지를 걸어뒀다면 시각을 함께 수정해 주세요.</Banner>
        ) : null}
        {hasEvent ? (
          <div className="space-y-3 rounded-xl border border-ink-100 bg-cream-100/70 p-3.5">
            <div className="text-sm font-semibold text-ink-900">봉사 회차 정보</div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="봉사 일자">
                <Input type="date" value={eventDate} onChange={(e) => setEventDate(e.target.value)} />
              </Field>
              <Field label="집합 시간">
                <TimeSelect value={meetTime} onChange={setMeetTime} />
              </Field>
              <Field label="장소">
                <Input value={place} onChange={(e) => setPlace(e.target.value)} />
              </Field>
              <Field label="정원">
                <Input inputMode="numeric" value={capacity} onChange={(e) => setCapacity(e.target.value.replace(/\D/g, ''))} />
              </Field>
            </div>
          </div>
        ) : null}
        <ErrorText>{error}</ErrorText>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" disabled={busy || !title.trim()} onClick={save}>
            {busy ? '저장 중…' : '저장'}
          </Button>
          <a href="/reservations" className={secondaryButtonLinkClass}>
            취소
          </a>
        </div>
      </Card>

      <Card className="space-y-3">
        <div>
          <h2 className="text-base font-semibold text-ink-900">카페에 나갈 최종 본문</h2>
          <InfoText>위에서 값을 고치면 바로 반영돼요. 업로드 직전에 이 내용으로 올라가요.</InfoText>
        </div>
        {used.length > 0 ? (
          <ul className="space-y-1 text-[13px]">
            {used.map((u) => (
              <li key={u.key} className="flex flex-wrap items-baseline gap-1.5">
                <code className="rounded-lg bg-cream-100 px-1.5 py-0.5 text-ink-700">{`{{${u.key}}}`}</code>
                <span className="text-ink-400">→</span>
                {u.value ? (
                  <span className="text-ink-900">{shortenValue(u.value, 40)}</span>
                ) : (
                  <span className="font-medium text-warning-700">비어 있어요 — 채우지 않으면 업로드되지 않아요</span>
                )}
              </li>
            ))}
          </ul>
        ) : null}
        <div className="rounded-xl border border-ink-100 bg-cream-50 p-3.5 text-sm">
          <div className="font-semibold text-ink-900">{previewTitle || '(제목 없음)'}</div>
          <pre className="mt-2 whitespace-pre-wrap font-sans leading-relaxed text-ink-700">{previewBody || '(본문 없음)'}</pre>
        </div>
      </Card>
    </div>
  );
}
