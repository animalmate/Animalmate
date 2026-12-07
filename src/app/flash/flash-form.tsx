'use client';
// 번개 열기·고치기 폼. 게시판(새로 열기)과 상세(고치기)가 같은 것을 쓴다 —
// 두 벌로 두면 칸 하나를 더할 때 한쪽만 고쳐지고, 그 사실은 사용자가 먼저 발견한다.
import { useState } from 'react';
import { apiPost, errorMessage } from '@/lib/api';
import { Button, SecondaryButton, Field, Input, Textarea, ErrorText, InfoText } from '@/components/ui';
import { Modal } from '@/components/modal';
import { TimeSelect } from '@/components/time-select';
import { CoHostPicker, type CoHost } from './co-host-picker';

export interface FlashDraft {
  title: string;
  meetDate: string;
  meetTime: string;
  place: string;
  details: string;
  capacity: string; // 빈 칸 = 인원 제한 없음
  /** 'YYYY-MM-DDTHH:MM'(KST 벽시계). 빈 칸 = 올라간 때부터 바로 신청을 받는다. */
  signupOpenAt: string;
  coHosts: CoHost[];
}

export function emptyDraft(): FlashDraft {
  return { title: '', meetDate: '', meetTime: '', place: '', details: '', capacity: '', signupOpenAt: '', coHosts: [] };
}

/**
 * 번개 열기·고치기 팝업.
 *
 * **팝업까지 이 컴포넌트가 그리는 이유**: 저장 버튼이 `Modal` 의 **바닥 줄**에 있어야 한다.
 * 폼을 팝업 본문에 넣기만 하면 버튼이 스크롤 상자 안으로 들어가, 화면에 보이는 바닥 버튼은
 * `Modal` 기본값인 `닫기` 하나가 된다 — 채워 놓고 스크롤을 내려야 저장을 찾는다(QA 캡처에서 그랬다).
 * 바닥 줄을 채우려면 버튼이 저장 상태(`busy`)를 알아야 하고, 그 상태는 여기에 있다.
 *
 * @param id      주면 그 번개를 고친다(PATCH). 없으면 새로 연다(POST).
 * @param onDone  저장이 끝난 뒤. 새로 연 경우 만들어진 상태(pending|open)를 함께 준다 —
 *                부원에게는 "승인 대기"라는 사실이 결과의 전부라 화면이 그걸 말해 줘야 한다.
 */
