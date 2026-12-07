// 네이버 토큰 **사전 점검** — 매일 한 번 실제로 갱신해 보고, 죽어 있으면 회장단에게 알린다.
//
// 왜 필요한가(2026-12-01, 07-DECISIONS 184): 토큰은 **공지를 발행하는 순간에만** 갱신됐다. 그래서 방학처럼
// 발행이 없는 동안 토큰이 죽어도(봇 계정 비밀번호 변경·연동 해제·앱 설정 변경) 아무도 모르고, 개학 뒤
// **첫 예약 공지가 실패하는 순간**에야 드러난다 — 그때는 공지가 이미 늦었다.
// `02-TECH-STACK` 은 처음부터 "매일: 네이버 refresh token 선제 갱신"이라고 적고 있었는데 구현된 적이 없었다.
//
// 하는 일은 발행 워커가 매번 하는 것과 같다(`refreshAndStore`). 카페에는 아무것도 쓰지 않는다.
// 실게시가 꺼진 환경(로컬·CI — `NAVER_PUBLISH_DRY_RUN` 이 'false' 가 아님)에서는 건너뛴다.

import type { Db } from '@/db/types';
import { boardEmails } from '@/auth/operators';
import { buildAuditEntry, recordAudit } from '@/auth/audit';
import { defaultMailer, type Mailer } from '@/auth/mailer';
import { describeError } from '@/http/error-text';

export interface TokenHealth {
  /** 점검을 실제로 했는가(실게시가 꺼져 있거나 토큰이 아예 없으면 false). */
  checked: boolean;
  ok?: boolean;
  /** 실패했거나 건너뛴 이유. */
  reason?: string;
  /** 이번에 회장단에게 알렸는가. */
  alerted?: boolean;
}

export interface TokenHealthDeps {
  /** 점검할 환경인가. 기본: 실게시(`NAVER_PUBLISH_DRY_RUN=false`)이고 앱 키가 있을 때. */
  enabled?: boolean;
  /** 점검 직전의 상태('ok'|'error'), 토큰 행이 없으면 null. */
  previousStatus?: () => Promise<string | null>;
  /** 실제 갱신. 실패하면 던진다. */
  refresh?: () => Promise<unknown>;
  /** 알림 보내기. 기본은 활성 회장단에게 메일. */
  alert?: (reason: string) => Promise<void>;
  mailer?: Mailer;
  now?: Date;
  /** 두 번째 시도 전 대기(테스트용). */
  sleep?: (ms: number) => Promise<void>;
}

const RETRY_WAIT_MS = 3000;
const realSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** KST 로 월요일인가 — 죽은 채로 방치될 때 주 1회만 다시 알리기 위한 기준. */
export function isKstMonday(now: Date): boolean {
  return new Date(now.getTime() + 9 * 3600 * 1000).getUTCDay() === 1;
}

/**
 * 이번 실패를 알릴 것인가(순수).
 * - 방금까지 멀쩡했다면(`ok`) 바로 알린다.
 * - 이미 죽어 있던 것이 계속 죽어 있으면 **월요일에만** 다시 알린다. 매일 보내면 며칠 만에 아무도 안 읽는다.
 */
export function shouldAlert(previousStatus: string | null, now: Date): boolean {
  return previousStatus !== 'error' || isKstMonday(now);
}

export async function checkNaverToken(db: Db, deps: TokenHealthDeps = {}): Promise<TokenHealth> {
  const enabled =
    deps.enabled ??
    (process.env.NAVER_PUBLISH_DRY_RUN === 'false' && !!process.env.NAVER_CLIENT_ID && !!process.env.NAVER_CLIENT_SECRET);
  if (!enabled) return { checked: false, reason: 'dry_run' };

  const now = deps.now ?? new Date();
  const sleep = deps.sleep ?? realSleep;
  const previousStatus = deps.previousStatus ?? (async () => (await (await import('./token-service')).getTokenRow(db))?.status ?? null);
  const refresh =
    deps.refresh ??
    (async () => {
      const { refreshAndStore } = await import('./token-service');
      const { loadKeyFromEnv } = await import('@/crypto/token-cipher');
      return refreshAndStore(db, {
        key: loadKeyFromEnv(),
        clientId: process.env.NAVER_CLIENT_ID!,
        clientSecret: process.env.NAVER_CLIENT_SECRET!,
      });
    });

  const before = await previousStatus();
  if (before === null) return { checked: false, reason: 'no_token' };

  // 한 번 실패로 단정하지 않는다 — 네이버 쪽 순간 장애로 "연결이 끊겼다"는 메일이 나가면 안 된다.
  let failure: unknown = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt > 0) await sleep(RETRY_WAIT_MS);
    try {
      await refresh();
      return { checked: true, ok: true };
    } catch (e) {
      failure = e;
    }
  }

  const reason = describeError(failure);
  let alerted = false;
  if (shouldAlert(before, now)) {
    const alert = deps.alert ?? ((r: string) => sendAlert(db, r, deps.mailer));
    try {
      await alert(reason);
      alerted = true;
    } catch (e) {
      // 알림이 안 나가도 점검 결과는 남긴다(아래 audit). 조용히 삼키지 않는다(규칙 #5).
      await recordAudit(
        db,
        buildAuditEntry({
          actorUserId: null,
          action: 'cron.naver_token.alert_failed',
          targetTable: 'naver_tokens',
          targetId: null,
          after: { error: describeError(e) },
          severity: 'high',
        })
      );
    }
  }

  await recordAudit(
    db,
    buildAuditEntry({
      actorUserId: null,
      action: 'cron.naver_token.check_failed',
      targetTable: 'naver_tokens',
      targetId: null,
      after: { reason, alerted, previousStatus: before },
      severity: 'high',
    })
  );
  return { checked: true, ok: false, reason, alerted };
}

async function sendAlert(db: Db, reason: string, mailer?: Mailer): Promise<void> {
  const to = await boardEmails(db);
  if (to.length === 0) return;
  await (mailer ?? defaultMailer()).send({
    to,
    subject: '[애니멀메이트] ⚠️ 네이버 카페 연결이 끊겼습니다 — 예약 공지가 나가지 않습니다',
    text:
      `매일 하는 점검에서 네이버 카페 글쓰기 권한(토큰)을 갱신하지 못했습니다.\n` +
      `이 상태에서는 **예약해 둔 공지가 카페에 올라가지 않습니다.**\n\n` +
      `• 원인: ${reason}\n\n` +
      `흔한 이유\n` +
      `  - 봇 계정(공용 네이버)의 비밀번호를 바꿨다\n` +
      `  - 네이버에서 이 앱의 연결(연동)을 해제했다\n` +
      `  - 네이버 개발자센터에서 앱 설정이 바뀌었다\n\n` +
      `조치: 개발 담당자에게 이 메일을 전달해 주세요. 봇 계정으로 다시 동의해 토큰을 새로 발급해야 합니다\n` +
      `(리포의 scripts/naver-token.mjs → scripts/bootstrap-token.mjs).\n` +
      `그때까지 급한 공지는 카페에 직접 올려 주세요.\n\n` +
      `고쳐질 때까지 이 알림은 매주 월요일에 다시 갑니다.`,
  });
}
