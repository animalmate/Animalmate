// 회원(계정) 권한 관리 — 회장단·시스템관리자 전용. 목록 조회 + 역할 지정 + 활성/비활성.
// 보안(3중): 페이지 requireBoard 리다이렉트 + 라우트 isPrivileged 403 + 서비스 membership.manage 검증. 모든 변경 audit.
// 에스컬레이션 방지:
//  - 자기 자신은 변경 불가(자가 승격/락아웃 방지).
//  - sysadmin 역할은 sysadmin 만 부여·회수·비활성화.
//  - 마지막 활성 sysadmin 은 강등·비활성화 불가.

import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { Db } from '@/db/types';
import { users, memberships, teamMembers, teams } from '@/db/schema';
import type { TeamPosition, UserTeamRow } from '@/org/team-members';
import { isPrivileged, ROLE_RANK, type Actor, type Role } from '@/auth/permissions';
import { requireAuthorized } from '@/auth/guard';
import { buildAuditEntry, recordAudit } from '@/auth/audit';
import { privilegedAlertRecipients } from '@/auth/operators';
import { defaultMailer, type Mailer } from '@/auth/mailer';
import { describeError } from '@/http/error-text';

/** 시스템 행위의 작성자로 쓰는 내부 계정. 사람이 아니라 명단·자동 탈퇴에서 뺀다. */
export const SYSTEM_EMAIL = 'system@animalmate.local';
export const ASSIGNABLE_ROLES: Role[] = ['member', 'staff', 'board', 'sysadmin'];

/**
 * 권한이 **줄어드는** 변경인가(강등). 강등·비활성화 시 세션을 끊는 판단에 쓴다.
 */
export function isDemotion(from: Role, to: Role): boolean {
  return ROLE_RANK[to] < ROLE_RANK[from];
}

export interface MemberRow {
  userId: string;
  email: string;
  name: string;
  phone: string | null; // 연락처(본인 입력). 없을 수 있음.
  role: Role; // 멤버십 중 최고 역할(비활성 포함 — 무엇이었는지 표시)
  active: boolean; // 활성 멤버십 존재 여부
  teams: UserTeamRow[]; // 소속 팀·직위·직함
}

export class MemberError extends Error {
  readonly status = 400;
  constructor(
    readonly code:
      | 'not_found'
      | 'self_forbidden'
      | 'sysadmin_only'
      | 'no_membership'
      | 'last_sysadmin'
      | 'last_privileged'
      | 'bad_role'
      | 'already_withdrawn'
  ) {
    super(code);
    this.name = 'MemberError';
  }
}

/** 탈퇴 계정의 표시 이름. 예약·양식·문서의 작성자 자리에 이 값이 남는다. */
export const WITHDRAWN_NAME = '탈퇴한 회원';

function ensureValidRole(role: string): asserts role is Role {
  if (!ASSIGNABLE_ROLES.includes(role as Role)) throw new MemberError('bad_role');
}

/** 전체 가입 계정 목록(시스템 계정 제외). 회장단/시스템관리자 전용(라우트에서 게이트). */
export async function listMembers(db: Db): Promise<MemberRow[]> {
  const us = await db
    .select({ id: users.id, email: users.email, name: users.name, phone: users.phone, withdrawnAt: users.withdrawnAt })
    .from(users)
    .orderBy(desc(users.createdAt));
  const ms = await db.select({ userId: memberships.userId, role: memberships.role, status: memberships.status }).from(memberships);
  const tms = await db
    .select({ userId: teamMembers.userId, teamId: teamMembers.teamId, teamName: teams.name, position: teamMembers.position, label: teamMembers.label })
    .from(teamMembers)
    .innerJoin(teams, eq(teams.id, teamMembers.teamId));

  const roleByUser = new Map<string, Role>();
  const activeByUser = new Set<string>();
  for (const m of ms) {
    const cur = roleByUser.get(m.userId);
    if (!cur || ROLE_RANK[m.role] > ROLE_RANK[cur]) roleByUser.set(m.userId, m.role);
    if (m.status === 'active') activeByUser.add(m.userId);
  }
  const teamsByUser = new Map<string, UserTeamRow[]>();
  for (const t of tms) {
    const arr = teamsByUser.get(t.userId) ?? [];
    arr.push({ teamId: t.teamId, teamName: t.teamName, position: t.position as TeamPosition, label: t.label ?? '' });
    teamsByUser.set(t.userId, arr);
  }

  return us
    // 탈퇴 계정은 더 이상 회원이 아니다 — 명단에서 뺀다. 껍데기 행이 남는 것은
    // 작성물·감사 기록의 참조를 지키기 위해서지 관리 대상이어서가 아니다.
    .filter((u) => u.email !== SYSTEM_EMAIL && u.withdrawnAt == null)
    .map((u) => ({
      userId: u.id,
      email: u.email,
      name: u.name,
      phone: u.phone ?? null,
      role: roleByUser.get(u.id) ?? 'member',
      active: activeByUser.has(u.id),
      teams: teamsByUser.get(u.id) ?? [],
    }));
}

