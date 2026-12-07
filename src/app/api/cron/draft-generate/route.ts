// pg_cron(매일) → **일일 유지보수** 엔드포인트. 경로명 `draft-generate` 는 옛 회차 자동 생성에서
// 온 것으로 지금 하는 일과 다르다. pg_cron 잡을 다시 등록하지 않으려고 이름만 유지한다.
//
// 지금 하는 일 6가지:
//   1. 발행 D-3/D-1 미완성 점검 + 팀장단 알림
//   2. **1년 넘게 안 들어온** 계정 자동 탈퇴(개인정보 삭제 + 영구 잠금)  ← 필수원칙 #2
//   3. 챗봇이 답하지 못한 질문 주 1회 회장단 리포트(주기 판정은 sendGapReport 안에서)
//   4. 지난 레이트 리밋 카운터 정리
//   5. 만료된 지 7일 넘은 이메일 인증 코드 행 정리
//   6. 네이버 토큰 사전 점검 — 발행이 없는 동안 죽어도 다음 발행 전에 알 수 있게(실게시 환경에서만)
//
// Vercel Cron 금지(규칙 #7).

import { NextResponse } from 'next/server';
import { isAuthorizedCron } from '@/http/cron-auth';
import { runReadinessCheck } from '@/publishing/readiness-check';
import { withdrawInactiveMembers } from '@/auth/inactivity-expiry';
import { sendGapReport } from '@/rag/gaps';
import { defaultMailer } from '@/auth/mailer';
import { pruneRateLimits } from '@/http/rate-limit';
import { pruneEmailCodes } from '@/auth/otp';
import { checkNaverToken } from '@/naver/token-health';
import { db } from '@/db/client';
import { describeError, loggableError } from '@/http/error-text';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request): Promise<Response> {
  if (!isAuthorizedCron(req.headers.get('authorization'), process.env.CRON_SECRET)) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  // 유지보수 작업들은 서로 독립이므로 각각 격리해 실행한다 — 한 작업 실패가 뒤 작업을 굶기지 않게.
  const errors: Record<string, string> = {};
  const run = async <T>(name: string, fn: () => Promise<T>): Promise<T | null> => {
    try {
      return await fn();
    } catch (e) {
      const msg = describeError(e);
      errors[name] = msg;
      console.error(`[cron] ${name} failed`, loggableError(e));
      return null;
    }
  };

  const readiness = await run('readiness', () => runReadinessCheck(db, { mailer: defaultMailer() }));
  const inactivityWithdrawal = await run('inactivityWithdrawal', () => withdrawInactiveMembers(db, { mailer: defaultMailer() }));
  const chatbotGaps = await run('chatbotGaps', () => sendGapReport(db, { mailer: defaultMailer() }));
  const pruned = await run('pruneRateLimits', async () => {
    await pruneRateLimits(db);
    return true;
  });

  const prunedEmailCodes = await run('pruneEmailCodes', () => pruneEmailCodes(db));
  const naverToken = await run('naverToken', () => checkNaverToken(db, { mailer: defaultMailer() }));

  const hasError = Object.keys(errors).length > 0;
  return NextResponse.json(
    {
      readiness,
      inactivityWithdrawal,
      chatbotGaps,
      pruned: pruned ?? false,
      prunedEmailCodes,
      naverToken,
      ...(hasError ? { errors } : {}),
    },
    { status: hasError ? 500 : 200 }
  );
}
