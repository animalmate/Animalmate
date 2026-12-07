'use client';
import { HelpButton } from '@/components/help-button';
import { useEffect, useRef, useState } from 'react';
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
import { AutoGrowTextarea } from '@/components/auto-grow-textarea';
import { TimeSelect } from '@/components/time-select';
import { Toast } from '@/components/toast';
import { PLACEHOLDERS, findPlaceholder } from '@/publishing/placeholder-catalog';
import { placeholderKeys } from '@/publishing/template-render';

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

export function TemplatesPanel({ isBoard = false }: { isBoard?: boolean }) {
  const [templates, setTemplates] = useState<Template[]>([]);
  const [teams, setTeams] = useState<Team[]>([]);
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
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [toast, setToast] = useState('');
  const nameRef = useRef<HTMLInputElement>(null);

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

  function resetForm() {
    setEditingId(null);
    setOwnerType('personal');
    setTeamId('');
    setName('');
    setTitleTemplate('');
    setBodyTemplate('');
    setDefaultPlace('');
    setDefaultCapacity('');
    setDefaultMeetTime('');
    setDefaultPublishTime('');
  }

  function startEdit(t: Template) {
    setEditingId(t.id);
    setOwnerType(t.ownerType);
    setTeamId(t.ownerType === 'team' ? (t.ownerId ?? '') : '');
    setName(t.name);
    setTitleTemplate(t.titleTemplate);
    setBodyTemplate(t.bodyTemplate);
    setDefaultPlace(t.defaultPlace ?? '');
    setDefaultCapacity(t.defaultCapacity != null ? String(t.defaultCapacity) : '');
    setDefaultMeetTime(t.defaultMeetTime ?? '');
    setDefaultPublishTime(t.defaultPublishTime ?? '');
    setError('');
    if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
    setTimeout(() => nameRef.current?.focus(), 100);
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
    resetForm();
    setToast(wasEdit ? '양식을 수정했어요.' : '새 양식을 저장했어요.');
    void load();
  }

  async function remove(t: Template) {
    if (typeof window !== 'undefined' && !window.confirm(`"${t.name}" 양식을 삭제할까요?`)) return;
    setError('');
    setDeletingId(t.id);
    const res = await fetch(`/api/templates/${t.id}`, { method: 'DELETE' });
    setDeletingId(null);
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      setError(errorMessage(d.error, d.message));
      return;
    }
    if (editingId === t.id) resetForm();
    setToast('양식을 삭제했어요.');
    void load();
  }

  const canSave = !!name.trim() && !!titleTemplate.trim() && (editingId !== null || ownerType !== 'team' || !!teamId);
  const usedKeys = placeholderKeys(titleTemplate, bodyTemplate); // 작성 중인 양식이 쓰는 값(오타 확인용)

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-[22px] font-bold text-ink-900">템플릿</h1>
        <HelpButton screen="templates" />
      </div>
      <Card className={`space-y-4 transition-colors ${editingId ? 'border-blue-300 ring-1 ring-blue-100' : ''}`}>
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-base font-semibold text-ink-900">{editingId ? '양식 수정' : '새 양식'}</h2>
          {editingId ? (
            <span className="rounded-full bg-blue-50 px-2.5 py-0.5 text-xs font-semibold text-blue-700">수정 중</span>
          ) : null}
        </div>
        <div className="rounded-xl border border-ink-100 bg-cream-100/70 p-3.5">
          <div className="text-sm font-semibold text-ink-900">회차마다 달라지는 값은 이렇게 적어 두세요</div>
          <p className="mt-0.5 text-xs text-ink-500">
            아래 표시를 본문에 그대로 쓰면 공지가 나갈 때 실제 값으로 바뀌어요. 장소처럼 늘 같은 내용은 그냥 적어 주세요.
          </p>
          <ul className="mt-2.5 grid gap-1.5 text-[13px] sm:grid-cols-2">
            {PLACEHOLDERS.map((p) => (
              <li key={p.key} className="flex flex-wrap items-baseline gap-x-1.5">
                <code className="rounded-lg bg-white px-1.5 py-0.5 text-ink-700">{`{{${p.key}}}`}</code>
                <span className="font-medium text-ink-900">{p.label}</span>
                <span className="text-ink-500">예: {p.example}</span>
              </li>
            ))}
          </ul>
        </div>
        <Field label="소유" hint={editingId !== null ? '수정할 때는 소유를 바꿀 수 없어요.' : undefined}>
          <Select value={ownerType} onChange={(e) => setOwnerType(e.target.value)} disabled={editingId !== null}>
            <option value="personal">개인</option>
            <option value="team">팀</option>
            {isBoard ? <option value="global">공용(회장단만)</option> : null}
          </Select>
        </Field>
        {ownerType === 'team' ? (
          <Field label="팀" required>
            <Select value={teamId} loading={loading} onChange={(e) => setTeamId(e.target.value)} disabled={editingId !== null}>
              <option value="">선택</option>
              {teams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </Select>
          </Field>
        ) : null}
        <Field label="양식 이름" required>
          <Input ref={nameRef} value={name} onChange={(e) => setName(e.target.value)} placeholder="정기 봉사 공지" />
        </Field>
        <Field label="제목 양식" required>
          <Input value={titleTemplate} onChange={(e) => setTitleTemplate(e.target.value)} placeholder="{{간결_날짜}} 정기 봉사 안내" />
        </Field>
        <Field label="본문 양식">
          <AutoGrowTextarea
            minRows={8}
            value={bodyTemplate}
            onChange={(e) => setBodyTemplate(e.target.value)}
            placeholder={'{{전체_날짜}} 양주 쉼터 봉사\n집합 {{집합시간}} / 정원 {{정원}}\n\n문의:\n{{팀장단}}'}
          />
        </Field>
        <div className="rounded-xl border border-ink-100 bg-cream-100/70 p-3.5">
          <div className="text-sm font-semibold text-ink-900">예약할 때 미리 채워질 값</div>
          <p className="mt-0.5 text-xs text-ink-500">
            여기 넣어 두면 예약을 만들 때 봉사 일자와 업로드 날짜만 고르면 돼요. 회차마다 다르면 그때 고치면 돼요.
          </p>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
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
        {usedKeys.length > 0 ? (
          <div className="text-[13px] leading-relaxed text-ink-500">
            이 양식이 쓰는 값:{' '}
            {usedKeys.map((k, i) => {
              const info = findPlaceholder(k);
              return (
                <span key={k}>
                  {i > 0 ? ', ' : ''}
                  <code className="rounded-lg bg-cream-100 px-1.5 py-0.5 text-ink-700">{`{{${k}}}`}</code>
                  {info ? (
                    ` ${info.label}`
                  ) : (
                    <span className="font-semibold text-warning-700"> — 목록에 없는 이름이에요(오타 확인)</span>
                  )}
                </span>
              );
            })}
          </div>
        ) : null}
        <ErrorText>{error}</ErrorText>
        <div className="flex flex-wrap gap-2">
          <Button type="button" disabled={busy || !canSave} onClick={save}>
            {busy ? '저장 중…' : editingId ? '수정 저장' : '저장'}
          </Button>
          {editingId ? (
            <SecondaryButton type="button" onClick={resetForm}>
              취소
            </SecondaryButton>
          ) : null}
        </div>
      </Card>

      <Card>
        <h2 className="mb-3 text-base font-semibold text-ink-900">양식 목록</h2>
        {loading ? (
          <CardSkeleton rows={2} label="양식 목록 불러오는 중" />
        ) : templates.length === 0 ? (
          <EmptyState plain icon="doc" title="아직 저장된 양식이 없어요." description="위에서 자주 쓰는 공지 양식을 만들어 보세요." />
        ) : (
          <ul className="divide-y divide-ink-100 text-sm">
            {templates.map((t) => {
              const keys = placeholderKeys(t.titleTemplate, t.bodyTemplate);
              const isEditing = editingId === t.id;
              return (
                <li
                  key={t.id}
                  className={`flex flex-col gap-2.5 py-3 transition-colors sm:flex-row sm:items-start sm:justify-between ${
                    isEditing ? '-mx-3 rounded-xl bg-blue-50/40 px-3' : ''
                  }`}
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="font-semibold text-ink-900">
                      {t.name} <span className="text-xs font-medium text-ink-500">({ownerText(t)})</span>
                    </div>
                    <div className="truncate text-ink-700">{t.titleTemplate}</div>
                    <div className="text-xs text-ink-500">
                      {[
                        t.defaultPlace,
                        t.defaultCapacity != null ? `${t.defaultCapacity}명` : null,
                        t.defaultMeetTime ? `집합 ${t.defaultMeetTime}` : null,
                        t.defaultPublishTime ? `업로드 ${t.defaultPublishTime}` : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </div>
                    {keys.length > 0 ? (
                      <ul className="mt-1.5 space-y-0.5 text-xs text-ink-500">
                        {keys.map((k) => {
                          const info = findPlaceholder(k);
                          return (
                            <li key={k}>
                              <code className="rounded-lg bg-cream-100 px-1.5 py-0.5 text-ink-700">{`{{${k}}}`}</code>{' '}
                              {info ? (
                                `→ ${info.from}`
                              ) : (
                                <span className="font-semibold text-warning-700">→ 목록에 없는 이름(오타 확인)</span>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    ) : null}
                  </div>
                  {t.canEdit ? (
                    <span className="flex shrink-0 flex-wrap gap-2">
                      <SecondaryButton type="button" onClick={() => startEdit(t)}>
                        수정
                      </SecondaryButton>
                      <DangerButton type="button" disabled={deletingId === t.id} onClick={() => remove(t)}>
                        {deletingId === t.id ? '삭제 중…' : '삭제'}
                      </DangerButton>
                    </span>
                  ) : (
                    // 고칠 수 없어도 목록에는 남는다 — 예약 만들 때 불러다 쓸 수 있기 때문이다.
                    // 왜 못 고치는지를 적어 준다(그냥 버튼만 없으면 고장으로 보인다).
                    <span className="shrink-0 self-start rounded-full bg-ink-100 px-2.5 py-0.5 text-xs font-medium text-ink-700">
                      {t.ownerType === 'global' ? '공용(읽기)' : t.ownerType === 'team' ? '다른 팀(읽기)' : '읽기'}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Card>
      <Toast text={toast} onDone={() => setToast('')} />
    </div>
  );
}