/**
 * 회장단 대상 권한 변경을 나머지 회장단 전원 + 공용 메일에 알린다.
 *
 * 왜 코드로 막지 않고 알리는가(2026-07-24 결정): 회장단끼리는 상호 신뢰가 전제다.
 * sysadmin 만 회장단을 강등할 수 있게 하면 개발자가 졸업 후 거버넌스의 단일 병목이 된다.
 * 회장단 교체·유고 대응은 회장단이 스스로 할 수 있어야 하므로, 상호 견제는 **가시성**으로 푼다.
 *
 * 알림 실패가 권한 변경 자체를 되돌리지는 않는다(이미 커밋된 행위) — 대신 audit 에 남긴다.
 */
async function notifyPrivilegedChange(
  db: Db,
  actor: Actor,
  info: { targetUserId: string; summary: string; detail?: string; targetLabel?: string },
  mailer: Mailer = defaultMailer()
): Promise<void> {
  try {
    const to = await privilegedAlertRecipients(db);
    if (to.length === 0) return;
    const [[who], [target]] = await Promise.all([
      db.select({ email: users.email, name: users.name }).from(users).where(eq(users.id, actor.userId)).limit(1),
      db.select({ email: users.email, name: users.name }).from(users).where(eq(users.id, info.targetUserId)).limit(1),
    ]);
    // 탈퇴처럼 대상 정보를 이미 지운 뒤에 알리는 경우엔 호출부가 지우기 전 표기를 넘긴다
    // (알림 본문에만 쓰이고 DB 에는 저장되지 않는다).
    const targetLabel = info.targetLabel ?? `${target?.name ?? '(알 수 없음)'} <${target?.email ?? info.targetUserId}>`;
    await mailer.send({
      to,
      subject: '[애니멀메이트] ⚠️ 회장단 권한 변경 알림',
      text:
        `${info.summary}\n\n` +
        `• 대상: ${targetLabel}\n` +
        `• 수행: ${who?.name ?? '(알 수 없음)'} <${who?.email ?? actor.userId}>\n` +
        `• 시각: ${new Date().toISOString()}\n\n` +
        `${info.detail ?? ''}\n` +
        `본인이 알지 못하는 변경이라면 즉시 다른 회장단과 확인해 주세요. 전체 이력은 audit_logs 에 남아 있습니다.`,
    });
  } catch (e) {
    await recordAudit(
      db,
      buildAuditEntry({
        actorUserId: actor.userId,
        action: 'membership.alert_failed',
        targetTable: 'users',
        targetId: info.targetUserId,
        after: { error: describeError(e) },
        severity: 'high',
      })
    );
  }
}

/**
 * 이 변경이 **마지막 권한자를 없애는가**(= 아무도 권한을 되돌릴 수 없게 되는가).
 *
 * 순수 함수로 뺀 이유: 실제 판단은 "DB 전체의 활성 권한자 수"라는 전역 상태에 달려 있어서
 * 공용 DB 를 쓰는 통합 테스트로는 검증할 수 없다(실 계정이 이미 여러 명 있으면 조건이 성립하지 않음).
 * 규칙 자체는 여기서 단위 테스트로 고정하고, DB 조회는 activePrivilegedCount 가 담당한다.
 *
 * @param newRole 강등 후 역할. 비활성화(계정 자체를 내리는 경우)는 null 을 준다.
 */
