// scheduled_posts 서비스 — 예약 글 작성/상태 전이 + 발행 결과 적용.
// 상태머신(state-machine.ts)을 DB 에 반영한다. 사용자 행위는 권한+audit, 발행 워커 적용은 시스템(무액터).

import { and, asc, eq, inArray, lt, lte, notInArray, or } from 'drizzle-orm';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import { scheduledPosts, events } from '@/db/schema';
import type * as schema from '@/db/schema';
import type { Actor, Ownership } from '@/auth/permissions';
import { requireAuthorized } from '@/auth/guard';
import { buildAuditEntry, recordAudit } from '@/auth/audit';
import { assertTransition, nextStateForResult, type PublishResult } from './state-machine';
import { renderForPublish } from './final-render';
import { computeMissing } from './reservations';
import { getWritableBoard } from '@/boards/service';

type DB = PostgresJsDatabase<typeof schema>;
export type ScheduledPost = typeof scheduledPosts.$inferSelect;

export interface CreatePostInput {
  ownerType: Ownership['ownerType'];
  ownerId: string;
  boardMenuid: number;
  eventId?: string | null; // 봉사 회차 연결(일반 공지는 null)
  title: string;
  contentMd: string;
  imageUrls?: string[] | null;
  publishAt?: Date | null;
}

function ownershipOf(post: ScheduledPost): Ownership {
  return { ownerType: post.ownerType, ownerId: post.ownerId };
}

export async function getPost(db: DB, id: string): Promise<ScheduledPost | null> {
  const [row] = await db.select().from(scheduledPosts).where(eq(scheduledPosts.id, id)).limit(1);
  return row ?? null;
}

/** 예약 글 초안 생성(운영진 이상). status='draft'. */
export async function createDraft(db: DB, actor: Actor, input: CreatePostInput): Promise<ScheduledPost> {
  requireAuthorized(actor, { kind: 'post.create' });
  const [row] = await db
    .insert(scheduledPosts)
    .values({
      ownerType: input.ownerType,
      ownerId: input.ownerId,
      authorUserId: actor.userId,
      boardMenuid: input.boardMenuid,
      eventId: input.eventId ?? null,
      title: input.title,
      contentMd: input.contentMd,
      imageUrls: input.imageUrls ?? null,
      publishAt: input.publishAt ?? null,
      status: 'draft',
    })
    .returning();
  await recordAudit(
    db,
    buildAuditEntry({ actorUserId: actor.userId, action: 'post.create', targetTable: 'scheduled_posts', targetId: row!.id, after: row })
  );
  return row!;
}

export class NotReadyError extends Error {
  readonly status = 422;
  constructor(readonly missing: string[]) {
    super(`필수 필드 미완성: ${missing.join(', ')}`);
    this.name = 'NotReadyError';
  }
}

/**
 * draft → ready. 필수 필드 완성 검증 후 전이(소유자/회장단).
 * 봉사 회차(event_id) 연결 시 일시/장소/정원(event)도 필수. 봉사 외 일반 공지는 제목/본문/발행시각만.
 */
export async function markReady(db: DB, actor: Actor, id: string): Promise<ScheduledPost> {
  const post = await getPost(db, id);
  if (!post) throw new Error(`scheduled_post not found: ${id}`);
  const { override } = requireAuthorized(actor, { kind: 'post.modify', owner: ownershipOf(post) });

  const missing: string[] = [];
  if (!post.title?.trim()) missing.push('title');
  if (!post.contentMd?.trim()) missing.push('content');
  if (post.boardMenuid == null) missing.push('board');
  if (post.publishAt == null) missing.push('publish_at');

  if (post.eventId) {
    const [ev] = await db.select().from(events).where(eq(events.id, post.eventId)).limit(1);
    if (!ev) missing.push('event');
    else {
      if (ev.status === 'canceled') missing.push('event_canceled');
      if (ev.eventDate == null) missing.push('event_date');
      if (!ev.place?.trim()) missing.push('place');
      if (ev.capacity == null || ev.capacity <= 0) missing.push('capacity');
    }
  }
  // 발행 직전 치환으로도 채워지지 않는 플레이스홀더가 남으면 완성으로 볼 수 없다
  // ({{장소}} 같은 글자가 그대로 카페에 나가는 사고 방지 — CLAUDE.md 규칙 #6).
  const rendered = await renderForPublish(db, post);
  for (const key of rendered.unresolved) missing.push(`{{${key}}}`);

  if (missing.length) throw new NotReadyError(missing); // 빈 공지 발행 방지(안전장치)

  assertTransition(post.status, 'ready');
  return updateStatus(db, id, { status: 'ready' }, actor, 'post.ready', post, override);
}

