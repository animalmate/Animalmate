// 발행 워커 — due 예약 글을 카페에 게시하고 상태를 반영한다. pg_cron(매분) → /api/cron/publish 가 호출.
//
// 규칙:
//  - 한 사이클 소량(≤5건)만 처리(함수 타임아웃 회피, 02-TECH-STACK §3).
//  - 실제 게시 시 건별 지연(기본 30초)으로 code 999(연속 게시 방지) 회피. code 999 는 실패가 아니라
//    대기 후 재시도(state-machine). dryRun 이면 네트워크·지연 없음.
//  - 처리 요약을 반환하고 audit_logs 에도 남긴다(크론 관제 로그).

import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import type * as schema from '@/db/schema';
import { events } from '@/db/schema';
import { eq } from 'drizzle-orm';
import { claimDuePosts, applyPublishResult, markUnpublishable, type ScheduledPost } from './scheduled-posts';
import { classifyPublishResponse, type PublishResult } from './state-machine';
import { renderForPublish } from './final-render';
import { postArticle, type CafeWriteResult } from '@/naver/cafe-write';
import { getWritableBoard } from '@/boards/service';
import { buildAuditEntry, recordAudit } from '@/auth/audit';
import type { Mailer } from '@/auth/mailer';
import { defaultMailer } from '@/auth/mailer';
import { boardEmails } from '@/auth/operators';
import { describeError } from '@/http/error-text';

type DB = PostgresJsDatabase<typeof schema>;

export interface PostTiming {
  postId: string;
  apiStart: string;
  apiEnd: string;
  durationMs: number;
}

export interface PublishSummary {
  startedAt: string;
  finishedAt?: string;
  dryRun: boolean;
  processed: number;
  published: number;
  waited: number; // code 999 rate_limited — 대기 후 재시도
  failed: number;
  blocked: number; // 미치환 플레이스홀더로 게시하지 않고 차단한 건수
  articleUrls: string[];
  timings?: {
    dueFetchedAt: string;
    posts: PostTiming[];
  };
}

