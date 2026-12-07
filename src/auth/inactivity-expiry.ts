// 미접속 자동 탈퇴 — **1년 넘게 로그인 상태로 들어오지 않은 계정**을 탈퇴 처리한다(필수원칙 #2).
//
// 탈퇴는 본인 탈퇴와 똑같이 이름·이메일·전화를 지우고 계정을 영구 잠근다(members.ts eraseMemberData).
// 개인정보처리방침이 "마지막 접속일은 자동 탈퇴와 개인정보 파기에 쓴다"고 고지하므로, 이 잡이 그 약속이다.
//
// 기준이 활동인 이유: 쓰는 사람은 들어올 때마다 저절로 갱신되고(loadActor 가 last_seen_at 을 하루 한 번 쓴다)
// 안 쓰는 사람만 정리된다 — 사람이 매 학기 연장해 줄 필요가 없다.
//
// 크론은 시스템 행위라 actor 가 없다(actorUserId=null).

import { and, eq, inArray, isNull, ne, sql } from 'drizzle-orm';
import type { Db } from '@/db/types';
import { memberships, users } from '@/db/schema';
import { isPrivileged, ROLE_RANK, type Role } from './permissions';
import { eraseMemberData, lockMembershipChanges, SYSTEM_EMAIL } from './members';
import { buildAuditEntry, recordAudit } from './audit';
import { privilegedAlertRecipients } from './operators';
import { defaultMailer, type Mailer } from './mailer';
import { describeError } from '@/http/error-text';

/** 이 기간 넘게 안 들어오면 자동 탈퇴된다. */
export const INACTIVE_LIMIT_DAYS = 365;

const DAY_MS = 86_400_000;

const PRIVILEGED_LABEL: Partial<Record<Role, string>> = { board: '회장단', sysadmin: '시스템관리자' };

/**
 * 마지막 활동이 기준을 넘겼는가(순수).
 *
 * `lastSeen` 이 없으면(옛 계정·마이그레이션 직후) **가입 시각**을 쓴다 — 한 번도 안 들어온 사람은
 * 가입한 날이 곧 마지막 활동이다. 둘 다 없는 경우는 판단 근거가 없으므로 **탈퇴시키지 않는다**
 * (되돌릴 수 없는 일을 근거 없이 하느니 남겨 두고 사람이 보는 쪽이 낫다).
 */
export function isInactive(
  lastSeen: Date | null,
  createdAt: Date | null,
  now: Date,
  limitDays: number = INACTIVE_LIMIT_DAYS
): boolean {
  const basis = lastSeen ?? createdAt;
  if (!basis) return false;
  return now.getTime() - basis.getTime() > limitDays * DAY_MS;
}

/**
 * 이번에 탈퇴시킬 대상 중 **권한자를 빼야 하는가**(순수).
 *
 * 마지막 회장단·시스템관리자까지 사라지면 콘솔에서 아무도 권한을 되돌릴 수 없다 — 사람이 하는
 * 강등·탈퇴에는 이 보호가 여러 겹 있다(members.ts 의 last_privileged·last_sysadmin).
 * 1년이나 방치된 계정이라도, **잠긴 콘솔보다는 남아 있는 계정 하나가 낫다.**
 *
 * @param activePrivileged 지금 활성 권한자 수
 * @param lapsingPrivileged 이번에 탈퇴 대상인 권한자 수
 */
export function wouldOrphanConsole(activePrivileged: number, lapsingPrivileged: number): boolean {
  return lapsingPrivileged > 0 && activePrivileged - lapsingPrivileged <= 0;
}

/**
 * 이번에 탈퇴시킬 대상 중 **마지막 sysadmin 을 빼야 하는가**(순수).
 *
 * `board` 가 남아 있어 콘솔 전체는 잠기지 않더라도, `sysadmin` 이 0 명이 되면 sysadmin 임명·회수·
 * 비활성화 등 sysadmin 전용 권한을 아무도 되돌릴 수 없다(DB 직접 수정 필요).
 */
export function wouldOrphanSysadmin(activeSysadmin: number, lapsingSysadmin: number): boolean {
  return lapsingSysadmin > 0 && activeSysadmin - lapsingSysadmin <= 0;
}

/**
 * 탈퇴 후보를 콘솔·sysadmin 잠금 방지를 위해 남길 계정과 실제로 탈퇴시킬 계정으로 나눈다(순수).
 *
 * @param lapsed 후보. `role` = 지금 **활성** 멤버십 중 최고 역할(없으면 null — 권한자가 아니다).
 */