/** 지금은 취소할 수 없는 예약(이미 발행됐거나 워커가 카페에 쓰는 중). 라우트에서 409 로 매핑. */
export class PostNotCancelableError extends Error {
  readonly status = 409;
  constructor(readonly postStatus: 'published' | 'publishing') {
    super(
      postStatus === 'published'
        ? '이미 발행된 예약은 취소할 수 없습니다.'
        : '지금 카페에 올리는 중이라 취소할 수 없습니다. 잠시 뒤 결과를 확인해 주세요.'
    );
    this.name = 'PostNotCancelableError';
  }
}

/**
 * 예약 취소 — published 전까지 소유자/회장단이 하드 삭제.
 * 연결된 event 가 다른 예약글을 더 갖지 않으면 event.status 도 canceled 로 전이한다(고아 방지).
 * (예전엔 event 를 그대로 남겼는데, 그 고아 event 가 챗봇 봉사 목록에 뜨는 원인이었다 — 07-DECISIONS 20.
 *  삭제가 아니라 status 전이 = 소프트. FK·이력은 보존된다.)
 */
export async function cancelPost(db: DB, actor: Actor, id: string): Promise<void> {
  const post = await getPost(db, id);
  if (!post) throw new Error(`scheduled_post not found: ${id}`);
  const { override } = requireAuthorized(actor, { kind: 'post.modify', owner: ownershipOf(post) });
  if (post.status === 'published' || post.status === 'publishing') throw new PostNotCancelableError(post.status);

  await db.transaction(async (tx) => {
    // **워커가 점유하지 않았을 때만** 지운다(조건부 DELETE). 'publishing' 은 워커가 지금 카페에 쓰는 중이라,
    // 그때 행을 지우면 카페에는 글이 올라가는데 DB 행과 발행 감사 기록은 사라진 고아 글이 된다
    // (2026-10-17 보안 감사). 위 검사와 이 삭제 사이에 워커가 집어 가는 경합도 여기서 걸린다.
    const removed = await tx
      .delete(scheduledPosts)
      .where(and(eq(scheduledPosts.id, id), notInArray(scheduledPosts.status, ['published', 'publishing'])))
      .returning({ id: scheduledPosts.id });
    if (removed.length === 0) {
      const now = await getPost(tx, id);
      throw new PostNotCancelableError(now?.status === 'published' ? 'published' : 'publishing');
    }
    let eventCanceled = false;
    if (post.eventId) {
      // 이 event 를 참조하는 예약글이 더 남아 있는지(없으면 고아 → canceled).
      const [other] = await tx
        .select({ id: scheduledPosts.id })
        .from(scheduledPosts)
        .where(eq(scheduledPosts.eventId, post.eventId))
        .limit(1);
      if (!other) {
        await tx.update(events).set({ status: 'canceled' }).where(eq(events.id, post.eventId));
        eventCanceled = true;
      }
    }
    await recordAudit(
      tx,
      buildAuditEntry({
        actorUserId: actor.userId,
        action: 'post.cancel',
        targetTable: 'scheduled_posts',
        targetId: id,
        before: { status: post.status, title: post.title },
        after: eventCanceled ? { eventCanceled: true, eventId: post.eventId } : undefined,
        override,
      })
    );
  });
}

/**
 * 워커가 카페에 쓰는 중(`publishing`)이거나 이미 발행된 예약, 또는 읽은 뒤 그 사이에 상태가 바뀐 예약. 라우트에서 409.
 * 쓰는 중인 예약을 사람이 `scheduled` 로 되돌리면 워커의 결과 반영이 건너뛰어지고 다음 분에 **한 번 더** 올라간다 —
 * 카페에는 삭제 API 가 없어 되돌릴 수 없다.
 */
export class PostBusyError extends Error {
  readonly status = 409;
  constructor() {
    super('발행 중이거나 이미 발행된 예약, 또는 방금 다른 곳에서 바뀐 예약입니다. 목록을 새로고침해 주세요.');
    this.name = 'PostBusyError';
  }
}

