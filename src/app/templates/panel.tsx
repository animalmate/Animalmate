'use client';
import { HelpButton } from '@/components/help-button';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { apiGet, apiPost, errorMessage } from '@/lib/api';
import {
  Button,
  Card,
  CardSkeleton,
  DangerButton,
  EmptyState,
  ErrorText,
  Field,
  Input,
  SecondaryButton,
  Select,
} from '@/components/ui';
import { Icon } from '@/components/icon';
import { Modal } from '@/components/modal';
import { AutoGrowTextarea } from '@/components/auto-grow-textarea';
import { TimeSelect } from '@/components/time-select';
import { Toast } from '@/components/toast';
import { PLACEHOLDERS, capacityText, findPlaceholder } from '@/publishing/placeholder-catalog';
import { placeholderKeys, renderTemplate } from '@/publishing/template-render';

interface Template {
  id: string;
  ownerType: string;
  ownerId: string | null;
  teamName: string | null;
  name: string;
  titleTemplate: string;
  bodyTemplate: string;
  defaultPlace: string | null;
  defaultCapacity: number | null;
  defaultMeetTime: string | null;
  defaultPublishTime: string | null;
  /** 서버가 판정해 내려준다. 목록에는 불러다 쓸 수 있는 양식이 모두 오지만 고칠 수 있는 것은 일부다. */
  canEdit: boolean;
}
interface Team {
  id: string;
  name: string;
}

const OWNER_LABEL: Record<string, string> = { personal: '개인', team: '팀', global: '공용' };

function ownerText(t: Template): string {
  if (t.ownerType === 'team') return `팀 · ${t.teamName ?? '알 수 없음'}`;
  return OWNER_LABEL[t.ownerType] ?? t.ownerType;
}

/** 미리보기용 예시 값. 양식에 기본값이 있으면 그 값을, 없으면 안내 목록의 예시를 쓴다. */
function exampleVars(meetTime: string, capacity: string): Record<string, string> {
  const vars = Object.fromEntries(PLACEHOLDERS.map((p) => [p.key, p.example]));
  if (meetTime) vars['집합시간'] = meetTime;
  if (capacity) vars['정원'] = capacityText(capacity);
  return vars;
}

/** 발행 워커와 같은 모양의 {{키}} 를 찾는다(template-render 의 규칙과 맞춘다). */
const TOKEN_RE = /\{\{\s*([^}\s]+)\s*\}\}/g;

/**
 * 양식 글을 예시 값으로 채워 보여 준다. 채워지는 자리는 옅은 파란 바탕으로 칠해
 * "여기는 예약할 때 바뀐다"가 보이게 하고, 목록에 없는 이름은 그대로 두고 경고색을 입힌다.
 */
