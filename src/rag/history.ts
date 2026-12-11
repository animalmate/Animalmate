// 챗봇 대화 기록 — 계정별 복원 + 초기화.
//
// 왜 필요한가: 챗봇을 쓰다 나갔다 들어오면 화면이 비어 있어서, 이미 답을 받은 질문을 다시 물어야
// 했다(2026-07-29 QA). 그런데 `chat_logs` 에는 계정별 질문·답변·출처가 이미 전부 남아 있다 —
// 새로 저장할 것은 없고, 읽어서 되살리기만 하면 된다.
//
// `listChatHistory` 는 **화면 복원용**이라 모델에게 보내지 않는다(50건을 실으면 입력 토큰이 크게 는다).
// 모델에게는 `recentTurns` 가 고른 **직전 몇 개만** 보낸다 — "거기 몇 시에 모여?" 처럼 앞 질문을
// 가리키는 질문을 알아듣는 데 필요한 만큼만(chatbot.ts).

import { and, desc, eq, gt, inArray, sql } from 'drizzle-orm';
import type { Db } from '@/db/types';
import { chatLogs, users } from '@/db/schema';
import { ROLE_RANK, type Actor, type Role } from '@/auth/permissions';

/**
 * 지금 역할 이하에서 남긴 대화만 다시 보여 준다. 역할이 내려간 뒤(회장단 임기 종료 등)에는 그 위 역할일 때 상위 문서로 만든
 * 답과 출처(문서 제목)가 기록 화면에 남거나, [앞선 대화]로 모델에 다시 실려 새 답에 섞이면 안 된다.
 */
function rolesUpTo(role: Role): Role[] {
  return (Object.keys(ROLE_RANK) as Role[]).filter((r) => ROLE_RANK[r] <= ROLE_RANK[role]);
}

/** 한 번에 복원할 최대 대화 수(질문+답변 쌍). 오래된 것부터 잘라 화면·payload 를 제한한다. */
export const HISTORY_LIMIT = 50;

export interface ChatHistoryItem {
  question: string;
  answer: string;
  sources: string[];
  handedOff: boolean;
  createdAt: string;
}

/**
 * 로그인 사용자의 대화 기록(초기화 경계 이후만), 오래된 순.
 *
 * 본인 것만 읽는다 — `userId` 로만 조회하므로 다른 사람 대화가 섞일 수 없다.
 */
export async function listChatHistory(db: Db, actor: Actor, limit = HISTORY_LIMIT): Promise<ChatHistoryItem[]> {
  const [u] = await db
    .select({ clearedAt: users.chatClearedAt })
    .from(users)
    .where(eq(users.id, actor.userId))
    .limit(1);

  const mine = and(eq(chatLogs.userId, actor.userId), inArray(chatLogs.roleAtTime, rolesUpTo(actor.role)));
  const where = u?.clearedAt ? and(mine, gt(chatLogs.createdAt, u.clearedAt)) : mine;

  // 최근 것부터 limit 만큼 고른 뒤 다시 오래된 순으로 뒤집는다
  // (오래된 순으로 자르면 대화가 길어졌을 때 **최근 대화가 잘려 나간다**).
  const rows = await db
    .select({
      question: chatLogs.question,
      answer: chatLogs.answer,
      sources: chatLogs.sources,
      handedOff: chatLogs.handedOff,
      createdAt: chatLogs.createdAt,
    })
    .from(chatLogs)
    .where(where)
    .orderBy(desc(chatLogs.createdAt))
    .limit(limit);

  return rows
    .map((r) => ({
      question: r.question,
      answer: r.answer,
      // 핸드오프한 답변에는 출처를 붙이지 않는다(규칙 #7) — 저장 시점 값을 그대로 존중한다.
      sources: r.handedOff ? [] : (r.sources ?? []),
      handedOff: r.handedOff,
      createdAt: r.createdAt.toISOString(),
    }))
    .reverse();
}