export class NoEventError extends Error {
  readonly status = 400;
  constructor() {
    super('이 예약에는 봉사 회차가 없습니다(일반 공지).');
    this.name = 'NoEventError';
  }
}

/**
 * 봉사 회차만 취소 — **발행된 뒤에도 할 수 있다.**
 *
 * 왜 따로 필요한가: `cancelPost` 는 발행된 예약을 거부한다(카페 글을 되돌릴 수 없으니 맞는 규칙).
 * 그런데 **봉사 자체가 취소되면 챗봇 안내는 즉시 멈춰야 한다.** 챗봇의 봉사 목록은
 * "취소 아님 + 장소 있음"으로 회차를 고르므로(07-DECISIONS 24), 회차가 살아 있는 한
 * 계속 "다가오는 봉사"로 안내한다. 2026-07-31 에 테스트로 올린 글의 회차가 실제로 그렇게
 * 안내됐고, 발행된 예약이라 화면에서 손댈 방법이 아예 없었다.
 *
 * 예약글(scheduled_posts)은 **남긴다** — 카페에 실제로 나갔다는 기록이라 지우면 이력이 사라진다.
 * 카페 글 자체는 API 로 지울 수 없다. 사람이 카페에서 지우거나 댓글로 알려야 한다.
 */
export async function cancelEvent(db: DB, actor: Actor, id: string): Promise<void> {
  const post = await getPost(db, id);
  if (!post) throw new Error(`scheduled_post not found: ${id}`);
  const { override } = requireAuthorized(actor, { kind: 'post.modify', owner: ownershipOf(post) });
  const eventId = post.eventId;
  if (!eventId) throw new NoEventError();

  await db.transaction(async (tx) => {
    const [before] = await tx.select().from(events).where(eq(events.id, eventId)).limit(1);
    if (!before || before.status === 'canceled') return; // 이미 취소됨 — 두 번 눌러도 탈이 없게.

    await tx.update(events).set({ status: 'canceled' }).where(eq(events.id, eventId));
    await recordAudit(
      tx,
      buildAuditEntry({
        actorUserId: actor.userId,
        action: 'event.cancel',
        targetTable: 'events',
        targetId: eventId,
        before: { status: before.status, place: before.place },
        // 이미 카페에 나간 공지의 회차를 취소한 것인지 남긴다 — 사후에 "왜 안내가 달랐나"를 되짚는 근거.
        after: { status: 'canceled', postId: id, postStatus: post.status },
        severity: 'high',
        override,
      })
    );
  });
}

/**
 * → scheduled(발행 대기 큐 진입). 화면에서는 실패한 예약의 "재시도"가 이 길이다.
 *
 * **ready 로 올릴 때와 같은 완성 검사를 다시 한다.** 상태머신이 draft·failed → scheduled 를 바로
 * 허용하는데, 예전에는 여기서 아무것도 보지 않아 API 를 직접 부르면 일시·장소·정원·본문이 빈
 * 초안을 곧장 발행 대기로 올릴 수 있었다(2026-10-17 보안 감사 — 규칙 #6 "빈 공지가 카페에 나가면
 * 안 된다"). 판정은 예약 화면이 쓰는 computeMissing 그대로다(문구가 화면의 '부족한 항목'과 같다).
 * 게시판도 지금 쓸 수 있는지 본다 — 실패 뒤 재시도 사이에 게시판이 꺼졌을 수 있다.
 */
export async function schedulePost(db: DB, actor: Actor, id: string): Promise<ScheduledPost> {
  const post = await getPost(db, id);
  if (!post) throw new Error(`scheduled_post not found: ${id}`);
  const { override } = requireAuthorized(actor, { kind: 'post.modify', owner: ownershipOf(post) });
  // 상태표의 `publishing → scheduled` 는 워커가 결과를 반영할 때 쓰는 전이다 — 사람의 "재시도"는 여기서 막는다.
  if (post.status === 'publishing' || post.status === 'published') throw new PostBusyError();
  assertTransition(post.status, 'scheduled');

  const [ev] = post.eventId ? await db.select().from(events).where(eq(events.id, post.eventId)).limit(1) : [];
  const rendered = await renderForPublish(db, post);
  const missing = computeMissing(post, ev ?? null, rendered.unresolved);
  if (post.boardMenuid != null && !(await getWritableBoard(db, post.boardMenuid)) && !missing.includes('게시판')) {
    missing.push('게시판');
  }
  if (missing.length) throw new NotReadyError(missing);

  // 실패(failed) 건 재시도 시 누적 실패 횟수·사유를 초기화해야 다음 1회 오류로 즉시 다시 failed 되지 않는다.
  return updateStatus(db, id, { status: 'scheduled', retryCount: 0, failReason: null }, actor, 'post.schedule', post, override);
}