export function planInactivityWithdrawal<T extends { userId: string; role: string | null }>(
  lapsed: T[],
  activePrivileged: number,
  activeSysadmin: number
): { toWithdraw: T[]; keptToAvoidLockout: number } {
  const privileged = (r: string | null) => r != null && isPrivileged(r as Role);
  const lapsingPrivilegedUsers = new Set(lapsed.filter((l) => privileged(l.role)).map((l) => l.userId));
  const lapsingSysadminUsers = new Set(lapsed.filter((l) => l.role === 'sysadmin').map((l) => l.userId));

  let toWithdraw = lapsed;
  if (wouldOrphanConsole(activePrivileged, lapsingPrivilegedUsers.size)) {
    toWithdraw = lapsed.filter((l) => !privileged(l.role));
  } else if (wouldOrphanSysadmin(activeSysadmin, lapsingSysadminUsers.size)) {
    toWithdraw = lapsed.filter((l) => l.role !== 'sysadmin');
  }
  return { toWithdraw, keptToAvoidLockout: lapsed.length - toWithdraw.length };
}

export interface InactivityWithdrawalSummary {
  checkedAt: string;
  limitDays: number;
  /** 탈퇴 처리한 계정 수. */
  withdrawn: number;
  /** 그중 회장단·시스템관리자였던 계정 수. 0 이 아니면 회장단에게 알린다. */
  privilegedWithdrawn: number;
  /** 콘솔 잠금 방지로 **일부러 남긴** 권한자 계정 수. 0 이 아니면 사람이 확인해야 한다. */
  keptToAvoidLockout: number;
}

export interface WithdrawalDeps {
  now?: Date;
  limitDays?: number;
  mailer?: Mailer;
  alertEmails?: () => Promise<string[]>;
}

/**
 * 1년 넘게 안 들어온 계정을 탈퇴 처리한다(개인정보 삭제 + 영구 잠금).
 * 한 트랜잭션으로 처리한다 — 한 사람의 정보가 반만 지워지거나, 감사 기록 없이 지워지면 안 된다.
 * 시스템 계정(SYSTEM_EMAIL)은 사람이 아니라 대상에서 뺀다.
 */
export async function withdrawInactiveMembers(
  db: Db,
  deps: WithdrawalDeps = {}
): Promise<InactivityWithdrawalSummary> {
  const now = deps.now ?? new Date();
  const limitDays = deps.limitDays ?? INACTIVE_LIMIT_DAYS;
  const cutoff = new Date(now.getTime() - limitDays * DAY_MS);

  const result = await db.transaction(async (tx) => {
    await lockMembershipChanges(tx);

    // raw SQL 조각에는 Date 를 그대로 넘기지 않는다 — 드라이버가 타입 정보를 못 받아
    // "string argument must be of type string" 으로 죽는다. ISO 문자열 + 명시 캐스트로 넘긴다.
    const candidates = await tx
      .select({ userId: users.id, name: users.name, lastSeenAt: users.lastSeenAt, createdAt: users.createdAt })
      .from(users)
      .where(
        and(
          isNull(users.withdrawnAt),
          ne(users.email, SYSTEM_EMAIL),
          sql`coalesce(${users.lastSeenAt}, ${users.createdAt}) < ${cutoff.toISOString()}::timestamptz`
        )
      );
    const lapsedUsers = candidates.filter((c) => isInactive(c.lastSeenAt, c.createdAt, now, limitDays));
    if (lapsedUsers.length === 0) return { withdrawn: [], keptToAvoidLockout: 0 };

    // 잠금 방지 판단은 **지금 활성인** 역할로 한다 — 지금 콘솔을 쥔 사람 수의 문제다.
    const roleRows = await tx
      .select({ userId: memberships.userId, role: memberships.role })
      .from(memberships)
      .where(and(eq(memberships.status, 'active'), inArray(memberships.userId, lapsedUsers.map((u) => u.userId))));
    const activeRole = new Map<string, Role>();
    for (const r of roleRows) {
      const prev = activeRole.get(r.userId);
      if (!prev || ROLE_RANK[r.role] > ROLE_RANK[prev]) activeRole.set(r.userId, r.role);
    }
    const lapsed = lapsedUsers.map((u) => ({ ...u, role: activeRole.get(u.userId) ?? null }));

    const [[privRow], [sysRow]] = await Promise.all([
      tx
        .select({ n: sql<number>`count(distinct ${memberships.userId})::int` })
        .from(memberships)
        .innerJoin(users, eq(users.id, memberships.userId))
        .where(and(eq(memberships.status, 'active'), isNull(users.withdrawnAt), inArray(memberships.role, ['board', 'sysadmin']))),
      tx
        .select({ n: sql<number>`count(distinct ${memberships.userId})::int` })
        .from(memberships)
        .innerJoin(users, eq(users.id, memberships.userId))
        .where(and(eq(memberships.status, 'active'), isNull(users.withdrawnAt), eq(memberships.role, 'sysadmin'))),
    ]);

    const { toWithdraw, keptToAvoidLockout } = planInactivityWithdrawal(lapsed, privRow?.n ?? 0, sysRow?.n ?? 0);

    for (const u of toWithdraw) {
      await eraseMemberData(tx, u.userId, now);
      // 이름·이메일·전화는 남기지 않는다 — 방금 지운 개인정보를 감사 기록에 옮겨 적으면 파기가 아니다.
      // 누구였는지는 targetId(계정 id)로, 왜 지워졌는지는 reason 으로 충분하다(규칙 #4).
      await recordAudit(
        tx,
        buildAuditEntry({
          actorUserId: null,
          action: 'membership.withdraw_inactive',
          targetTable: 'users',
          targetId: u.userId,
          before: { role: u.role, lastSeenAt: (u.lastSeenAt ?? u.createdAt)?.toISOString() ?? null },
          after: { withdrawn: true, personalDataErased: true, reason: 'inactive', limitDays },
          severity: 'high',
        })
      );
    }

    return { withdrawn: toWithdraw, keptToAvoidLockout };
  });

  // 회장단 알림에 쓸 이름은 지우기 전에 읽어 둔 값이다. 감사 기록에는 남기지 않는다.
  const privilegedWithdrawn = result.withdrawn
    .filter((u) => u.role != null && isPrivileged(u.role))
    .map((u) => `${u.name} (${PRIVILEGED_LABEL[u.role!] ?? u.role})`);

  const summary: InactivityWithdrawalSummary = {
    checkedAt: now.toISOString(),
    limitDays,
    withdrawn: result.withdrawn.length,
    privilegedWithdrawn: privilegedWithdrawn.length,
    keptToAvoidLockout: result.keptToAvoidLockout,
  };

  if (summary.privilegedWithdrawn > 0 || summary.keptToAvoidLockout > 0) {
    await alertPrivileged(db, summary, privilegedWithdrawn, deps);
  }
  await recordSummary(db, summary);
  return summary;
}