export function wouldRemoveLastPrivileged(
  currentRole: Role | null,
  newRole: Role | null,
  activePrivileged: number
): boolean {
  if (currentRole == null || !isPrivileged(currentRole)) return false; // 애초에 권한자가 아니었다
  if (newRole != null && isPrivileged(newRole)) return false; // 권한자 → 권한자(board ↔ sysadmin)는 안전
  return activePrivileged <= 1;
}

/**
 * 활성 회장단·시스템관리자(= membership.manage 를 가진 계정) 수.
 * 이 값이 0 이 되면 아무도 권한을 되돌릴 수 없어 동아리가 콘솔에서 잠긴다(부트스트랩 스크립트 필요).
 */
async function activePrivilegedCount(db: Db): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(distinct ${memberships.userId})::int` })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(and(inArray(memberships.role, ['board', 'sysadmin']), eq(memberships.status, 'active'), isNull(users.withdrawnAt)));
  return row?.n ?? 0;
}

async function activeSysadminCount(db: Db): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(distinct ${memberships.userId})::int` })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(and(eq(memberships.role, 'sysadmin'), eq(memberships.status, 'active'), isNull(users.withdrawnAt)));
  return row?.n ?? 0;
}

/**
 * 여러 멤버십 행 중 최고 역할. ROLE_RANK 기준으로 sysadmin(3) > board(2) > staff(1) > member(0).
 */
function topRole(rows: { role: Role }[]): Role | null {
  if (rows.length === 0) return null;
  return rows.reduce<Role>((max, m) => (ROLE_RANK[m.role] > ROLE_RANK[max] ? m.role : max), 'member');
}

/** 대상 회원의 활성 최고 역할. 활성 멤버십이 없으면 null. */
async function activeRoleOf(db: Db, userId: string): Promise<Role | null> {
  return topRole(
    await db.select({ role: memberships.role }).from(memberships).where(and(eq(memberships.userId, userId), eq(memberships.status, 'active')))
  );
}

/**
 * 대상 회원이 **만료된 것까지 포함해** 가진 최고 역할. 멤버십이 아예 없으면 null.
 *
 * "누가 이 계정을 건드릴 수 있는가"는 이 값으로 판단한다. 활성 역할(activeRoleOf)로만 보면
 * 비활성화된 시스템관리자는 역할이 null 로 읽혀, 회장단이 sysadmin 전용 보호를 그대로 지나
 * 되살리거나 강제 탈퇴시킬 수 있었고 `[high]` 표시와 회장단 알림도 빠졌다(2026-10-17 보안 감사).
 * "마지막 권한자" 계산은 여전히 활성 역할로 한다 — 그것은 **지금** 콘솔을 쥔 사람 수의 문제다.
 */
async function highestRoleOf(db: Db, userId: string): Promise<Role | null> {
  return topRole(await db.select({ role: memberships.role }).from(memberships).where(eq(memberships.userId, userId)));
}

/**
 * 회원 권한을 바꾸는 작업을 **한 줄로 세운다**(트랜잭션 단위 잠금, 커밋과 함께 풀린다).
 *
 * 마지막 회장단·시스템관리자 보호는 "세고 → 판단하고 → 쓰는" 구조라, 회장단 둘이 동시에 서로를
 * 내리면 둘 다 "아직 2명"을 보고 통과해 0명이 될 수 있었다(2026-10-17 보안 감사). 콘솔이 잠기면
 * DB 에 직접 들어가야 풀린다. 이 작업들은 사람이 버튼으로 하는 드문 일이라 직렬화 비용이 없다.
 * 트랜잭션 단위 잠금은 트랜잭션 풀러(pgbouncer)에서도 쓸 수 있다(세션 단위는 못 쓴다).
 */