/** 발행 대상(due) 조회: scheduled + publish_at <= now + 15초(시계 오차·크론 경계 보정), 소량(≤limit). 발행 워커용. */
/**
 * 워커가 죽은 채 남은 publishing 점유를 회수하기까지의 시간.
 * 한 사이클 최대치(5건 × 30초 = 2분30초)보다 넉넉해야 살아 있는 워커의 글을 빼앗지 않는다.
 */
export const PUBLISH_LEASE_MS = 10 * 60_000;

/**
 * 발행 대상을 **원자적으로 점유**해서 가져온다.
 *
 * 왜 단순 SELECT 가 아닌가: pg_cron 이 매분 도는데 한 사이클은 건당 30초씩 걸린다(5건 = 2분).
 * 예전에는 SELECT 로 목록만 읽고 카페 쓰기가 끝난 뒤에야 상태를 바꿔서, 그 사이에 시작된
 * 다음 워커가 아직 scheduled 인 같은 글을 다시 집어 갔다. 정기 봉사 공지처럼 여러 팀 글이
 * 같은 시각에 걸리면 흔히 일어나고, 카페는 삭제 API 가 없어 중복 게시를 되돌릴 수 없다.
 *
 * 조건부 UPDATE 는 원자적이라 두 워커가 동시에 실행돼도 한쪽만 행을 가져간다(pgbouncer 환경에서
 * 세션 단위 advisory lock 은 쓸 수 없으므로 이 방식이 맞다).
 */
export async function claimDuePosts(db: DB, now: Date, limit = 5): Promise<ScheduledPost[]> {
  // 15초 세이프티 버퍼: pg_cron 경계 및 서버간 시계 오차(1~5초)로 인해 정시(예: 14:30:00) 예약이
  // 14:29:59.9 에 진입하여 14:31:00 크론으로 1분 밀리는 현상을 근본 방지한다.
  const cutoff = new Date(now.getTime() + 15_000);
  const staleBefore = new Date(now.getTime() - PUBLISH_LEASE_MS);
  const take = Math.min(limit, 5); // 함수 타임아웃 방지: 한 사이클 최대 5건(02-TECH-STACK §3)

  const candidates = await db
    .select({ id: scheduledPosts.id })
    .from(scheduledPosts)
    .where(
      and(
        lte(scheduledPosts.publishAt, cutoff),
        or(
          eq(scheduledPosts.status, 'scheduled'),
          // 점유한 채 죽은 워커의 글을 회수한다(그대로 두면 영영 발행되지 않는다).
          and(eq(scheduledPosts.status, 'publishing'), lt(scheduledPosts.updatedAt, staleBefore))
        )
      )
    )
    .orderBy(asc(scheduledPosts.publishAt))
    .limit(take);

  if (candidates.length === 0) return [];

  // 후보를 읽는 사이 다른 워커가 가져갔을 수 있다. 여기서 조건을 다시 걸어 실제로 점유된 행만 받는다.
  return db
    .update(scheduledPosts)
    .set({ status: 'publishing', updatedAt: new Date() })
    .where(
      and(
        inArray(
          scheduledPosts.id,
          candidates.map((c) => c.id)
        ),
        or(
          eq(scheduledPosts.status, 'scheduled'),
          and(eq(scheduledPosts.status, 'publishing'), lt(scheduledPosts.updatedAt, staleBefore))
        )
      )
    )
    .returning();
}

/**
 * 발행 시도 결과를 상태머신에 따라 반영한다(시스템/무액터 — 발행 워커가 호출).
 * code 999(rate_limited)는 failed 로 가지 않고 scheduled 유지(대기 후 재시도).
 */
