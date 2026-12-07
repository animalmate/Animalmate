'use client';
import { useEffect, useRef, useState } from 'react';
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
  Banner,
} from '@/components/ui';
import { Icon } from '@/components/icon';
import { Toast } from '@/components/toast';

type Visibility = 'member' | 'staff' | 'board';
const VIS_LABEL: Record<Visibility, string> = { member: '전체 부원', staff: '운영진', board: '회장단' };
const VIS_TONE: Record<Visibility, string> = {
  member: 'bg-success-100 text-success-700',
  staff: 'bg-blue-50 text-blue-700',
  board: 'bg-amber-50 text-amber-700',
};
function VisBadge({ v }: { v: Visibility }) {
  return <span className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold ${VIS_TONE[v]}`}>{VIS_LABEL[v]}</span>;
}

// 공개 범위별 생성 진입점 — 어떤 문서를 넣는지 예시로 안내한다(결정 19).
//
// **회장단 전용을 뒤늦게 열었다**(2026-08-26, 결정 145). 결정 19 는 "운영이 2단계로 충분"이라고
// board 를 UI 에서 감췄는데, 실제로 회장단만 읽어야 하는 문서가 생겼다(홈페이지 사용 안내 —
// 지원자 파기·최종 확정·팀 권한 이야기가 들어 있어 운영진에게 나가면 안 된다).
// 감춰 두면 만들 길만 없는 것이 아니라 **되돌릴 길도 없다**: 이미 board 인 문서를 편집하러 열면
// 드롭다운에 맞는 항목이 없어 빈칸으로 뜨고, 한 번 다른 값을 고르면 회장단으로 못 되돌아간다.
const NEW_KINDS: { visibility: Visibility; title: string; examples: string }[] = [
  // 날짜가 있는 것(총회·MT 등)은 여기 적지 않는다 — 문서는 썩고, 일정은 캘린더에 있으면 챗봇이 알아서 읽는다.
  { visibility: 'member', title: '부원·운영진 공개 문서', examples: '동아리 회칙, 운영진 구성, 가이드북(부원용), 회비 안내 등' },
  { visibility: 'staff', title: '운영진 공개 문서', examples: '운영진 회의록, 가이드북(운영진용), 동아리 행사 기획, 신입기수 면접 안내 등' },
  { visibility: 'board', title: '회장단 전용 문서', examples: '인수인계 자료, 회장단 체크리스트, 신입 모집 운영 판단 기준 등' },
];

interface DocRow {
  id: string;
  title: string;
  visibility: Visibility;
  updatedAt: string;
}
interface PiiFinding {
  label: string;
  sample: string;
}
interface Draft {
  id: string | null;
  title: string;
  contentMd: string;
  visibility: Visibility;
}

export function DocumentsPanel() {
  const [docs, setDocs] = useState<DocRow[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState('');
  const [pii, setPii] = useState<PiiFinding[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [toast, setToast] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  // 불러오는 중과 "정말로 없음"을 구분한다.
  const [loading, setLoading] = useState(true);

  async function load() {
    try {
      const r = await apiGet<{ documents: DocRow[] }>('/api/documents');
      if (r.ok) setDocs(r.data.documents ?? []);
      else setError(errorMessage(r.data.error));
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    void load();
  }, []);

  // 파일 업로드(.md/.txt) — 본문을 채우고, 제목이 비어 있으면 파일명으로.
  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !draft) return;
    const text = await file.text();
    const nameNoExt = file.name.replace(/\.(md|markdown|txt)$/i, '');
    setDraft({ ...draft, contentMd: text, title: draft.title.trim() || nameNoExt });
    setPii(null);
    setError('');
    setToast(`${file.name} 파일을 불러왔어요.`);
  }

  async function openEdit(id: string) {
    setError('');
    setPii(null);
    setOpeningId(id);
    const r = await apiGet<{ document: Draft }>(`/api/documents/${id}`);
    setOpeningId(null);
    if (r.ok) setDraft({ id: r.data.document.id, title: r.data.document.title, contentMd: r.data.document.contentMd, visibility: r.data.document.visibility });
    else setError(errorMessage(r.data.error));
  }

  async function save(piiAck = false) {
    if (!draft) return;
    setError('');
    setPii(null);
    setBusy(true);
    const wasEdit = Boolean(draft.id);
    // 소유는 받지 않는다 — 서버가 생성자(개인) 소유로 둔다. 회장단·시스템관리자는 전체 편집 가능.
    const body = { title: draft.title, contentMd: draft.contentMd, visibility: draft.visibility, piiAck };
    const r = draft.id ? await apiPost(`/api/documents/${draft.id}`, body, 'PATCH') : await apiPost('/api/documents', body);
    setBusy(false);
    if (r.status === 422 && r.data.error === 'pii') {
      setPii((r.data as { findings?: PiiFinding[] }).findings ?? []);
      return;
    }
    if (!r.ok) {
      return setError(errorMessage(r.data.error));
    }
    setDraft(null);
    setToast(wasEdit ? '문서를 수정했어요.' : '문서를 저장했어요.');
    void load();
  }

  async function del(id: string) {
    if (!confirm('이 문서를 삭제할까요? 챗봇 검색에서도 사라져요.')) return;
    setError('');
    setBusy(true);
    const r = await fetch(`/api/documents/${id}`, { method: 'DELETE' });
    setBusy(false);
    if (!r.ok) {
      const d = await r.json().catch(() => ({}));
      setError(errorMessage(d.error, d.message));
      return;
    }
    if (draft?.id === id) setDraft(null);
    setToast('문서를 삭제했어요.');
    void load();
  }

  // ── 에디터 ──────────────────────────────────────────────────────────
  if (draft) {
    const kind = NEW_KINDS.find((k) => k.visibility === draft.visibility);
    return (
      <div className="mx-auto max-w-2xl space-y-4">
        <button
          type="button"
          onClick={() => setDraft(null)}
          className="-ml-1.5 inline-flex min-h-tap items-center gap-1 rounded-xl px-1.5 text-[14px] font-semibold text-ink-500 transition-colors hover:text-ink-900"
        >
          <Icon name="chevronRight" size={16} className="rotate-180" /> 목록으로
        </button>
        <div>
          <h1 className="text-[22px] font-bold text-ink-900">{draft.id ? '문서 수정' : '새 문서'}</h1>
          {kind && !draft.id ? <p className="mt-1 text-[13px] text-ink-500">예: {kind.examples}</p> : null}
        </div>
        {pii ? (
          <Banner kind="warning" title="개인정보로 보이는 내용이 있어요">
            <div className="space-y-1 text-[13px]">
              {pii.map((f, i) => (
                <div key={i}>
                  • {f.label} <span className="text-warning-700/80">({f.sample})</span>
                </div>
              ))}
              <p className="mt-2">회원 명단·연락처·계좌는 챗봇 자료에 넣지 마세요. 그래도 저장하려면 아래 버튼을 눌러주세요.</p>
              <SecondaryButton type="button" className="mt-2" disabled={busy} onClick={() => void save(true)}>
                확인했고 그대로 저장
              </SecondaryButton>
            </div>
          </Banner>
        ) : null}
        <Card className="space-y-4">
          <Field label="제목" required>
            <Input value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} placeholder="예: 회비 안내" />
          </Field>
          <Field
            label="공개 범위"
            hint="부원 공개면 전원이, 운영진 공개면 운영진·회장단이, 회장단 전용이면 회장단만 챗봇에서 검색해요"
          >
            <Select value={draft.visibility} onChange={(e) => setDraft({ ...draft, visibility: e.target.value as Visibility })}>
              <option value="member">부원·운영진 공개</option>
              <option value="staff">운영진 공개</option>
              <option value="board">회장단 전용</option>
            </Select>
          </Field>
          <Field label="내용 (마크다운)" hint="헤딩(##)으로 나누면 챗봇이 더 잘 찾아요. 직접 쓰거나 파일을 올려도 돼요.">
            <div className="mb-2">
              <input ref={fileRef} type="file" accept=".md,.markdown,.txt,text/markdown,text/plain" onChange={onFile} hidden />
              <SecondaryButton type="button" onClick={() => fileRef.current?.click()}>
                <Icon name="layers" size={15} /> 파일 올리기 (.md · .txt)
              </SecondaryButton>
            </div>
            <Textarea
              value={draft.contentMd}
              onChange={(e) => setDraft({ ...draft, contentMd: e.target.value })}
              rows={14}
              placeholder={'## 회비\n한 학기 회비는 2만원이에요.'}
            />
          </Field>
          <ErrorText>{error}</ErrorText>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" disabled={busy || !draft.title.trim()} onClick={() => void save(false)}>
              {busy ? '저장 중…' : '저장'}
            </Button>
            <SecondaryButton type="button" disabled={busy} onClick={() => setDraft(null)}>
              취소
            </SecondaryButton>
            {draft.id ? (
              <DangerButton type="button" disabled={busy} className="ml-auto" onClick={() => void del(draft.id!)}>
                삭제
              </DangerButton>
            ) : null}
          </div>
        </Card>
        <Toast text={toast} onDone={() => setToast('')} />
      </div>
    );
  }

  // ── 목록 ────────────────────────────────────────────────────────────
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-[22px] font-bold text-ink-900">문서</h1>
        <p className="mt-1 text-[13px] leading-relaxed text-ink-500">
          챗봇이 답변 근거로 쓰는 안내 문서예요. 공개 범위를 골라 새로 만들어요.
          <br />
          {/* 총회 날짜가 문서와 캘린더 두 곳에 있으면 한쪽은 반드시 낡는다. 챗봇은 캘린더를 그때그때
              읽으므로(list_club_schedules), 날짜 있는 것은 캘린더 한 곳에만 두는 편이 항상 맞다(결정 86). */}
          <span>
            <b className="font-semibold text-ink-700">일정 관련 정보는 캘린더에만 저장하세요.</b> 문서에도 적으면 한쪽이 낡아 챗봇이 틀린 날짜를 답해요.
          </span>
          <br />
          <span>부원 명단·연락처 같은 개인정보는 넣지 마세요(챗봇 자료가 아니라 회원 관리·드라이브에서 다뤄요).</span>
        </p>
      </div>

      {/* 공개 범위별 생성 진입점 */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {NEW_KINDS.map((k) => (
          <button
            key={k.visibility}
            type="button"
            onClick={() => setDraft({ id: null, title: '', contentMd: '', visibility: k.visibility })}
            className="group rounded-2xl text-left"
          >
            <Card className="flex h-full items-start gap-3 transition-all duration-150 group-hover:border-blue-300 group-hover:shadow-raised">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600 transition-colors group-hover:bg-blue-100">
                <Icon name="plus" size={18} />
              </span>
              <span className="min-w-0">
                <strong className="block text-[15px] font-semibold text-ink-900">{k.title}</strong>
                <span className="mt-0.5 block text-[12px] leading-relaxed text-ink-500">{k.examples}</span>
              </span>
            </Card>
          </button>
        ))}
      </div>

      {error ? <ErrorText>{error}</ErrorText> : null}

      {loading ? (
        <CardSkeleton rows={3} label="문서 목록 불러오는 중" />
      ) : docs.length === 0 ? (
        <EmptyState icon="layers" title="아직 문서가 없어요." description="위에서 공개 범위를 골라 첫 문서를 만들어 보세요." />
      ) : (
        <div className="space-y-2">
          {docs.map((d) => (
            <Card key={d.id} className="flex items-center gap-2 transition-colors hover:border-blue-300">
              <button
                type="button"
                disabled={openingId !== null}
                onClick={() => void openEdit(d.id)}
                className="min-h-tap min-w-0 flex-1 rounded-xl text-left disabled:opacity-60"
              >
                <strong className="block truncate text-[15px] font-semibold text-ink-900">
                  {openingId === d.id ? `${d.title} (불러오는 중…)` : d.title}
                </strong>
                <span className="text-[12px] tabular-nums text-ink-500">
                  {new Date(d.updatedAt).toLocaleDateString('ko-KR')} 수정
                </span>
              </button>
              <VisBadge v={d.visibility} />
              <button
                type="button"
                disabled={busy}
                onClick={() => void del(d.id)}
                aria-label={`${d.title} 삭제`}
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-ink-500 transition-colors hover:bg-coral-50 hover:text-coral-600 disabled:opacity-40"
              >
                <Icon name="trash" size={16} />
              </button>
            </Card>
          ))}
        </div>
      )}
      <Toast text={toast} onDone={() => setToast('')} />
    </div>
  );
}
