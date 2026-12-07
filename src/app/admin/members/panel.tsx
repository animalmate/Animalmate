'use client';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { apiGet, apiPost, errorMessage } from '@/lib/api';
import {
  Button,
  Card,
  CardSkeleton,
  DangerButton,
  ErrorText,
  Field,
  InfoText,
  Input,
  RoleBadge,
  SecondaryButton,
  Select,
} from '@/components/ui';
import { Icon } from '@/components/icon';
import { Modal } from '@/components/modal';
import { Toast } from '@/components/toast';

interface UserTeam { teamId: string; teamName: string; position: 'leader' | 'member'; label: string }
interface Member {
  userId: string;
  email: string;
  name: string;
  phone: string | null;
  role: string;
  active: boolean;
  teams: UserTeam[];
}
interface ManualLeader { label: string; name: string; phone: string }
interface Team { id: string; name: string; kind: string; isActive: boolean; canEditNotice: boolean; leaders: ManualLeader[] }

const ROLE_LABEL: Record<string, string> = { member: '부원', staff: '운영진', board: '회장단', sysadmin: '시스템관리자' };
const ROLES = ['member', 'staff', 'board', 'sysadmin'];
const KIND_LABEL: Record<string, string> = { activity: '활동팀', functional: '기능팀' };
const byName = (a: Member, b: Member) => a.name.localeCompare(b.name, 'ko');