export function FlashForm({
  id,
  initial,
  onDone,
  onCancel,
}: {
  id?: string;
  initial: FlashDraft;
  onDone: (status?: string) => void;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState<FlashDraft>(initial);
  // 신청 시작 날짜·시각을 두 칸으로 나눠 입력한다(06-DESIGN §8 — datetime-local 대신 날짜 + TimeSelect).
  const [openDate, setOpenDate] = useState(() => initial.signupOpenAt.split('T')[0] ?? '');
  const [openTime, setOpenTime] = useState(() => (initial.signupOpenAt.split('T')[1] ?? '').slice(0, 5));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof FlashDraft>(k: K, v: FlashDraft[K]) => setDraft((d) => ({ ...d, [k]: v }));

  async function save() {
    setError('');
    if ((openDate && !openTime) || (!openDate && openTime)) {
      return setError('신청 시작 날짜와 시각을 함께 골라 주세요.');
    }
    const composedOpenAt = openDate && openTime ? `${openDate}T${openTime}` : null;
    setBusy(true);
    const body = {
      title: draft.title,
      meetDate: draft.meetDate,
      meetTime: draft.meetTime || null,
      place: draft.place || null,
      details: draft.details || null,
      capacity: draft.capacity === '' ? null : Number(draft.capacity),
      // 화면이 준 벽시계를 그대로 넘긴다 — KST 로 못 박아 읽는 것은 서버 한 곳뿐이다
      // (`normalizeSignupOpenAt`). 여기서 ISO 로 바꾸면 브라우저 시간대가 끼어든다.
      signupOpenAt: composedOpenAt,
      coHostIds: draft.coHosts.map((c) => c.userId),
    };
    const r = id ? await apiPost(`/api/flash/${id}`, body, 'PATCH') : await apiPost<{ status: string }>('/api/flash', body);
    setBusy(false);
    if (!r.ok) {
      // 서버가 사람 말로 준 사유(bad_input)를 그대로 보여 준다 — 사용자가 고칠 수 있는 입력 오류다.
      return setError((r.data as { message?: string }).message ?? errorMessage(r.data.error));
    }
    onDone((r.data as { status?: string }).status);
  }

  const footer = (
    <div className="space-y-2">
      <ErrorText>{error}</ErrorText>
      <div className="flex gap-2">
        <SecondaryButton type="button" onClick={onCancel} disabled={busy} className="flex-1">
          그만두기
        </SecondaryButton>
        <Button type="button" onClick={save} disabled={busy} className="flex-[2]">
          {busy ? '저장 중…' : id ? '저장' : '번개 열기'}
        </Button>
      </div>
    </div>
  );

  return (
    <Modal title={id ? '번개 고치기' : '번개 열기'} onClose={onCancel} size="lg" footer={footer}>
    <div className="space-y-4">
      <Field label="무슨 번개인가요" required>
        <Input
          value={draft.title}
          onChange={(e) => set('title', e.target.value)}
          placeholder="예: 홍대 방탈출 번개"
          maxLength={100}
        />
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="날짜" required>
          <Input type="date" value={draft.meetDate} onChange={(e) => set('meetDate', e.target.value)} />
        </Field>
        <Field label="만나는 시각" hint="아직 안 정했으면 비워 두세요">
          <TimeSelect value={draft.meetTime} onChange={(v) => set('meetTime', v)} />
        </Field>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="어디서" hint="장소가 정해지면 채워 주세요">
          <Input
            value={draft.place}
            onChange={(e) => set('place', e.target.value)}
            placeholder="예: 홍대입구역 3번 출구"
            maxLength={200}
          />
        </Field>
        <Field label="정원" hint="비워 두면 인원 제한이 없어요">
          <Input
            inputMode="numeric"
            placeholder="예: 6"
            value={draft.capacity}
            onChange={(e) => set('capacity', e.target.value.replace(/\D/g, '').slice(0, 3))}
          />
        </Field>
      </div>

      <div className="space-y-1.5">
        <span className="block text-sm font-semibold text-ink-900">신청 시작</span>
        <div className="grid gap-3 sm:grid-cols-2">
          <Input
            type="date"
            aria-label="신청 시작 날짜"
            value={openDate}
            onChange={(e) => setOpenDate(e.target.value)}
          />
          <TimeSelect value={openTime} onChange={setOpenTime} />
        </div>
        <span className="block text-[13px] text-ink-500">
          비워 두면 올리는 즉시 신청을 받아요. 시각을 정하면 그때까지 아무도 못 보내요.
        </span>
      </div>

      <Field label="세부 내용" hint="회비·준비물·고를 것(방탈출 테마 등)을 적어 두면 신청할 때 물어볼 일이 줄어요">
        <Textarea
          rows={5}
          value={draft.details}
          onChange={(e) => set('details', e.target.value)}
          maxLength={4000}
          placeholder={'예)\n테마는 1·2·3 중에 고르시면 돼요.\n인당 2만원, 현장에서 각자 결제해요.'}
        />
      </Field>

      <Field label="함께 여는 사람" hint="넣은 사람도 신청 쪽지를 보고 답할 수 있어요">
        <CoHostPicker value={draft.coHosts} onChange={(v) => set('coHosts', v)} disabled={busy} />
      </Field>

      {!id ? (
        <InfoText>
          정원이 차도 신청은 계속 받아요 — 뒤에 온 사람은 대기 번호를 받고, 앞사람이 취소하면 자동으로 올라가요.
          자리가 금방 찰 것 같으면 <strong>신청 시작</strong>을 정해 두세요. 모두가 같은 시각에 출발해요.
        </InfoText>
      ) : null}
    </div>
    </Modal>
  );
}