/** 모델에게 보내는 앞선 대화 한 쌍. */
export interface ChatTurn {
  question: string;
  answer: string;
}

/** 이어지는 질문으로 볼 만큼 가까운 대화만 — 어제 물은 것을 오늘 질문의 앞 대화로 붙이면 엉뚱하게 잇는다. */
export const RECENT_TURN_WINDOW_MIN = 30;
/** 모델에게 보내는 앞선 대화 수. 더 늘리면 토큰만 늘고, 오래된 대화가 지금 질문의 해석을 흐린다. */
export const RECENT_TURN_LIMIT = 3;
/** 앞선 답변은 이만큼만 싣는다 — 가리키는 대상을 찾는 데는 앞부분이면 충분하다. */
const TURN_ANSWER_MAX = 400;

/**
 * 모델에게 보낼 **직전 대화**(오래된 순). 초기화 경계 이후, 최근 30분 안의 것 중 최대 3개.
 * 서버가 chat_logs 에서 읽는다 — 화면이 보낸 대화를 믿지 않는다(남의 답을 지어 넣어 모델을 흔들 수 있다).
 */
export async function recentTurns(
  db: Db,
  actor: Actor,
  opts: { limit?: number; withinMinutes?: number } = {}
): Promise<ChatTurn[]> {
  const limit = opts.limit ?? RECENT_TURN_LIMIT;
  const minutes = opts.withinMinutes ?? RECENT_TURN_WINDOW_MIN;
  const [u] = await db
    .select({ clearedAt: users.chatClearedAt })
    .from(users)
    .where(eq(users.id, actor.userId))
    .limit(1);

  // 창(30분)도 DB 시계로 잰다 — chat_logs.created_at 이 DB 의 now() 다(clearChatHistory 주석과 같은 이유).
  const conds = [
    eq(chatLogs.userId, actor.userId),
    inArray(chatLogs.roleAtTime, rolesUpTo(actor.role)),
    gt(chatLogs.createdAt, sql`now() - make_interval(mins => ${minutes})`),
  ];
  if (u?.clearedAt) conds.push(gt(chatLogs.createdAt, u.clearedAt));

  const rows = await db
    .select({ question: chatLogs.question, answer: chatLogs.answer })
    .from(chatLogs)
    .where(and(...conds))
    .orderBy(desc(chatLogs.createdAt))
    .limit(limit);

  return rows
    .map((r) => ({
      question: r.question,
      answer: r.answer.length > TURN_ANSWER_MAX ? `${r.answer.slice(0, TURN_ANSWER_MAX)}…` : r.answer,
    }))
    .reverse();
}

/**
 * 대화 초기화 — **경계 시각만 기록하고 chat_logs 행은 지우지 않는다.**
 *
 * 지우면 안 되는 이유: `quota.ts` 가 chat_logs 행 수로 인당 일일 사용량을 센다. 삭제식 초기화라면
 * 버튼 한 번으로 일일 상한(기본 30건)을 무한히 우회할 수 있다. 감사 기록과 챗봇 평가 데이터도
 * 함께 사라진다. 화면에서 사라지는 것으로 충분하다.
 */
export async function clearChatHistory(db: Db, actor: Actor): Promise<void> {
  // ⚠ 경계는 **DB 시계**로 찍는다. 비교 대상인 chat_logs.created_at 이 DB 의 now() 이므로,
  //    앱에서 new Date() 로 찍으면 두 시계가 어긋난 만큼 오차가 생긴다. 앱 시계가 조금이라도
  //    빠르면 **초기화 직후 보낸 메시지가 경계보다 과거로 판정되어 화면에서 사라진다**
  //    (2026-07-29 테스트로 발견 — Vercel 과 Supabase 는 서로 다른 호스트다).
  await db.update(users).set({ chatClearedAt: sql`now()` }).where(eq(users.id, actor.userId));
}