export function MembersPanel({ isSysadmin, selfUserId }: { isSysadmin: boolean; selfUserId: string }) {
  const [members, setMembers] = useState<Member[]>([]);
  const [teams, setTeams] = useState<Team[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [withdrawTarget, setWithdrawTarget] = useState<Member | null>(null);
  const [confirmName, setConfirmName] = useState('');
  const [withdrawError, setWithdrawError] = useState('');
  const [withdrawing, setWithdrawing] = useState(false);
  const [toast, setToast] = useState('');

  async function load() {
    const [m, t] = await Promise.all([
      apiGet<{ members: Member[] }>('/api/admin/members'),
      apiGet<{ teams: Team[] }>('/api/admin/teams'),
    ]);
    setLoading(false);
    if (m.ok) setMembers(m.data.members ?? []);
    if (t.ok) setTeams(t.data.teams ?? []);
    if (!m.ok) setError(errorMessage(m.data.error));
    else if (!t.ok) setError(errorMessage(t.data.error));
  }
  useEffect(() => {
    void load();
  }, []);

  async function patchMember(id: string, body: Record<string, unknown>, doneMsg = '변경 사항을 저장했어요.'): Promise<boolean> {
    setError('');
    const r = await apiPost(`/api/admin/members/${id}`, body, 'PATCH');
    if (!r.ok) {
      setError(errorMessage(r.data.error));
      return false;
    }
    setToast(doneMsg);
    await load();
    return true;
  }

  /**
   * 강제 탈퇴 — 비활성화와 달리 되돌릴 수 없고 개인정보가 실제로 지워진다.
   * 그래서 확인 한 번이 아니라 **이름을 정확히 다시 입력**하게 한다(서버도 같은 값을 요구).
   */
  async function confirmWithdraw() {
    const m = withdrawTarget;
    if (!m) return;
    setWithdrawError('');
    setWithdrawing(true);
    const res = await fetch(`/api/admin/members/${m.userId}?confirmName=${encodeURIComponent(confirmName.trim())}`, {
      method: 'DELETE',
    });
    setWithdrawing(false);
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      setWithdrawError(d.message || errorMessage(d.error));
      return;
    }
    setWithdrawTarget(null);
    setConfirmName('');
    setToast(`${m.name} 님을 탈퇴 처리했어요.`);
    await load();
  }

  // 이름·이메일·전화로 검색. 가나다 순 정렬 후 역할별로 나눈다.
  const buckets = useMemo(() => {
    const q = query.trim().toLowerCase();
    const match = (m: Member) => !q || m.name.toLowerCase().includes(q) || m.email.toLowerCase().includes(q) || (m.phone ?? '').includes(q);
    const filtered = members.filter(match).sort(byName);
    return {
      member: filtered.filter((m) => m.role === 'member'),
      staff: filtered.filter((m) => m.role === 'staff'),
      board: filtered.filter((m) => m.role === 'board' || m.role === 'sysadmin'),
    };
  }, [members, query]);

  // 운영진 명단은 팀별로 묶는다 — 회장단(시스템관리자 포함)이 맨 앞, 그다음 팀 목록 순서, 팀이 없는 사람은 끝.
  // 팀 안에서는 팀장단이 먼저, 그다음 가나다순이다.
  const staffGroups = useMemo(() => {
    const leaderFirst = (a: Member, b: Member) =>
      Number(b.teams[0]?.position === 'leader') - Number(a.teams[0]?.position === 'leader') || byName(a, b);
    const groups: { key: string; title: string; list: Member[] }[] = [];
    if (buckets.board.length > 0) groups.push({ key: 'board', title: '회장단', list: buckets.board });

    const byTeam = new Map<string, Member[]>();
    const noTeam: Member[] = [];
    for (const m of buckets.staff) {
      const t = m.teams[0];
      if (!t) {
        noTeam.push(m);
        continue;
      }
      const list = byTeam.get(t.teamId);
      if (list) list.push(m);
      else byTeam.set(t.teamId, [m]);
    }
    for (const t of teams) {
      const list = byTeam.get(t.id);
      if (!list) continue;
      groups.push({ key: t.id, title: t.name, list: [...list].sort(leaderFirst) });
      byTeam.delete(t.id);
    }
    // 팀 목록에 없는 팀(방금 지워졌거나 아직 목록을 못 받았다)도 빠뜨리지 않는다.
    for (const [id, list] of byTeam) {
      groups.push({ key: id, title: list[0]!.teams[0]!.teamName, list: [...list].sort(leaderFirst) });
    }
    if (noTeam.length > 0) groups.push({ key: 'none', title: '팀 미지정', list: noTeam });
    return groups;
  }, [buckets, teams]);

  const searching = query.trim() !== '';
  const totalMatched = buckets.member.length + buckets.staff.length + buckets.board.length;
  const emptyText = searching ? '검색 조건에 맞는 회원이 없어요.' : '아직 등록된 회원이 없어요.';

  const cards = (list: Member[]) => (
    <ul className="space-y-2">
      {list.map((m) => (
        <li key={m.userId}>
          <MemberCard
            m={m}
            teams={teams}
            isSelf={m.userId === selfUserId}
            isSysadmin={isSysadmin}
            onPatch={(b, msg) => patchMember(m.userId, b, msg)}
            onWithdraw={() => {
              setWithdrawTarget(m);
              setConfirmName('');
              setWithdrawError('');
            }}
          />
        </li>
      ))}
    </ul>
  );

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-[22px] font-bold text-ink-900">회원·팀 관리</h1>
        <InfoText>역할·소속 팀·직함을 지정하고 팀을 관리해요. 회장단·시스템관리자만 들어올 수 있어요.</InfoText>
      </div>
      <ErrorText>{error}</ErrorText>

      <TeamsSection teams={teams} onChange={load} onError={setError} onToast={setToast} />

      <Field
        label="회원 검색"
        hint={searching ? `전체 ${members.length}명 중 ${totalMatched}명이 일치해요.` : undefined}
      >
        <div className="relative">
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="이름·이메일·전화로 검색"
            className={searching ? 'pr-11' : ''}
          />
          {searching ? (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="검색어 지우기"
              className="absolute right-1 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-lg text-ink-500 transition-colors hover:bg-cream-100 hover:text-ink-900"
            >
              <Icon name="x" size={16} />
            </button>
          ) : null}
        </div>
      </Field>

      {loading ? (
        <CardSkeleton rows={3} label="회원 명단 불러오는 중" />
      ) : (
        <div className="space-y-3">
          <RoleSection title="부원" count={buckets.member.length} forceOpen={searching}>
            {buckets.member.length === 0 ? <p className="px-1 py-2 text-[13px] text-ink-500">{emptyText}</p> : cards(buckets.member)}
          </RoleSection>
          {/* 회장단도 운영진 명단 안에 둔다 — 팀별로 묶은 맨 앞 묶음이다. */}
          <RoleSection title="운영진" count={buckets.staff.length + buckets.board.length} forceOpen={searching}>
            {staffGroups.length === 0 ? (
              <p className="px-1 py-2 text-[13px] text-ink-500">{emptyText}</p>
            ) : (
              <div className="space-y-4">
                {staffGroups.map((g) => (
                  <section key={g.key} className="space-y-2" aria-label={`${g.title} ${g.list.length}명`}>
                    <h3 className="flex items-baseline gap-1.5 border-b border-ink-100 px-1 pb-1.5 text-sm font-bold text-ink-900">
                      {g.title}
                      <span className="text-xs font-medium tabular-nums text-ink-500">{g.list.length}명</span>
                    </h3>
                    {cards(g.list)}
                  </section>
                ))}
              </div>
            )}
          </RoleSection>
        </div>
      )}

      {withdrawTarget ? (
        <Modal
          title={`${withdrawTarget.name} 님을 탈퇴 처리할까요?`}
          onClose={() => setWithdrawTarget(null)}
          footer={
            <div className="flex gap-2">
              <SecondaryButton type="button" onClick={() => setWithdrawTarget(null)} disabled={withdrawing} className="flex-1">
                돌아가기
              </SecondaryButton>
              <DangerButton
                type="button"
                disabled={withdrawing || confirmName.trim() !== withdrawTarget.name.trim()}
                onClick={confirmWithdraw}
                className="flex-1"
              >
                {withdrawing ? '처리 중…' : '탈퇴 처리'}
              </DangerButton>
            </div>
          }
        >
          <div className="space-y-4">
            <ul className="space-y-1.5 text-[13px] leading-relaxed text-ink-700">
              <li>· 이름·이메일·전화번호가 지워지고 계정이 영구 잠겨요. <strong>되돌릴 수 없어요.</strong></li>
              <li>· 작성했던 예약·양식·문서는 남고, 작성자만 &lsquo;탈퇴한 회원&rsquo;으로 바뀌어요.</li>
              <li>· 잠시 활동을 쉬는 경우라면 탈퇴 대신 <strong>비활성화</strong>를 써 주세요(되돌릴 수 있어요).</li>
            </ul>
            <Field label={`계속하려면 회원 이름 "${withdrawTarget.name}"을(를) 그대로 입력해 주세요`}>
              <Input
                value={confirmName}
                onChange={(e) => setConfirmName(e.target.value)}
                placeholder={withdrawTarget.name}
                autoComplete="off"
              />
            </Field>
            <ErrorText>{withdrawError}</ErrorText>
          </div>
        </Modal>
      ) : null}
      <Toast text={toast} onDone={() => setToast('')} />
    </div>
  );
}