export async function lockMembershipChanges(tx: Db): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext('membership.manage'))`);
}

/** 회원 역할 지정(회장단/시스템관리자). 활성 멤버십의 역할을 교체. */
export async function setMemberRole(db: Db, actor: Actor, targetUserId: string, newRole: string): Promise<void> {
  requireAuthorized(actor, { kind: 'membership.manage' }); // board/sysadmin only (403 else)
  ensureValidRole(newRole);
  if (targetUserId === actor.userId) throw new MemberError('self_forbidden');

  const changed = await db.transaction(async (tx) => {
    await lockMembershipChanges(tx);

    const [target] = await tx
      .select({ id: users.id, withdrawnAt: users.withdrawnAt })
      .from(users)
      .where(eq(users.id, targetUserId))
      .limit(1);
    if (!target) throw new MemberError('not_found');
    if (target.withdrawnAt) throw new MemberError('already_withdrawn');

    const currentRole = await activeRoleOf(tx, targetUserId);
    if (currentRole === null) throw new MemberError('no_membership');

    // sysadmin 부여/회수는 sysadmin 만.
    if ((newRole === 'sysadmin' || currentRole === 'sysadmin') && actor.role !== 'sysadmin') throw new MemberError('sysadmin_only');
    // 마지막 활성 sysadmin 강등 금지.
    if (currentRole === 'sysadmin' && newRole !== 'sysadmin' && (await activeSysadminCount(tx)) <= 1) throw new MemberError('last_sysadmin');
    // 마지막 권한자(회장단·시스템관리자)를 강등하면 아무도 권한을 되돌릴 수 없다 — 전원 잠금 방지.
    if (wouldRemoveLastPrivileged(currentRole, newRole, await activePrivilegedCount(tx))) {
      throw new MemberError('last_privileged');
    }

    if (currentRole === newRole) return null;

    await tx.update(memberships).set({ role: newRole }).where(and(eq(memberships.userId, targetUserId), eq(memberships.status, 'active')));

    // 강등이면 세션도 끊는다 — 역할이 줄었는데 이전 역할로 발급된 토큰이 살아 있을 이유가 없다.
    // (인가는 이미 매 요청 DB 에서 역할을 다시 읽으므로 권한 상승이 남아 있진 않지만,
    //  퇴출·계정 이상 상황에서 읽기 접근이 그대로 유지되는 것 자체가 리스크다. 2026-07-24 결정 13)
    const demoted = isDemotion(currentRole, newRole);
    if (demoted) await bumpSessionVersion(tx, targetUserId);

    // 회장단이 관여된 변경(강등이든 승격이든)은 눈에 띄게 남긴다.
    const touchesPrivileged = isPrivileged(currentRole) || isPrivileged(newRole);
    await recordAudit(
      tx,
      buildAuditEntry({
        actorUserId: actor.userId,
        action: 'membership.set_role',
        targetTable: 'memberships',
        targetId: targetUserId,
        before: { role: currentRole },
        after: { role: newRole, sessionsRevoked: demoted },
        severity: touchesPrivileged ? 'high' : undefined,
      })
    );
    return { currentRole, touchesPrivileged };
  });

  // 알림은 커밋 **뒤에** 보낸다 — 메일을 보내 놓고 롤백되면 일어나지 않은 변경을 알리게 된다.
  if (changed?.touchesPrivileged) {
    await notifyPrivilegedChange(db, actor, {
      targetUserId,
      summary: `회장단 권한이 변경되었습니다: ${changed.currentRole} → ${newRole}`,
    });
  }
}

/**
 * 세션 세대를 1 올린다 = 그 계정의 모든 기기 로그아웃. 새 세대 값을 돌려준다.
 * 명시적인 "모든 기기에서 로그아웃" 과 강등·비활성화가 공유한다.
 */
async function bumpSessionVersion(db: Db, userId: string): Promise<number | undefined> {
  const [row] = await db
    .update(users)
    .set({ sessionVersion: sql`${users.sessionVersion} + 1` })
    .where(eq(users.id, userId))
    .returning({ sessionVersion: users.sessionVersion });
  return row?.sessionVersion;
}

/**
 * 그 계정의 모든 기기 세션을 즉시 무효화(users.session_version + 1).
 * 기기 분실·계정 공유 정리·유출 의심에 쓴다. 세션은 stateless JWT 라 "취소"가 불가능한데,
 * 세대 번호를 올리면 이전 세대로 서명된 토큰이 전부 한 번에 무효가 된다(loadActor 가 대조).
 *
 * 대상 제한은 역할 변경과 같게 둔다 — 남의 세션을 끊는 것은 권한 회수만큼 강한 행위다.
 */
export async function revokeSessions(db: Db, actor: Actor, targetUserId: string): Promise<void> {
  requireAuthorized(actor, { kind: 'membership.manage' });

  const [target] = await db
    .select({ id: users.id, withdrawnAt: users.withdrawnAt })
    .from(users)
    .where(eq(users.id, targetUserId))
    .limit(1);
  if (!target) throw new MemberError('not_found');
  if (target.withdrawnAt) throw new MemberError('already_withdrawn');

  // 만료된 멤버십까지 본다 — 비활성화된 시스템관리자도 시스템관리자다(highestRoleOf 주석).
  const currentRole = await highestRoleOf(db, targetUserId);
  // sysadmin 의 세션을 끊는 것은 sysadmin 만(회장단이 시스템관리자를 밀어내지 못하게).
  if (currentRole === 'sysadmin' && actor.role !== 'sysadmin') throw new MemberError('sysadmin_only');

  const newVersion = await bumpSessionVersion(db, targetUserId);

  await recordAudit(
    db,
    buildAuditEntry({
      actorUserId: actor.userId,
      action: 'session.revoke_all',
      targetTable: 'users',
      targetId: targetUserId,
      after: { sessionVersion: newVersion },
      // 회장단 이상을 강제 로그아웃시키는 것은 눈에 띄어야 한다.
      severity: currentRole && isPrivileged(currentRole) ? 'high' : undefined,
    })
  );

  if (currentRole && isPrivileged(currentRole)) {
    await notifyPrivilegedChange(db, actor, {
      targetUserId,
      summary: '회장단 계정의 모든 기기 세션이 강제 로그아웃되었습니다.',
      detail: '기기 분실·유출 대응이 아니라면 즉시 확인이 필요합니다.',
    });
  }
}

/** 회원 활성/비활성(접근 회수/복구). 비활성 = 모든 멤버십 status=expired → 쓰기 전면 차단. */
export async function setMemberActive(db: Db, actor: Actor, targetUserId: string, active: boolean): Promise<void> {
  requireAuthorized(actor, { kind: 'membership.manage' });
  if (targetUserId === actor.userId) throw new MemberError('self_forbidden');

  const touchesPrivileged = await db.transaction(async (tx) => {
    await lockMembershipChanges(tx);

    const [target] = await tx
      .select({ id: users.id, withdrawnAt: users.withdrawnAt })
      .from(users)
      .where(eq(users.id, targetUserId))
      .limit(1);
    if (!target) throw new MemberError('not_found');
    if (target.withdrawnAt) throw new MemberError('already_withdrawn');

    // 두 값을 갈라 쓴다: **누가 건드릴 수 있는가**는 만료 포함 최고 역할로(비활성 sysadmin 을
    // 회장단이 되살리던 구멍 — highestRoleOf 주석), **마지막 권한자인가**는 지금 활성인 역할로.
    const currentRole = await activeRoleOf(tx, targetUserId);
    const highestRole = await highestRoleOf(tx, targetUserId);
    // sysadmin 비활성화·재활성화는 sysadmin 만 + 마지막 보호.
    if (highestRole === 'sysadmin' && actor.role !== 'sysadmin') throw new MemberError('sysadmin_only');
    if (currentRole === 'sysadmin' && !active && (await activeSysadminCount(tx)) <= 1) throw new MemberError('last_sysadmin');
    // 마지막 남은 권한자를 비활성화하면 콘솔에서 아무도 되돌릴 수 없다 — 전원 잠금 방지.
    if (!active && wouldRemoveLastPrivileged(currentRole, null, await activePrivilegedCount(tx))) {
      throw new MemberError('last_privileged');
    }

    await tx.update(memberships).set({ status: active ? 'active' : 'expired' }).where(eq(memberships.userId, targetUserId));

    // 비활성화의 의도는 "이 사람의 접근을 지금 끊는다" 다. 세션을 남겨 두면 쓰기는 막혀도
    // 화면 열람이 계속되어 의도와 어긋난다 — 특히 운영진 퇴출·계정 이상 상황에서 읽기 접근이
    // 그대로면 그 자체가 리스크다. 재활성화는 끊을 이유가 없으므로 올리지 않는다. (결정 13)
    if (!active) await bumpSessionVersion(tx, targetUserId);

    // 회장단·시스템관리자 계정을 **되살리는** 것도 눈에 띄어야 한다 — 그래서 만료 포함 역할로 본다.
    const privileged = highestRole != null && isPrivileged(highestRole);
    await recordAudit(
      tx,
      buildAuditEntry({
        actorUserId: actor.userId,
        action: active ? 'membership.activate' : 'membership.deactivate',
        targetTable: 'memberships',
        targetId: targetUserId,
        after: { active, sessionsRevoked: !active },
        severity: privileged ? 'high' : undefined,
      })
    );
    return privileged;
  });

  if (touchesPrivileged) {
    await notifyPrivilegedChange(db, actor, {
      targetUserId,
      summary: `회장단 계정이 ${active ? '활성화' : '비활성화'}되었습니다.`,
    });
  }
}

/**
 * 탈퇴를 막아야 하는 경우인지 판정한다(막을 이유가 없으면 null).
 *
 * wouldRemoveLastPrivileged 와 같은 이유로 순수 함수다 — 판단이 "DB 전체의 활성 권한자 수"라는
 * 전역 상태에 걸려 있어, 실 계정이 여러 개인 공용 DB 통합 테스트로는 조건을 만들 수 없다.
 *
 * 비활성화와 달리 **본인 탈퇴는 허용**한다(self_forbidden 아님). 다만 마지막 권한자는 자기 자신도
 * 탈퇴할 수 없다 — 나가면 아무도 권한을 되돌릴 수 없어 동아리가 콘솔에서 잠긴다.
 */
export function withdrawBlockReason(input: {
  isSelf: boolean;
  actorRole: Role;
  /** 대상의 **활성** 최고 역할(마지막 권한자 판단용). 활성 멤버십이 없으면 null. */
  targetRole: Role | null;
  /**
   * 대상이 만료된 것까지 포함해 가진 최고 역할(누가 내보낼 수 있는가 판단용).
   * 안 주면 targetRole 과 같다고 본다. 비활성 sysadmin 은 targetRole 이 null 이라, 이 값이 없으면
   * 회장단이 sysadmin 전용 보호를 지나 영구 삭제할 수 있었다(2026-10-17 보안 감사).
   */
  targetHighestRole?: Role | null;
  activePrivileged: number;
  activeSysadmin: number;
}): 'sysadmin_only' | 'last_sysadmin' | 'last_privileged' | null {
  const { isSelf, actorRole, targetRole, activePrivileged, activeSysadmin } = input;
  const targetHighestRole = input.targetHighestRole ?? targetRole;
  // 남을 내보내는 경우, 시스템관리자는 시스템관리자만 건드릴 수 있다(비활성이어도 마찬가지).
  if (!isSelf && targetHighestRole === 'sysadmin' && actorRole !== 'sysadmin') return 'sysadmin_only';
  if (targetRole === 'sysadmin' && activeSysadmin <= 1) return 'last_sysadmin';
  if (wouldRemoveLastPrivileged(targetRole, null, activePrivileged)) return 'last_privileged';
  return null;
}

/** 탈퇴 계정의 대체 이메일. 원문을 남기지 않으면서 unique 제약을 지킨다. */
function withdrawnEmail(userId: string): string {
  // .invalid 는 예약 TLD 라 실제로 메일이 갈 수 없다(RFC 2606).
  return `withdrawn+${userId}@animalmate.invalid`;
}

/**
 * 탈퇴의 실제 처리 — 개인정보 삭제 + 영구 잠금. 되돌릴 수 없다.
 *
 * 본인·회장단 탈퇴(withdrawMember)와 1년 미접속 자동 탈퇴(inactivity-expiry.ts)가 **같은 함수**를 쓴다.
 * 둘이 지우는 범위가 갈라지면 방침에 적은 "탈퇴하면 지운다"가 경로에 따라 거짓이 된다.
 * 잠금·권한 판단·감사 기록·알림은 부르는 쪽이 한다.
 *
 *  1. 이름·이메일·전화를 지운다(이름은 '탈퇴한 회원', 이메일은 수신 불가 주소로 치환).
 *  2. 모든 멤버십 expired + 팀 배정 해제 → 권한·명단에서 빠진다.
 *  3. session_version + 1 → 열려 있던 모든 기기에서 즉시 로그아웃.
 *  4. withdrawn_at 기록 → loadActor 가 영구 거부.
 */
export async function eraseMemberData(tx: Db, userId: string, now: Date = new Date()): Promise<void> {
  await tx.update(memberships).set({ status: 'expired' }).where(eq(memberships.userId, userId));
  await tx.delete(teamMembers).where(eq(teamMembers.userId, userId));
  await tx
    .update(users)
    .set({
      name: WITHDRAWN_NAME,
      email: withdrawnEmail(userId),
      phone: null,
      withdrawnAt: now,
      sessionVersion: sql`${users.sessionVersion} + 1`,
    })
    .where(eq(users.id, userId));
}

/**
 * 회원 탈퇴 — **되돌릴 수 없다.** 비활성화(setMemberActive)와의 차이:
 * 비활성화는 접근만 끊고 이름·연락처가 그대로 남아 언제든 되살릴 수 있지만,
 * 탈퇴는 개인정보를 실제로 지우고 계정을 영구 잠근다(eraseMemberData).
 *
 * 작성물(예약·양식·문서)은 지우지 않는다. 팀이 쓰던 공지 양식이나 챗봇 문서가 사람 한 명
 * 나갈 때마다 사라지면 다음 학기 운영이 막힌다 — 작성자 표기만 '탈퇴한 회원'이 된다.
 *
 * @param actor 수행자. 본인 탈퇴면 actor.userId === targetUserId.
 */
export async function withdrawMember(db: Db, actor: Actor, targetUserId: string): Promise<void> {
  const isSelf = targetUserId === actor.userId;
  // 남을 내보내는 것은 권한 회수와 같은 무게다. 본인 탈퇴는 누구나 할 수 있다.
  if (!isSelf) requireAuthorized(actor, { kind: 'membership.manage' });

  // 다섯 번의 쓰기를 **한 트랜잭션**으로 묶는다. 예전에는 따로 커밋돼, 중간에 실패하면 멤버십만
  // 내려가고 개인정보는 남은 반쪽 탈퇴가 됐다. 마지막 권한자 판정과 경합하지 않게 잠금도 건다.
  const done = await db.transaction(async (tx) => {
    await lockMembershipChanges(tx);

    const [target] = await tx
      .select({ id: users.id, withdrawnAt: users.withdrawnAt, name: users.name, email: users.email })
      .from(users)
      .where(eq(users.id, targetUserId))
      .limit(1);
    if (!target) throw new MemberError('not_found');
    if (target.withdrawnAt) throw new MemberError('already_withdrawn');
    // 지우기 전에 붙잡아 둔다 — 회장단 탈퇴 알림에 "탈퇴한 회원"만 찍히면 탈취 탐지에 쓸모가 없다.
    const targetLabel = `${target.name} <${target.email}>`;

    const targetRole = await activeRoleOf(tx, targetUserId);
    const targetHighestRole = await highestRoleOf(tx, targetUserId);
    const blocked = withdrawBlockReason({
      isSelf,
      actorRole: actor.role,
      targetRole,
      targetHighestRole,
      activePrivileged: await activePrivilegedCount(tx),
      activeSysadmin: await activeSysadminCount(tx),
    });
    if (blocked) throw new MemberError(blocked);

    await eraseMemberData(tx, targetUserId);

    // 비활성 상태였던 회장단·시스템관리자의 탈퇴도 알린다 — 그래서 만료 포함 역할로 본다.
    const privileged = targetHighestRole != null && isPrivileged(targetHighestRole);
    // ⚠ audit 에 이름·이메일·전화를 남기지 않는다. 방금 지운 개인정보를 감사 기록에 옮겨
    // 적으면 탈퇴가 아무 의미가 없어진다(규칙 #4 는 "무엇을 했는지"를 요구하지 계정 주인의
    // 인적사항을 요구하지 않는다). 누가·언제·어떤 계정인지는 actor/targetId/시각으로 충분하다.
    await recordAudit(
      tx,
      buildAuditEntry({
        actorUserId: actor.userId,
        action: isSelf ? 'membership.withdraw_self' : 'membership.withdraw_forced',
        targetTable: 'users',
        targetId: targetUserId,
        before: { role: targetRole ?? targetHighestRole },
        after: { withdrawn: true, personalDataErased: true },
        severity: privileged ? 'high' : undefined,
      })
    );
    return { privileged, targetLabel };
  });

  if (done.privileged) {
    await notifyPrivilegedChange(db, actor, {
      targetUserId,
      targetLabel: done.targetLabel,
      summary: isSelf ? '회장단 계정이 스스로 탈퇴했습니다.' : '회장단 계정이 강제 탈퇴 처리되었습니다.',
      detail: '탈퇴는 되돌릴 수 없습니다. 인수인계가 끝나지 않았다면 즉시 확인해 주세요.',
    });
  }
}