/**
 * 관리자 계정에 관한 결과를 회장단에게 알린다.
 *
 * - 회장단·시스템관리자가 자동 탈퇴됐다 — 되돌릴 수 없는 일이라 누가 빠졌는지 알아야 인수인계를 챙긴다.
 * - 마지막 권한자를 일부러 남겼다 — 조용히 넘어가면 "1년 방치된 계정이 유일한 관리자"라는 상태가
 *   아무에게도 보이지 않는다(규칙 #5: 이상을 조용히 삼키지 않는다).
 */
async function alertPrivileged(
  db: Db,
  summary: InactivityWithdrawalSummary,
  privilegedWithdrawn: string[],
  deps: WithdrawalDeps
): Promise<void> {
  try {
    const to = deps.alertEmails ? await deps.alertEmails() : await privilegedAlertRecipients(db);
    if (to.length === 0) return;

    const parts: string[] = [];
    if (privilegedWithdrawn.length > 0) {
      parts.push(
        `${summary.limitDays}일 넘게 접속하지 않은 관리자 계정이 자동 탈퇴되었습니다(되돌릴 수 없습니다).\n` +
          privilegedWithdrawn.map((n) => `- ${n}`).join('\n')
      );
    }
    if (summary.keptToAvoidLockout > 0) {
      parts.push(
        `${summary.limitDays}일 넘게 접속하지 않은 회장단·시스템관리자 계정 ${summary.keptToAvoidLockout}건은\n` +
          `자동 탈퇴 대상이었지만, 탈퇴시키면 콘솔에서 아무도 권한을 되돌릴 수 없게 되어 그대로 두었습니다.\n\n` +
          `지금 활동 중인 분을 회장단으로 지정한 뒤, 쓰지 않는 계정을 정리해 주세요.\n` +
          `(회원·팀 관리 화면에서 역할을 바꿀 수 있습니다.)`
      );
    }

    const mailer = deps.mailer ?? defaultMailer();
    await mailer.send({
      to,
      subject:
        summary.keptToAvoidLockout > 0
          ? '[애니멀메이트] ⚠️ 마지막 관리자 계정이 장기 미접속입니다'
          : '[애니멀메이트] 장기 미접속 관리자 계정이 자동 탈퇴되었습니다',
      text: parts.join('\n\n'),
    });
  } catch (e) {
    await recordAudit(
      db,
      buildAuditEntry({
        actorUserId: null,
        action: 'cron.inactivity_withdrawal.alert_failed',
        targetTable: 'users',
        targetId: null,
        after: { error: describeError(e) },
        severity: 'high',
      })
    );
  }
}

async function recordSummary(db: Db, summary: InactivityWithdrawalSummary): Promise<void> {
  // 할 일이 없던 날은 남기지 않는다 — 매일 도는 잡이라 빈 요약을 쌓으면 감사 기록이 묻힌다(결정 63).
  if (summary.withdrawn === 0 && summary.keptToAvoidLockout === 0) return;
  await recordAudit(
    db,
    buildAuditEntry({
      actorUserId: null,
      action: 'cron.inactivity_withdrawal',
      targetTable: 'users',
      targetId: null,
      after: summary,
    })
  );
}