// ── 접이식 명단 섹션 ────────────────────────────────────────────────────
function RoleSection({ title, count, forceOpen, children }: { title: string; count: number; forceOpen: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const isOpen = forceOpen || open;
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2 rounded-xl border border-ink-200 bg-white px-4 py-2.5 shadow-card">
        <h2 className="text-base font-semibold text-ink-900">
          {title} 명단 <span className="font-medium tabular-nums text-ink-500">({count})</span>
        </h2>
        {!forceOpen ? (
          <SecondaryButton type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
            {open ? '접기' : '열기'}
            <Icon name="chevronDown" size={14} className={`transition-transform ${open ? 'rotate-180' : ''}`} />
          </SecondaryButton>
        ) : null}
      </div>
      {isOpen ? children : null}
    </div>
  );
}

// ── 회원 한 명 ──────────────────────────────────────────────────────────
function MemberCard({
  m,
  teams,
  isSelf,
  isSysadmin,
  onPatch,
  onWithdraw,
}: {
  m: Member;
  teams: Team[];
  isSelf: boolean;
  isSysadmin: boolean;
  onPatch: (body: Record<string, unknown>, doneMsg?: string) => Promise<boolean>;
  onWithdraw: () => void;
}) {
  const [confirmRevoke, setConfirmRevoke] = useState(false);

  return (
    <Card className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="font-semibold text-ink-900">
            {m.name} {isSelf ? <span className="text-xs font-medium text-blue-700">(나)</span> : null}
          </div>
          <div className="break-all text-[13px] text-ink-500">
            {m.email}
            {m.phone ? ` · ${m.phone}` : ' · 전화 미입력'}
            {!m.active ? <span className="font-semibold text-coral-600"> · 비활성</span> : null}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <RoleBadge role={m.role} />
          {isSelf ? (
            <span className="text-xs text-ink-500">본인은 변경할 수 없어요</span>
          ) : (
            <>
              <div className="w-28">
                <Select
                  uiSize="sm"
                  aria-label={`${m.name} 역할`}
                  value={m.role}
                  onChange={(e) => onPatch({ role: e.target.value }, `${m.name} 님의 역할을 바꿨어요.`)}
                >
                  {ROLES.map((r) => (
                    <option key={r} value={r} disabled={r === 'sysadmin' && !isSysadmin}>
                      {ROLE_LABEL[r]}
                    </option>
                  ))}
                </Select>
              </div>
              <SecondaryButton
                type="button"
                onClick={() =>
                  onPatch(
                    { active: !m.active },
                    m.active ? `${m.name} 님을 비활성화했어요.` : `${m.name} 님을 활성화했어요.`
                  )
                }
              >
                {m.active ? '비활성화' : '활성화'}
              </SecondaryButton>
              <SecondaryButton
                type="button"
                title="이 회원이 로그인한 모든 기기의 세션을 즉시 끊어요. 다시 로그인해야 해요."
                className={confirmRevoke ? '!border-amber-500 !bg-amber-50 !text-amber-700' : ''}
                onClick={() => {
                  if (!confirmRevoke) return setConfirmRevoke(true);
                  setConfirmRevoke(false);
                  void onPatch({ revokeSessions: true }, `${m.name} 님의 모든 기기 세션을 끊었어요.`);
                }}
              >
                {confirmRevoke ? '한 번 더 누르면 실행' : '모든 기기에서 로그아웃'}
              </SecondaryButton>
              {/* 탈퇴는 비활성화 옆에 두되 위험 색으로 구분한다 — 되돌릴 수 있는 조치와 없는 조치. */}
              <DangerButton type="button" title="개인정보를 지우고 계정을 영구 잠가요. 되돌릴 수 없어요." onClick={onWithdraw}>
                탈퇴 처리
              </DangerButton>
            </>
          )}
        </div>
      </div>

      {/* 소속 팀 · 직함 — 회원당 하나. */}
      <TeamAssign
        key={`${m.userId}:${m.teams[0]?.teamId ?? ''}:${m.teams[0]?.position ?? ''}:${m.teams[0]?.label ?? ''}`}
        current={m.teams[0]}
        teams={teams}
        onSave={(a) => onPatch({ teams: a }, `${m.name} 님의 소속 팀을 저장했어요.`)}
      />
    </Card>
  );
}