export interface WorkerDeps {
  /** 기본: env NAVER_PUBLISH_DRY_RUN !== 'false' (즉 기본 dryRun=true). */
  dryRun?: boolean;
  limit?: number; // 기본 5
  delayMs?: number; // 실게시 건별 간격(기본 30000). dryRun 이면 미적용.
  now?: Date;
  clubId?: string; // 기본 env NAVER_CAFE_CLUB_ID
  /** 테스트 주입: 카페 쓰기. 기본은 postArticle(dryRun 반영). */
  cafeWrite?: (post: ScheduledPost, ctx: { accessToken: string; dryRun: boolean }) => Promise<CafeWriteResult>;
  /** 실게시 시 access token 공급(기본: naver_tokens 갱신). dryRun 이면 호출 안 함. */
  accessTokenProvider?: () => Promise<string>;
  sleep?: (ms: number) => Promise<void>;
  /** 발행 실패 알림 메일러(기본: defaultMailer — SMTP 미설정이면 dry). */
  mailer?: Mailer;
  /** 실패 알림 수신자(기본: 활성 회장단·시스템관리자 이메일). */
  alertEmails?: () => Promise<string[]>;
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export async function runPublishWorker(db: DB, deps: WorkerDeps = {}): Promise<PublishSummary> {
  const dryRun = deps.dryRun ?? process.env.NAVER_PUBLISH_DRY_RUN !== 'false';
  const limit = Math.min(deps.limit ?? 5, 5);
  const delayMs = deps.delayMs ?? 30_000;
  const now = deps.now ?? new Date();
  const clubId = deps.clubId ?? process.env.NAVER_CAFE_CLUB_ID ?? '';
  const sleep = deps.sleep ?? defaultSleep;

  const summary: PublishSummary = {
    startedAt: now.toISOString(),
    dryRun,
    processed: 0,
    published: 0,
    waited: 0,
    failed: 0,
    blocked: 0,
    articleUrls: [],
  };

  const dueFetchedAt = new Date().toISOString();
  const due = await claimDuePosts(db, now, limit);
  summary.timings = { dueFetchedAt, posts: [] };

  if (due.length === 0) {
    summary.finishedAt = new Date().toISOString();
    // 할 일이 없으면 audit 을 남기지 않는다.
    //
    // 왜: 이 워커는 매분 돈다. 빈 요약을 그대로 쌓으면 하루 1,440줄이고, 2026-07-31 기준
    // 최근 7일 audit_logs 는 크론 11,543줄 대 사람 965줄로 사람이 한 일이 완전히 묻혀 있었다.
    // 그중 cron.publish 10,060줄에서 실제로 뭔가 한 것은 **1줄**이었다. 회장단이 "누가 이 회원을
    // 탈퇴시켰나" 를 되짚는 표인데 99.99% 가 "할 일 없었음" 이면 그 표는 못 쓴다.
    //
    // 관제(크론이 돌긴 했는가)는 이걸로 증명하지 않아도 된다 — pg_cron 이 cron.job_run_details 에
    // 매 실행을 status 와 함께 남기고 있고(2026-07-23 이후 전량 보존), 라우트도 이 요약을 그대로
    // 응답에 실어 Vercel 로그에 남긴다. 실제로 발행·실패·대기가 있었던 사이클은 아래에서 그대로 기록된다.
    return summary;
  }

  // 이번 사이클에 최종 실패(failed)로 확정된 예약 — 재시도 소진분만 알림 대상.
  const failedNow: { title: string; reason: string }[] = [];

  // 실게시일 때만 access token 확보(dryRun 은 토큰 불필요).
  let accessToken = 'dry-run';
  if (!dryRun) {
    const provider = deps.accessTokenProvider ?? (() => defaultAccessToken(db));
    try {
      accessToken = await provider();
    } catch (e) {
      // 토큰 확보에 실패하면 점유(publishing)한 건을 10분 임차 만료까지 방치하지 않고
      // 즉시 상태머신에 오류로 반영해 재시도 큐로 돌리거나(재시도 여유 시) failed + 알림 확정한다.
      const reason = `네이버 토큰 확보 실패: ${describeError(e)}`;
      for (const post of due) {
        const updated = await applyPublishResult(db, post, { kind: 'error', reason });
        if (!updated) continue;
        summary.processed += 1;
        summary.failed += 1;
        if (updated.status === 'failed') {
          failedNow.push({ title: post.title, reason: updated.failReason ?? reason });
        }
      }
      summary.finishedAt = new Date().toISOString();
      if (failedNow.length > 0) await sendFailureAlert(db, failedNow, deps);
      await recordSummary(db, summary);
      return summary;
    }
  }

  const write =
    deps.cafeWrite ??
    ((post: ScheduledPost, ctx: { accessToken: string; dryRun: boolean }) =>
      postArticle(
        { accessToken: ctx.accessToken, clubId, menuId: post.boardMenuid, subject: post.title, content: post.contentMd },
        { dryRun: ctx.dryRun }
      ));

  let lastApiCallEnd = 0; // 직전 API 호출 완료 시각(ms) - 30초 이내 직전 발행이 있었을 때만 잔여 대기
  for (let i = 0; i < due.length; i++) {
    const post = due[i]!;

    // 게시판 게이트(마지막 방어선). 예약 생성 때도 확인하지만, 그 뒤에 게시판이 비활성화되거나
    // 봇 쓰기 권한이 회수됐을 수 있다. 카페는 삭제 API 가 없어 한번 나가면 되돌릴 수 없으므로
    // 실제로 쓰기 직전에 다시 확인하고, 아니면 게시하지 않고 failed 로 확정한다.
    if (!(await getWritableBoard(db, post.boardMenuid))) {
      const reason = `봇이 쓸 수 없는 게시판(menuid=${post.boardMenuid}) — 게시판 설정을 확인하세요.`;
      if (!(await markUnpublishable(db, post, reason))) continue; // 사이클 도중 취소됨
      summary.processed += 1;
      summary.blocked += 1;
      summary.failed += 1;
      failedNow.push({ title: post.title, reason });
      continue;
    }

    // 봉사 회차가 취소됐으면 그 공지는 내보내지 않는다. 회차 취소(`cancelEvent`)는 예약을 남겨 두므로,
    // 발행 전에 취소한 회차의 공지가 그대로 대기열에 남아 있을 수 있다.
    if (post.eventId) {
      const [ev] = await db.select({ status: events.status }).from(events).where(eq(events.id, post.eventId)).limit(1);
      if (ev?.status === 'canceled') {
        const reason = '봉사 회차가 취소되어 공지를 내보내지 않았습니다.';
        if (!(await markUnpublishable(db, post, reason))) continue; // 사이클 도중 취소됨
        summary.processed += 1;
        summary.blocked += 1;
        summary.failed += 1;
        failedNow.push({ title: post.title, reason });
        continue;
      }
    }

    // 발행 직전 최종 치환({{장소}}{{정원}} 등). events 가 값의 원천이므로 회차별 수정이 그대로 반영된다.
    const rendered = await renderForPublish(db, post);
    if (rendered.unresolved.length > 0) {
      // 재시도해도 저절로 풀리지 않는다 — 게시하지 않고 즉시 failed 로 확정 + 운영진 알림.
      const reason = `미치환 플레이스홀더: ${rendered.unresolved.map((k) => `{{${k}}}`).join(', ')}`;
      if (!(await markUnpublishable(db, post, reason))) continue; // 사이클 도중 취소됨
      summary.processed += 1;
      summary.blocked += 1;
      summary.failed += 1;
      failedNow.push({ title: post.title, reason });
      continue;
    }

    // 직전 발행이 30초 이내였을 때만 부족한 잔여 시간만큼 대기 (단건 발행 또는 30초 경과 건은 대기 없음)
    if (!dryRun && lastApiCallEnd > 0) {
      const elapsed = Date.now() - lastApiCallEnd;
      if (elapsed < delayMs) {
        await sleep(delayMs - elapsed);
      }
    }

    const apiStartMs = Date.now();
    const apiStart = new Date(apiStartMs).toISOString();

    let result: PublishResult;
    try {
      const res = await write({ ...post, title: rendered.title, contentMd: rendered.contentMd }, { accessToken, dryRun });
      const apiEndMs = Date.now();
      lastApiCallEnd = apiEndMs;
      summary.timings.posts.push({
        postId: post.id,
        apiStart,
        apiEnd: new Date(apiEndMs).toISOString(),
        durationMs: apiEndMs - apiStartMs,
      });
      result = classifyPublishResponse(res);
    } catch (e) {
      // 네트워크 타임아웃 등 예외가 한 건에서 나도 점유를 해제하고 나머지 대기 건 처리를 이어간다.
      const apiEndMs = Date.now();
      lastApiCallEnd = apiEndMs;
      summary.timings.posts.push({
        postId: post.id,
        apiStart,
        apiEnd: new Date(apiEndMs).toISOString(),
        durationMs: apiEndMs - apiStartMs,
      });
      result = { kind: 'error', reason: describeError(e) };
    }

    const updated = await applyPublishResult(db, post, result, rendered);
    if (!updated) continue; // 사이클 도중 취소(삭제)된 예약 — 집계·알림 대상 아님.

    summary.processed += 1;
    if (result.kind === 'success') {
      summary.published += 1;
      summary.articleUrls.push(result.articleUrl);
    } else if (result.kind === 'rate_limited') {
      summary.waited += 1;
    } else {
      summary.failed += 1;
      // status 가 실제로 failed 로 전이됐을 때만 알림(재시도 소진). 재시도 여지가 남으면 조용히 다음 사이클.
      if (updated.status === 'failed') {
        failedNow.push({ title: post.title, reason: updated.failReason ?? result.reason });
      }
    }
  }

  summary.finishedAt = new Date().toISOString();

  if (failedNow.length > 0) await sendFailureAlert(db, failedNow, deps);

  await recordSummary(db, summary);
  return summary;
}

// 발행 최종 실패 알림 — 운영진에게 1건으로 묶어 발송(규칙 #5: 실패를 조용히 삼키지 않는다).
async function sendFailureAlert(db: DB, failed: { title: string; reason: string }[], deps: WorkerDeps): Promise<void> {
  try {
    const to = deps.alertEmails ? await deps.alertEmails() : await boardEmails(db);
    if (to.length === 0) return;
    const mailer = deps.mailer ?? defaultMailer();
    const lines = failed.map((f) => `• "${f.title}" — ${f.reason}`).join('\n');
    await mailer.send({
      to,
      subject: `[애니멀메이트] ⚠️ 공지 발행 실패 ${failed.length}건`,
      text:
        `아래 예약 공지가 재시도 후에도 발행에 실패했습니다. 예약 큐에서 확인해 주세요.\n\n${lines}\n\n` +
        `※ 발행된 글은 카페에서 수정할 수 없으니, 실패 건은 원인 확인 후 예약 큐에서 재시도(발행 대기)하세요.\n` +
        // 카톡 예약 메시지는 시스템 밖에 있다 — 글이 안 나갔는데 "업로드 되었습니다" 만 단톡방에 뜬다.
        `※ 단톡 예약 메시지를 걸어뒀다면 취소하거나 시각을 수정하세요.`,
    });
  } catch (e) {
    // 알림 실패가 워커 전체를 막지 않도록: audit 에만 남긴다.
    await recordAudit(
      db,
      buildAuditEntry({
        actorUserId: null,
        action: 'cron.publish.alert_failed',
        targetTable: 'scheduled_posts',
        targetId: null,
        after: { error: describeError(e), failedCount: failed.length },
      })
    );
  }
}

// 요약을 audit_logs 에 기록(크론 관제). 시스템 행위이므로 actor 는 null.
async function recordSummary(db: DB, summary: PublishSummary): Promise<void> {
  await recordAudit(
    db,
    buildAuditEntry({
      actorUserId: null,
      action: 'cron.publish',
      targetTable: 'scheduled_posts',
      targetId: null,
      after: summary,
    })
  );
}

async function defaultAccessToken(db: DB): Promise<string> {
  const { refreshAndStore } = await import('@/naver/token-service');
  const { loadKeyFromEnv } = await import('@/crypto/token-cipher');
  const clientId = process.env.NAVER_CLIENT_ID;
  const clientSecret = process.env.NAVER_CLIENT_SECRET;
  if (!clientId || !clientSecret) throw new Error('NAVER_CLIENT_ID/SECRET 가 필요합니다(실게시).');
  const tok = await refreshAndStore(db, { key: loadKeyFromEnv(), clientId, clientSecret });
  return tok.accessToken;
}