function previewNodes(text: string, vars: Record<string, string>): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(TOKEN_RE)) {
    const at = m.index ?? 0;
    if (at > last) out.push(text.slice(last, at));
    const key = m[1]!;
    out.push(
      Object.hasOwn(vars, key) ? (
        <mark key={`${at}-${key}`} className="rounded bg-blue-100 px-0.5 text-blue-800">
          {vars[key]}
        </mark>
      ) : (
        <mark key={`${at}-${key}`} className="rounded bg-amber-100 px-0.5 text-amber-700">
          {m[0]}
        </mark>
      )
    );
    last = at + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function TemplatesPanel({ isBoard = false }: { isBoard?: boolean }) {
  const [templates, setTemplates] = useState<Template[]>([]);
  const [teams, setTeams] = useState<Team[]>([]);
  // 목록이 기본 화면이고, 양식 하나를 열면 편집 화면으로 바뀐다(새 양식이면 editingId 가 null).
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [ownerType, setOwnerType] = useState('personal');
  const [teamId, setTeamId] = useState('');
  const [name, setName] = useState('');
  const [titleTemplate, setTitleTemplate] = useState('');
  const [bodyTemplate, setBodyTemplate] = useState('');
  const [defaultPlace, setDefaultPlace] = useState('');
  const [defaultCapacity, setDefaultCapacity] = useState('');
  const [defaultMeetTime, setDefaultMeetTime] = useState('');
  const [defaultPublishTime, setDefaultPublishTime] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Template | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [toast, setToast] = useState('');
  const nameRef = useRef<HTMLInputElement>(null);

  // '값 넣기' 버튼이 어느 칸에 넣을지 — 마지막으로 커서가 있던 칸. 처음에는 본문이다.
  // 본문 칸은 AutoGrowTextarea 가 자기 ref 를 쓰므로 ref 를 넘기지 않고 초점 이벤트로 요소를 잡는다.
  const lastFieldRef = useRef<'title' | 'body'>('body');
  const titleElRef = useRef<HTMLInputElement | null>(null);
  const bodyElRef = useRef<HTMLTextAreaElement | null>(null);

  // 불러오는 중과 "정말로 없음"을 구분한다.
  const [loading, setLoading] = useState(true);

  async function load() {
    try {
      const [t, tm] = await Promise.all([
        apiGet<{ templates: Template[] }>('/api/templates'),
        apiGet<{ teams: Team[] }>('/api/teams'),
      ]);
      if (t.ok) setTemplates(t.data.templates ?? []);
      else setError(errorMessage(t.data.error));
      if (tm.ok) setTeams(tm.data.teams ?? []);
      else setError(errorMessage(tm.data.error));
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    void load();
  }, []);

  function fillForm(t: Template | null) {
    setEditingId(t?.id ?? null);
    setOwnerType(t?.ownerType ?? 'personal');
    setTeamId(t?.ownerType === 'team' ? (t.ownerId ?? '') : '');
    setName(t?.name ?? '');
    setTitleTemplate(t?.titleTemplate ?? '');
    setBodyTemplate(t?.bodyTemplate ?? '');
    setDefaultPlace(t?.defaultPlace ?? '');
    setDefaultCapacity(t?.defaultCapacity != null ? String(t.defaultCapacity) : '');
    setDefaultMeetTime(t?.defaultMeetTime ?? '');
    setDefaultPublishTime(t?.defaultPublishTime ?? '');
    setError('');
    lastFieldRef.current = 'body';
  }

  function openEditor(t: Template | null) {
    fillForm(t);
    setEditorOpen(true);
    if (typeof window !== 'undefined') window.scrollTo({ top: 0 });
    if (!t) setTimeout(() => nameRef.current?.focus(), 50);
  }

  function closeEditor() {
    setEditorOpen(false);
    fillForm(null);
  }

  /** 커서 자리에 {{키}} 를 넣는다. 중괄호를 손으로 치다 틀리는 일을 없앤다. */
  function insertPlaceholder(key: string) {
    const token = `{{${key}}}`;
    const which = lastFieldRef.current;
    const el = which === 'title' ? titleElRef.current : bodyElRef.current;
    const value = which === 'title' ? titleTemplate : bodyTemplate;
    const start = el?.selectionStart ?? value.length;
    const end = el?.selectionEnd ?? value.length;
    const next = value.slice(0, start) + token + value.slice(end);
    if (which === 'title') setTitleTemplate(next);
    else setBodyTemplate(next);
    requestAnimationFrame(() => {
      if (!el) return;
      el.focus();
      const pos = start + token.length;
      el.setSelectionRange(pos, pos);
    });
  }

  async function save() {
    setError('');
    setBusy(true);
    const wasEdit = editingId !== null;
    const fields = {
      name: name.trim(),
      titleTemplate: titleTemplate.trim(),
      bodyTemplate: bodyTemplate.trim(),
      defaultPlace: defaultPlace.trim(),
      defaultCapacity,
      defaultMeetTime,
      defaultPublishTime,
    };
    const r = editingId
      ? await apiPost(`/api/templates/${editingId}`, fields, 'PATCH')
      : await apiPost('/api/templates', {
          ownerType,
          ownerId: ownerType === 'team' ? teamId : undefined,
          ...fields,
        });
    setBusy(false);
    if (!r.ok) return setError(errorMessage(r.data.error, r.data.message));
    closeEditor();
    setToast(wasEdit ? '양식을 수정했어요.' : '새 양식을 저장했어요.');
    void load();
  }

  async function confirmRemove() {
    if (!deleteTarget) return;
    setDeleteError('');
    setDeleting(true);
    try {
      const res = await fetch(`/api/templates/${deleteTarget.id}`, { method: 'DELETE' });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        setDeleteError(errorMessage(d.error, d.message));
        return;
      }
      if (editingId === deleteTarget.id) closeEditor();
      setDeleteTarget(null);
      setToast('양식을 삭제했어요.');
      void load();
    } catch {
      setDeleteError('연결을 확인한 뒤 다시 시도해 주세요.');
    } finally {
      setDeleting(false);
    }
  }

  const canSave = !!name.trim() && !!titleTemplate.trim() && (editingId !== null || ownerType !== 'team' || !!teamId);
  const unknownKeys = placeholderKeys(titleTemplate, bodyTemplate).filter((k) => !findPlaceholder(k));
  const vars = exampleVars(defaultMeetTime, defaultCapacity);

  const deleteModal = deleteTarget ? (
    <Modal
      title="양식을 삭제할까요?"
      onClose={() => {
        if (!deleting) setDeleteTarget(null);
      }}
      footer={
        <div className="flex justify-end gap-2">
          <SecondaryButton type="button" disabled={deleting} onClick={() => setDeleteTarget(null)}>
            취소
          </SecondaryButton>
          <DangerButton type="button" disabled={deleting} onClick={() => void confirmRemove()}>
            {deleting ? '삭제 중…' : '삭제'}
          </DangerButton>
        </div>
      }
    >
      <div className="space-y-3 text-sm leading-relaxed text-ink-700">
        <p>
          <strong className="text-ink-900">{deleteTarget.name}</strong> 양식을 지워요. 이미 만든 예약은 그대로 남아요.
        </p>
        <ErrorText>{deleteError}</ErrorText>
      </div>
    </Modal>
  ) : null;

  // ── 편집 화면 ─────────────────────────────────────────────────────────
  if (editorOpen) {
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={closeEditor}
          className="-ml-1.5 inline-flex min-h-tap items-center gap-1 rounded-xl px-1.5 text-[14px] font-semibold text-ink-500 transition-colors hover:text-ink-900"
        >
          <Icon name="chevronRight" size={16} className="rotate-180" /> 양식 목록
        </button>
        <div className="flex items-center justify-between gap-2">
          <h1 className="text-[22px] font-bold text-ink-900">{editingId ? '양식 수정' : '새 양식'}</h1>
          <HelpButton screen="templates" />
        </div>

        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,380px)]">
          <Card className="space-y-5">
            <Field label="양식 이름" required hint="예약을 만들 때 이 이름으로 골라요.">
              <Input ref={nameRef} value={name} onChange={(e) => setName(e.target.value)} placeholder="예: 양주 쉼터 정기 봉사" />
            </Field>

            {/* 회차마다 바뀌는 값은 버튼으로 넣는다 — 커서가 있던 칸(제목·본문)의 그 자리에 들어간다. */}
            <div className="space-y-2 rounded-xl border border-blue-100 bg-blue-50/50 p-3.5">
              <p className="text-[13px] font-semibold text-ink-900">
                회차마다 바뀌는 값 넣기
                <span className="ml-1.5 font-normal text-ink-500">누르면 커서가 있던 자리에 들어가요</span>
              </p>
              <div className="flex flex-wrap gap-1.5">
                {PLACEHOLDERS.map((p) => (
                  <button
                    key={p.key}
                    type="button"
                    // 누르는 순간 입력칸의 초점·커서가 버튼으로 옮겨 가지 않게 막는다.
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => insertPlaceholder(p.key)}
                    title={`예: ${p.example} · ${p.from}`}
                    className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-blue-200 bg-white px-2.5 text-[13px] font-semibold text-blue-700 transition-colors hover:border-blue-400 hover:bg-blue-50"
                  >
                    <Icon name="plus" size={13} />
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            <Field label="공지 제목" required>
              <Input
                value={titleTemplate}
                onChange={(e) => setTitleTemplate(e.target.value)}
                onFocus={(e) => {
                  lastFieldRef.current = 'title';
                  titleElRef.current = e.currentTarget;
                }}
                placeholder="예: 양주 쉼터 정기 봉사 안내 (날짜는 위 버튼으로 넣어요)"
              />
            </Field>
            <Field label="공지 본문">
              <AutoGrowTextarea
                minRows={8}
                value={bodyTemplate}
                onChange={(e) => setBodyTemplate(e.target.value)}
                onFocus={(e) => {
                  lastFieldRef.current = 'body';
                  bodyElRef.current = e.currentTarget;
                }}
                placeholder={'예:\n양주 쉼터 봉사 안내드려요.\n날짜·집합 시간·정원·팀장단 연락처는 위 버튼으로 넣어요.'}
              />
            </Field>

            {unknownKeys.length > 0 ? (
              <p className="rounded-xl border border-amber-300/70 bg-amber-50 px-3.5 py-2.5 text-[13px] leading-relaxed text-amber-700">
                <strong>{unknownKeys.map((k) => `{{${k}}}`).join(', ')}</strong> 는 채울 수 있는 값이 아니에요. 오타라면 지우고
                위 버튼으로 다시 넣어 주세요. 그대로 두면 그 예약은 업로드되지 않아요.
              </p>
            ) : null}

            <div className="space-y-3 rounded-xl border border-ink-100 bg-cream-50 p-4">
              <div>
                <p className="text-sm font-semibold text-ink-900">예약할 때 미리 채워질 값</p>
                <p className="mt-0.5 text-[13px] leading-relaxed text-ink-500">
                  넣어 두면 예약을 만들 때 봉사 일자와 업로드 날짜만 고르면 돼요. 회차마다 다르면 그때 고치면 돼요.
                </p>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="봉사 장소" hint="비우면 예약이 완성 처리되지 않아요(공지 본문에는 직접 적으세요)">
                  <Input value={defaultPlace} onChange={(e) => setDefaultPlace(e.target.value)} placeholder="양주 쉼터" />
                </Field>
                <Field label="정원">
                  <Input
                    inputMode="numeric"
                    value={defaultCapacity}
                    onChange={(e) => setDefaultCapacity(e.target.value.replace(/\D/g, ''))}
                    placeholder="20"
                  />
                </Field>
                <Field label="집합 시간">
                  <TimeSelect value={defaultMeetTime} onChange={setDefaultMeetTime} />
                </Field>
                <Field label="업로드 시각" hint="봉사 며칠 전에 올릴지는 예약에서 날짜로 골라요">
                  <TimeSelect value={defaultPublishTime} onChange={setDefaultPublishTime} warnEarlyMorning />
                </Field>
              </div>
            </div>

            {editingId === null ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="누가 쓰는 양식인가요">
                  <Select value={ownerType} onChange={(e) => setOwnerType(e.target.value)}>
                    <option value="personal">나만(개인)</option>
                    <option value="team">우리 팀</option>
                    {isBoard ? <option value="global">모두(공용, 회장단만)</option> : null}
                  </Select>
                </Field>
                {ownerType === 'team' ? (
                  <Field label="팀" required>
                    <Select value={teamId} loading={loading} onChange={(e) => setTeamId(e.target.value)}>
                      <option value="">선택</option>
                      {teams.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </Select>
                  </Field>
                ) : null}
              </div>
            ) : null}

            <ErrorText>{error}</ErrorText>
            <div className="flex flex-wrap gap-2 border-t border-ink-100 pt-4">
              <Button type="button" disabled={busy || !canSave} onClick={save}>
                {busy ? '저장 중…' : editingId ? '수정 저장' : '저장'}
              </Button>
              <SecondaryButton type="button" disabled={busy} onClick={closeEditor}>
                취소
              </SecondaryButton>
            </div>
          </Card>

          {/* 미리보기 — 예약할 때 채워질 자리를 예시 값으로 채워 보여 준다. */}
          <div className="lg:sticky lg:top-20">
            <Card className="space-y-3">
              <div>
                <p className="text-sm font-semibold text-ink-900">카페에 이렇게 올라가요</p>
                <p className="mt-0.5 text-[13px] leading-relaxed text-ink-500">
                  <mark className="rounded bg-blue-100 px-0.5 text-blue-800">파란 부분</mark>은 예시예요. 예약할 때 실제
                  날짜·시간으로 바뀌어요.
                </p>
              </div>
              <div className="space-y-2 rounded-xl border border-ink-200 bg-cream-25 p-4">
                <p className="text-[15px] font-bold leading-snug text-ink-900">
                  {titleTemplate.trim() ? previewNodes(titleTemplate, vars) : <span className="font-normal text-ink-400">(제목)</span>}
                </p>
                <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-ink-700">
                  {bodyTemplate.trim() ? previewNodes(bodyTemplate, vars) : <span className="text-ink-400">(본문)</span>}
                </p>
              </div>
            </Card>
          </div>
        </div>
        {deleteModal}
        <Toast text={toast} onDone={() => setToast('')} />
      </div>
    );
  }

  // ── 목록 화면 ─────────────────────────────────────────────────────────
  const listVars = (t: Template) => exampleVars(t.defaultMeetTime ?? '', t.defaultCapacity != null ? String(t.defaultCapacity) : '');

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-[22px] font-bold text-ink-900">템플릿</h1>
            <HelpButton screen="templates" />
          </div>
          <p className="mt-1 text-[13px] leading-relaxed text-ink-500">
            예약을 만들 때 불러다 쓰는 공지 양식이에요. 날짜·시간처럼 회차마다 바뀌는 값은 예약할 때 채워져요.
          </p>
        </div>
        <Button type="button" onClick={() => openEditor(null)}>
          <Icon name="plus" size={16} />새 양식
        </Button>
      </div>

      <ErrorText>{error}</ErrorText>

      {loading ? (
        <CardSkeleton rows={3} label="양식 목록 불러오는 중" />
      ) : templates.length === 0 ? (
        <EmptyState
          icon="doc"
          title="아직 저장된 양식이 없어요."
          description="자주 올리는 공지를 양식으로 만들어 두면, 예약할 때 날짜만 고르면 돼요."
          action={
            <Button type="button" onClick={() => openEditor(null)}>
              <Icon name="plus" size={16} />첫 양식 만들기
            </Button>
          }
        />
      ) : (
        <ul className="grid gap-3 md:grid-cols-2">
          {templates.map((t) => {
            const unknown = placeholderKeys(t.titleTemplate, t.bodyTemplate).filter((k) => !findPlaceholder(k));
            const defaults = [
              t.defaultPlace,
              t.defaultCapacity != null ? `정원 ${t.defaultCapacity}명` : null,
              t.defaultMeetTime ? `집합 ${t.defaultMeetTime}` : null,
              t.defaultPublishTime ? `업로드 ${t.defaultPublishTime}` : null,
            ].filter(Boolean);
            return (
              <li key={t.id}>
                <Card className="flex h-full flex-col gap-3">
                  <div className="flex items-start justify-between gap-2">
                    <strong className="min-w-0 text-base font-bold text-ink-900">{t.name}</strong>
                    <span className="shrink-0 rounded-full bg-cream-100 px-2.5 py-0.5 text-xs font-semibold text-ink-700">
                      {ownerText(t)}
                    </span>
                  </div>
                  <div className="rounded-xl bg-cream-50 px-3.5 py-2.5">
                    <p className="text-[12px] font-semibold text-ink-500">제목 예시</p>
                    <p className="mt-0.5 text-sm font-semibold leading-snug text-ink-900">
                      {renderTemplate(t.titleTemplate, listVars(t))}
                    </p>
                  </div>
                  {defaults.length > 0 ? (
                    <p className="text-[13px] leading-relaxed text-ink-500">{defaults.join(' · ')}</p>
                  ) : null}
                  {unknown.length > 0 ? (
                    <p className="flex items-start gap-1.5 text-[13px] font-semibold text-amber-700">
                      <Icon name="alert" size={14} className="mt-0.5 shrink-0" />
                      오타 의심: {unknown.map((k) => `{{${k}}}`).join(', ')}
                    </p>
                  ) : null}
                  <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">
                    {t.canEdit ? (
                      <>
                        <SecondaryButton type="button" onClick={() => openEditor(t)}>
                          <Icon name="edit" size={15} /> 수정
                        </SecondaryButton>
                        <DangerButton
                          type="button"
                          onClick={() => {
                            setDeleteError('');
                            setDeleteTarget(t);
                          }}
                        >
                          삭제
                        </DangerButton>
                      </>
                    ) : (
                      // 고칠 수 없어도 목록에는 남는다 — 예약 만들 때 불러다 쓸 수 있기 때문이다.
                      // 왜 못 고치는지를 적어 준다(그냥 버튼만 없으면 고장으로 보인다).
                      <span className="rounded-full bg-ink-100 px-2.5 py-1 text-xs font-medium text-ink-700">
                        {t.ownerType === 'global' ? '공용 양식이라 읽기만 해요' : t.ownerType === 'team' ? '다른 팀 양식이라 읽기만 해요' : '읽기만 해요'}
                      </span>
                    )}
                  </div>
                </Card>
              </li>
            );
          })}
        </ul>
      )}
      {deleteModal}
      <Toast text={toast} onDone={() => setToast('')} />
    </div>
  );
}