// 소속 팀 + 직위/직함(하나). 팀을 고르면 바로 저장, 직함은 입력 후 포커스가 떠날 때 저장.
function TeamAssign({
  current,
  teams,
  onSave,
}: {
  current: UserTeam | undefined;
  teams: Team[];
  onSave: (assignments: { teamId: string; position: string; label: string }[]) => Promise<boolean>;
}) {
  const [teamId, setTeamId] = useState(current?.teamId ?? '');
  const [position, setPosition] = useState<'leader' | 'member'>(current?.position ?? 'leader');
  const [label, setLabel] = useState(current?.label ?? '');
  const active = teams.filter((t) => t.isActive || t.id === teamId);

  const commit = async (
    next: { teamId: string; position: 'leader' | 'member'; label: string },
    fallback: { teamId: string; position: 'leader' | 'member'; label: string }
  ) => {
    setTeamId(next.teamId);
    setPosition(next.position);
    setLabel(next.label);
    const ok = await onSave(
      next.teamId
        ? [{ teamId: next.teamId, position: next.position, label: next.position === 'leader' ? next.label.trim() : '' }]
        : []
    );
    if (!ok) {
      setTeamId(fallback.teamId);
      setPosition(fallback.position);
      setLabel(fallback.label);
    }
  };

  return (
    <div className="flex flex-wrap items-end gap-2 rounded-xl bg-cream-100 p-3">
      <div className="min-w-[8rem] flex-1">
        <Field label="소속 팀">
          <Select
            value={teamId}
            onChange={(e) => {
              void commit(
                { teamId: e.target.value, position, label },
                { teamId, position, label }
              );
            }}
          >
            <option value="">소속 없음</option>
            {active.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      {teamId ? (
        <div className="w-28">
          <Field label="직위">
            <Select
              value={position}
              onChange={(e) => {
                const p = e.target.value as 'leader' | 'member';
                void commit(
                  { teamId, position: p, label },
                  { teamId, position, label }
                );
              }}
            >
              <option value="leader">팀장단</option>
              <option value="member">팀원</option>
            </Select>
          </Field>
        </div>
      ) : null}
      {teamId && position === 'leader' ? (
        <div className="w-24">
          <Field label="직함">
            <Input
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              onBlur={() => {
                void commit(
                  { teamId, position, label },
                  {
                    teamId: current?.teamId ?? '',
                    position: current?.position ?? 'leader',
                    label: current?.label ?? '',
                  }
                );
              }}
              placeholder="팀장"
            />
          </Field>
        </div>
      ) : null}
    </div>
  );
}

// ── 팀 섹션(생성·활성/삭제·미가입자 팀장단) ─────────────────────────────
function TeamsSection({
  teams,
  onChange,
  onError,
  onToast,
}: {
  teams: Team[];
  onChange: () => void;
  onError: (s: string) => void;
  onToast: (s: string) => void;
}) {
  const [name, setName] = useState('');
  const [kind, setKind] = useState('activity');
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);

  async function create() {
    onError('');
    setBusy(true);
    const r = await apiPost('/api/admin/teams', { name: name.trim(), kind });
    setBusy(false);
    if (!r.ok) return onError(errorMessage(r.data.error, r.data.message));
    setName('');
    onToast('팀을 추가했어요.');
    onChange();
  }
  async function patchTeam(id: string, body: unknown, msg = '팀 정보를 저장했어요.') {
    onError('');
    const res = await fetch(`/api/admin/teams/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      onError(errorMessage(d.error, d.message));
      return;
    }
    onToast(msg);
    onChange();
  }
  async function removeTeam(t: Team) {
    // 회차·예약이 걸린 팀은 서버가 막아 주지만, 아직 안 쓴 팀은 클릭 한 번에 사라진다.
    if (typeof window !== 'undefined' && !window.confirm(`"${t.name}" 팀을 삭제할까요? 되돌릴 수 없어요.`)) return;
    onError('');
    const res = await fetch(`/api/admin/teams/${t.id}`, { method: 'DELETE' });
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      if (d.error === 'team_in_use') {
        onError(`삭제할 수 없어요: 이 팀에 회차 ${d.counts?.events ?? 0} · 예약 ${d.counts?.reservations ?? 0}건이 있어요. 대신 "비활성화"를 써 주세요.`);
        return;
      }
      onError(errorMessage(d.error, d.message));
      return;
    }
    onToast(`"${t.name}" 팀을 삭제했어요.`);
    onChange();
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2 rounded-xl border border-ink-200 bg-white px-4 py-2.5 shadow-card">
        <h2 className="text-base font-semibold text-ink-900">
          팀 <span className="font-medium tabular-nums text-ink-500">({teams.length})</span>
        </h2>
        <SecondaryButton type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          {open ? '접기' : '팀 관리 열기'}
          <Icon name="chevronDown" size={14} className={`transition-transform ${open ? 'rotate-180' : ''}`} />
        </SecondaryButton>
      </div>
      {open ? (
        <div className="space-y-3">
          <Card className="space-y-3">
            <div className="text-sm font-semibold text-ink-900">팀 추가</div>
            <div className="flex flex-wrap items-end gap-2">
              <div className="min-w-[10rem] flex-1">
                <Field label="팀 이름">
                  <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="1팀 / 홍보팀 ..." />
                </Field>
              </div>
              <div className="w-40">
                <Field label="종류">
                  <Select value={kind} onChange={(e) => setKind(e.target.value)}>
                    <option value="activity">활동팀(봉사)</option>
                    <option value="functional">기능팀</option>
                  </Select>
                </Field>
              </div>
              <Button type="button" disabled={busy || !name.trim()} onClick={create}>
                {busy ? '추가 중…' : '추가'}
              </Button>
            </div>
          </Card>

          {teams.map((t) => (
            <Card key={t.id} className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-ink-900">
                  {t.name} <span className="text-xs font-medium text-ink-500">({KIND_LABEL[t.kind] ?? t.kind})</span>
                  {!t.isActive ? <span className="ml-1.5 text-xs font-medium text-ink-500">· 비활성</span> : null}
                  {t.canEditNotice ? (
                    <span className="ml-1.5 rounded-lg bg-blue-50 px-2 py-0.5 text-[11px] font-bold text-blue-700">공고 편집</span>
                  ) : null}
                </span>
                <span className="flex flex-wrap gap-2">
                  {/* 공고 편집 권한 = 신입 모집 0번 화면(공고 글·포스터·지원서 문항·기수)을 이 팀에 연다.
                      팀 이름으로 홍보팀을 알아내지 않고 여기서 손으로 켠다(07-DECISIONS 140). */}
                  <SecondaryButton
                    type="button"
                    onClick={() =>
                      patchTeam(
                        t.id,
                        { canEditNotice: !t.canEditNotice },
                        t.canEditNotice ? `${t.name}의 공고 편집 권한을 껐어요.` : `${t.name}에 공고 편집 권한을 줬어요.`
                      )
                    }
                  >
                    {t.canEditNotice ? '공고 편집 권한 끄기' : '공고 편집 권한 주기'}
                  </SecondaryButton>
                  <SecondaryButton
                    type="button"
                    onClick={() =>
                      patchTeam(
                        t.id,
                        { isActive: !t.isActive },
                        t.isActive ? `${t.name}을 비활성화했어요.` : `${t.name}을 활성화했어요.`
                      )
                    }
                  >
                    {t.isActive ? '비활성화' : '활성화'}
                  </SecondaryButton>
                  <DangerButton type="button" onClick={() => removeTeam(t)}>
                    삭제
                  </DangerButton>
                </span>
              </div>
              {t.kind === 'activity' ? (
                <ManualLeadersEditor
                  key={`${t.id}:${JSON.stringify(t.leaders ?? [])}`}
                  team={t}
                  onSave={(leaders) => patchTeam(t.id, { leaders }, `${t.name} 미가입자 팀장단을 저장했어요.`)}
                />
              ) : null}
            </Card>
          ))}
          <InfoText>
            팀장단 이름·전화는 회원 각자의 정보에서 자동으로 들어가요. 아래 &ldquo;미가입자 팀장단&rdquo;은 앱에 가입하지 않은 사람만 공지에 덧붙일 때 써요.
            <br />
            &ldquo;공고 편집 권한&rdquo;을 켜면 그 팀 소속 운영진이 신입 모집 0번 화면을 전부 쓸 수 있어요(홍보팀용) — 공고 글·포스터·지원서 문항,
            기수 생성, 모집 마감 스위치, 합격자 안내문, 지원자 공개 스위치까지요.
            합격을 <strong>정하는 일</strong>(서류·최종 확정, 면접 배정, 지원자 팀 변경, 자료 폐기)과 기수 삭제는 켜도 회장단만 해요.
            팀을 비활성화하면 이 권한도 함께 멈춰요.
          </InfoText>
        </div>
      ) : null}
    </div>
  );
}

// 앱 미가입자 팀장단(공지 표시용, 이름·전화만). 가입자는 회원 배정으로 자동 반영되므로 여기 넣지 않는다.
function ManualLeadersEditor({ team, onSave }: { team: Team; onSave: (leaders: ManualLeader[]) => void }) {
  const [rows, setRows] = useState<ManualLeader[]>(team.leaders ?? []);
  const set = (i: number, k: keyof ManualLeader, v: string) => setRows((rs) => rs.map((r, idx) => (idx === i ? { ...r, [k]: v } : r)));
  const add = () => setRows((rs) => [...rs, { label: '부팀장', name: '', phone: '' }]);
  const del = (i: number) => setRows((rs) => rs.filter((_, idx) => idx !== i));

  return (
    <div className="space-y-2.5 rounded-xl bg-cream-100 p-3.5">
      <div className="text-sm font-semibold text-ink-900">미가입자 팀장단 (선택)</div>
      <InfoText>앱에 가입하지 않은 사람만 여기 넣어요. 같은 전화번호가 가입 팀장단에 있으면 공지에서 자동으로 하나만 나와요.</InfoText>
      {rows.map((r, i) => (
        <div key={i} className="flex flex-wrap items-center gap-2">
          <div className="w-20 shrink-0">
            <Input
              aria-label={`팀장단 ${i + 1} 직함`}
              value={r.label}
              onChange={(e) => set(i, 'label', e.target.value)}
              placeholder="직함"
            />
          </div>
          <div className="min-w-[7rem] flex-1">
            <Input
              aria-label={`팀장단 ${i + 1} 이름`}
              value={r.name}
              onChange={(e) => set(i, 'name', e.target.value)}
              placeholder="이름"
            />
          </div>
          <div className="w-40">
            <Input
              aria-label={`팀장단 ${i + 1} 전화번호`}
              value={r.phone}
              onChange={(e) => set(i, 'phone', e.target.value)}
              placeholder="010-0000-0000"
            />
          </div>
          <DangerButton type="button" onClick={() => del(i)}>
            삭제
          </DangerButton>
        </div>
      ))}
      <div className="flex flex-wrap gap-2">
        <SecondaryButton type="button" onClick={add}>
          <Icon name="plus" size={15} />
          추가
        </SecondaryButton>
        <Button type="button" onClick={() => onSave(rows)}>
          저장
        </Button>
      </div>
    </div>
  );
}