export async function applyPublishResult(
  db: DB,
  post: ScheduledPost,
  result: PublishResult,
  /** 발행 직전 치환된 최종 제목·본문. 성공 시 DB 에 확정 저장한다(발행된 글은 수정 불가 = 이 기록이 원본). */
  rendered?: { title: string; contentMd: string }
): Promise<ScheduledPost | null> {
  const patch = nextStateForResult({ status: post.status, retryCount: post.retryCount }, result);
  const [row] = await db
    .update(scheduledPosts)
    .set({
      status: patch.status,
      retryCount: patch.retryCount,
      ...(patch.status === 'published' && rendered ? { title: rendered.title, contentMd: rendered.contentMd } : {}),
      ...(patch.cafeArticleUrl !== undefined ? { cafeArticleUrl: patch.cafeArticleUrl } : {}),
      ...(patch.failReason !== undefined ? { failReason: patch.failReason } : {}),
      updatedAt: new Date(),
    })
    // 내가 점유한 상태 그대로일 때만 반영한다. 임차가 만료돼 다른 워커가 회수·처리했다면
    // 여기서 걸러져, 뒤늦게 끝난 워커가 남의 결과를 덮어쓰지 않는다.
    .where(and(eq(scheduledPosts.id, post.id), eq(scheduledPosts.status, 'publishing')))
    .returning();

  // 예약이 취소(삭제)됐거나 다른 워커가 이미 처리한 경우 — 조용히 건너뛴다(워커 크래시 방지).
  if (!row) return null;

  const action =
    patch.status === 'published'
      ? 'post.published'
      : patch.status === 'failed'
        ? 'post.failed'
        : patch.waitAndRetry
          ? 'post.rate_limited'
          : 'post.retry';
  await recordAudit(
    db,
    buildAuditEntry({
      actorUserId: null, // 시스템(발행 워커)
      action,
      targetTable: 'scheduled_posts',
      targetId: post.id,
      before: { status: post.status, retryCount: post.retryCount },
      after: { status: patch.status, retryCount: patch.retryCount, cafeArticleUrl: patch.cafeArticleUrl },
    })
  );
  return row;
}

/**
 * 게시 시도 없이 즉시 failed 로 확정한다(발행 워커 전용, 시스템/무액터).
 * 미치환 플레이스홀더처럼 **재시도해도 저절로 풀리지 않는** 사유에 쓴다 — 운영진이 값을 채운 뒤
 * 예약 큐에서 "재시도(발행 대기)"로 되돌려야 다시 발행 대상이 된다.
 */
export async function markUnpublishable(db: DB, post: ScheduledPost, reason: string): Promise<ScheduledPost | null> {
  const [row] = await db
    .update(scheduledPosts)
    .set({ status: 'failed', failReason: reason, updatedAt: new Date() })
    .where(and(eq(scheduledPosts.id, post.id), eq(scheduledPosts.status, 'publishing')))
    .returning();
  if (!row) return null; // 취소(삭제)됐거나 다른 워커가 이미 처리함
  await recordAudit(
    db,
    buildAuditEntry({
      actorUserId: null, // 시스템(발행 워커)
      action: 'post.blocked',
      targetTable: 'scheduled_posts',
      targetId: post.id,
      before: { status: post.status },
      after: { status: 'failed', failReason: reason },
    })
  );
  return row;
}

async function updateStatus(
  db: DB,
  id: string,
  set: { status: ScheduledPost['status']; retryCount?: number; failReason?: string | null },
  actor: Actor,
  action: string,
  before: ScheduledPost,
  /** 회장단이 남의 예약을 바꿨는가(소유권 우회) — 감사에 [override] 로 남는다. */
  override = false
): Promise<ScheduledPost> {
  const [row] = await db
    .update(scheduledPosts)
    .set({
      status: set.status,
      ...(set.retryCount !== undefined ? { retryCount: set.retryCount } : {}),
      ...(set.failReason !== undefined ? { failReason: set.failReason } : {}),
      updatedAt: new Date(),
    })
    // 읽었던 상태 그대로일 때만 쓴다. 그 사이 워커가 점유했거나 다른 사람이 바꿨으면 덮어쓰지 않는다.
    .where(and(eq(scheduledPosts.id, id), eq(scheduledPosts.status, before.status)))
    .returning();
  if (!row) throw new PostBusyError();
  await recordAudit(
    db,
    buildAuditEntry({
      actorUserId: actor.userId,
      action,
      targetTable: 'scheduled_posts',
      targetId: id,
      before: { status: before.status },
      after: { status: set.status },
      override,
    })
  );
  return row!;
}
