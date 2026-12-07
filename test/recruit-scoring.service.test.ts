import 'dotenv/config';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { eq, inArray, like } from 'drizzle-orm';
import * as schema from '@/db/schema';
import { users, recruitCohorts, recruitApplicants, recruitScores, screenNotes, auditLogs } from '@/db/schema';
import { recordScore, deleteScore, getScoresForCohort, ScoresLockedError } from '@/recruit/scores';
import { aggregateScoresByApplicant } from '@/recruit/aggregate';
import { purgeCohortApplicants, PurgeNotAllowedError } from '@/recruit/purge';
import { listApplicantsByIds, listApplicantIdsByCohort, setAttendance, AttendanceConflictError } from '@/recruit/applicants';
import { saveScreenNote, NoteConflictError } from '@/recruit/notes';
import { buildNoteKey } from '@/recruit/note-keys';
import { TEST_DATABASE_URL } from './db-url';

const suite = describe;

const COHORT_LABEL = 'QA-SCORING-TEST기수';
const OTHER_COHORT_LABEL = 'QA-SCORING-다른기수';
const EMAILS = ['qa-scorer-1@example.invalid', 'qa-scorer-2@example.invalid', 'qa-scorer-3@example.invalid'];

// 단위 테스트는 규칙을 베껴 쓰기 쉽다. 여기서는 실제 서비스 함수를 실 DB 에 대고 돌려
// "면접 점수를 넣으면 상태가 바뀐다"가 진짜로 일어나는지 확인한다.
suite('모집 채점 — 자동 상태 전이·집계·폐기 (실 DB)', () => {
  let sql: ReturnType<typeof postgres>;
  let db: ReturnType<typeof drizzle<typeof schema>>;
  let cohortId: string;
  let otherCohortId: string;
  let scorers: string[] = [];

  async function cleanup() {
    const olds = await db
      .select({ id: recruitCohorts.id })
      .from(recruitCohorts)
      .where(inArray(recruitCohorts.label, [COHORT_LABEL, OTHER_COHORT_LABEL]));
    for (const c of olds) {
      await db.delete(screenNotes).where(like(screenNotes.contextKey, `recruit:${c.id}:%`));
      await db.delete(auditLogs).where(eq(auditLogs.targetId, c.id));
      await db.delete(recruitCohorts).where(eq(recruitCohorts.id, c.id)); // applicants/scores 는 cascade
    }
    await db.delete(users).where(inArray(users.email, EMAILS));
  }

  /** 상태를 지정해 지원자 한 명을 만든다. 기수를 주지 않으면 기본 기수에 넣는다. */
  async function makeApplicant(
    name: string,
    status: 'received' | 'doc_pass' | 'final_pass',
    inCohortId?: string
  ) {
    const [a] = await db
      .insert(recruitApplicants)
      .values({
        cohortId: inCohortId ?? cohortId,
        name,
        phone: `0100000${Math.floor(Math.random() * 9000 + 1000)}`,
        status,
      })
      .returning();
    return a!.id;
  }

  const statusOf = async (id: string) => {
    const [a] = await db.select({ status: recruitApplicants.status }).from(recruitApplicants).where(eq(recruitApplicants.id, id));
    return a?.status;
  };

  beforeAll(async () => {
    sql = postgres(TEST_DATABASE_URL, { prepare: false, max: 1 });
    db = drizzle(sql, { schema, casing: 'snake_case' });
    await cleanup(); // 이전 크래시 잔여 데이터 방지(멱등)

    const created = await db.insert(users).values(EMAILS.map((email, i) => ({ email, name: `QA채점자${i + 1}` }))).returning();
    scorers = created.map((u) => u.id);
    const [c] = await db.insert(recruitCohorts).values({ label: COHORT_LABEL, createdBy: scorers[0]! }).returning();
    cohortId = c!.id;
    // 기수 범위 검증용 — 일괄 확정이 다른 기수로 새는지 보려면 기수가 둘 있어야 한다.
    const [other] = await db
      .insert(recruitCohorts)
      .values({ label: OTHER_COHORT_LABEL, createdBy: scorers[0]! })
      .returning();
    otherCohortId = other!.id;
  });

  afterAll(async () => {
    await cleanup();
    await sql.end({ timeout: 5 });
  });

  // 일괄 확정(bulk_status)은 지원자 id 목록만 받는다. 기수로 좁히지 않으면 조작된 요청이
  // 화면에서 고른 기수 밖의 사람까지 최종 합격으로 바꿀 수 있다(규칙 #6).
  it('기수를 지정하면 다른 기수 지원자는 조회에서 빠진다', async () => {
    const mine = await makeApplicant('우리기수사람', 'doc_pass');
    const theirs = await makeApplicant('다른기수사람', 'doc_pass', otherCohortId);

    const scoped = await listApplicantsByIds([mine, theirs], cohortId);
    expect(scoped.map((a) => a.id)).toEqual([mine]);

    // 범위를 주지 않으면 둘 다 나온다 — 그래서 라우트가 cohortId 를 반드시 넘긴다.
    const unscoped = await listApplicantsByIds([mine, theirs]);
    expect(unscoped.map((a) => a.id).sort()).toEqual([mine, theirs].sort());
  });

  it('서류 합격자에게 면접 점수를 매기면 면접 완료로 자동 전환된다', async () => {
    const id = await makeApplicant('전환테스트', 'doc_pass');
    await recordScore(id, scorers[0]!, 'interview', 8.5, '침착함');
    expect(await statusOf(id)).toBe('interview_done');
  });

  it('면접관이 여럿일 때 한 명만 점수를 지워도 면접 완료가 유지된다', async () => {
    const id = await makeApplicant('부분삭제', 'doc_pass');
    await recordScore(id, scorers[0]!, 'interview', 7.0);
    await recordScore(id, scorers[1]!, 'interview', 8.0);
    expect(await statusOf(id)).toBe('interview_done');

    await deleteScore(id, scorers[0]!, 'interview');
    // 아직 한 명의 점수가 남아 있다 — 면접을 봤다는 사실은 그대로다.
    expect(await statusOf(id)).toBe('interview_done');
  });

  it('면접 점수가 0개가 되면 서류 합격 상태로 되돌아간다', async () => {
    const id = await makeApplicant('전량삭제', 'doc_pass');
    await recordScore(id, scorers[0]!, 'interview', 7.0);
    expect(await statusOf(id)).toBe('interview_done');

    await deleteScore(id, scorers[0]!, 'interview');
    expect(await statusOf(id)).toBe('doc_pass');
  });

  it('최종 결정된 지원자는 점수를 추가·수정·삭제할 수 없고 상태와 기존 점수가 유지된다', async () => {
    // 결정을 뒤집거나 근거 점수를 사후에 고치는 일은 서비스 트랜잭션에서도 막는다(TOCTOU 방지).
    const id = await makeApplicant('최종합격자', 'doc_pass');
    await recordScore(id, scorers[0]!, 'interview', 9.0);
    expect(await statusOf(id)).toBe('interview_done');

    await db.update(recruitApplicants).set({ status: 'final_pass' }).where(eq(recruitApplicants.id, id));

    await expect(recordScore(id, scorers[0]!, 'interview', 5.0)).rejects.toBeInstanceOf(ScoresLockedError);
    await expect(recordScore(id, scorers[1]!, 'document', 6.0)).rejects.toBeInstanceOf(ScoresLockedError);
    await expect(deleteScore(id, scorers[0]!, 'interview')).rejects.toBeInstanceOf(ScoresLockedError);

    expect(await statusOf(id)).toBe('final_pass');
    const saved = await db.select().from(recruitScores).where(eq(recruitScores.applicantId, id));
    expect(saved).toHaveLength(1);
    expect(parseFloat(saved[0]!.score)).toBe(9.0);
  });

  it('서류 점수는 상태를 건드리지 않는다', async () => {
    const id = await makeApplicant('서류점수', 'received');
    await recordScore(id, scorers[0]!, 'document', 6.5);
    expect(await statusOf(id)).toBe('received');
  });

  // 저장 응답이 바뀐 상태를 함께 준다 — 화면이 이 값으로 딱지만 고치고 명단 전체(자기소개서 전문
  // 포함, 203명이면 수백 KB)를 다시 받지 않는다. 값이 틀리면 화면이 조용히 어긋나므로 실 DB 로 고정한다.
  it('점수를 저장하면 바뀐 상태를 함께 돌려준다', async () => {
    const doc = await makeApplicant('응답상태-서류', 'received');
    // 서류 채점은 상태를 바꾸지 않으므로 돌려줄 것이 없다(화면도 딱지를 건드리지 않는다).
    expect(await recordScore(doc, scorers[0]!, 'document', 7.0)).toEqual({ applicantStatus: null });

    const iv = await makeApplicant('응답상태-면접', 'doc_pass');
    expect(await recordScore(iv, scorers[0]!, 'interview', 8.0)).toEqual({
      applicantStatus: 'interview_done',
    });
    expect(await statusOf(iv)).toBe('interview_done');

    // 이미 면접 완료인 사람을 다시 채점해도 지금 상태를 그대로 돌려준다(화면이 딱지를 지우지 않게).
    expect(await recordScore(iv, scorers[1]!, 'interview', 9.0)).toEqual({
      applicantStatus: 'interview_done',
    });

    // 최종 결정된 사람은 서비스 계층에서도 채점이 잠긴다.
    const done = await makeApplicant('응답상태-최종', 'final_pass');
    await expect(recordScore(done, scorers[0]!, 'interview', 9.5)).rejects.toBeInstanceOf(ScoresLockedError);
  });

  it('집계용 id 조회가 그 기수만, 전부 준다', async () => {
    // 점수 API 는 예전에 지원자 전문을 읽어 id 만 뽑아 버렸다. 그 조회를 id 전용으로 바꿨으므로
    // "범위가 그대로인지"를 실 DB 로 확인한다 — 기수가 새면 다른 기수 점수까지 집계에 섞인다.
    const mine = await db
      .select({ id: recruitApplicants.id })
      .from(recruitApplicants)
      .where(eq(recruitApplicants.cohortId, cohortId));
    const ids = await listApplicantIdsByCohort(cohortId);
    expect([...ids].sort()).toEqual(mine.map((r) => r.id).sort());

    const otherId = await makeApplicant('다른기수사람', 'received', otherCohortId);
    expect(await listApplicantIdsByCohort(cohortId)).not.toContain(otherId);
    expect(await listApplicantIdsByCohort(otherCohortId)).toContain(otherId);
  });

  it('집계가 평균·최고·최저·표본 부족을 실제 저장값대로 낸다', async () => {
    const three = await makeApplicant('삼인채점', 'received');
    const one = await makeApplicant('일인채점', 'received');

    await recordScore(three, scorers[0]!, 'document', 8.0);
    await recordScore(three, scorers[1]!, 'document', 9.0);
    await recordScore(three, scorers[2]!, 'document', 7.0);
    await recordScore(one, scorers[0]!, 'document', 6.0);

    const scores = await getScoresForCohort(cohortId);
    const agg = aggregateScoresByApplicant([three, one], scores);

    expect(agg[three]!.docScoreAvg).toBe(8.0);
    expect(agg[three]!.docScoreMin).toBe(7.0);
    expect(agg[three]!.docScoreMax).toBe(9.0);
    expect(agg[three]!.docScorerCount).toBe(3);
    expect(agg[three]!.isDocSampleDeficient).toBe(false);

    // 3명 미만이면 평균을 믿을 수 없다고 표시해야 한다.
    expect(agg[one]!.docScorerCount).toBe(1);
    expect(agg[one]!.isDocSampleDeficient).toBe(true);
  });

  it('같은 사람이 다시 채점하면 점수가 쌓이지 않고 덮어써진다', async () => {
    const id = await makeApplicant('재채점', 'received');
    await recordScore(id, scorers[0]!, 'document', 5.0);
    await recordScore(id, scorers[0]!, 'document', 9.5);

    const rows = await db.select().from(recruitScores).where(eq(recruitScores.applicantId, id));
    expect(rows).toHaveLength(1);
    expect(parseFloat(rows[0]!.score)).toBe(9.5);
  });

  it('0.5 단위가 아닌 점수는 저장되지 않는다', async () => {
    const id = await makeApplicant('잘못된점수', 'received');
    await expect(recordScore(id, scorers[0]!, 'document', 7.3)).rejects.toThrow();
    const rows = await db.select().from(recruitScores).where(eq(recruitScores.applicantId, id));
    expect(rows).toHaveLength(0);
  });

  // 면접 출결 — 되돌리기의 도착지가 사실(점수)에서 계산되는지. 2026-08-23 실제 사고 재현.
  it('불참을 되돌리면 점수가 남은 사람은 면접 완료로 돌아온다 — 서류 합격으로 떨어지지 않는다', async () => {
    const id = await makeApplicant('QA출결되돌리기', 'doc_pass');
    await recordScore(id, scorers[0]!, 'interview', 8, null);
    await recordScore(id, scorers[1]!, 'interview', 9, null);
    expect(await statusOf(id)).toBe('interview_done');

    // 면접관이 실수로 '면접에 안 왔어요'를 눌렀다(점수가 있어도 눌린다 — 사실 기록이라 막지 않는다).
    await setAttendance(id, true);
    expect(await statusOf(id)).toBe('interview_noshow');

    // 되돌리면 점수 2건이 그대로 있으므로 면접 완료다. 예전에는 여기서 doc_pass 로 떨어졌고,
    // 그 상태로는 canConfirmFinal 이 거부해 최종 확정에서 조용히 빠졌다.
    await setAttendance(id, false);
    expect(await statusOf(id)).toBe('interview_done');
  });

  it('점수가 없는 사람을 되돌리면 면접 전(서류 합격)으로 간다', async () => {
    const id = await makeApplicant('QA출결점수없음', 'doc_pass');
    await setAttendance(id, true);
    expect(await statusOf(id)).toBe('interview_noshow');
    await setAttendance(id, false);
    expect(await statusOf(id)).toBe('doc_pass');
  });

  // 동시성 — 면접 당일에는 여러 면접관이 같은 지원자를 동시에 누른다. 출결과 채점이 같은 행 잠금으로
  // 줄을 서지 않으면, 되돌리기가 "점수 0건"을 본 뒤 채점이 끝나고 그 위에 서류 합격을 덮어쓴다.
  // 반복 횟수와 제한 시간: 한 바퀴가 DB 왕복 20번쯤이다. CI 는 미국에서 서울 DB 로 붙어 한 바퀴에 3~4초가 걸리고,
  // 8바퀴는 30초 기본 제한에 걸렸다(코드가 멈춘 것이 아니라 왕복이 느렸다). 4바퀴 + 90초로 둔다.
  it('불참 되돌리기와 점수 저장이 엇갈려도 점수가 있으면 면접 완료로 끝난다', async () => {
    for (let i = 0; i < 4; i++) {
      const id = await makeApplicant(`QA출결경합${i}`, 'doc_pass');
      await setAttendance(id, true);
      // 어느 쪽이 먼저 잠그든 결과는 같아야 한다. 늦게 잠근 되돌리기는 "이미 바뀌었다"로 거절될 수 있다.
      await Promise.allSettled([setAttendance(id, false), recordScore(id, scorers[0]!, 'interview', 8, null)]);
      expect(await statusOf(id)).toBe('interview_done');
    }
  }, 90_000);

  it('두 면접관이 동시에 불참을 눌러도 둘 다 성공으로 끝난다 — 뒤엣사람에게 오류를 띄우지 않는다', async () => {
    const id = await makeApplicant('QA출결동시불참', 'doc_pass');
    const results = await Promise.allSettled([setAttendance(id, true), setAttendance(id, true)]);
    expect(results.every((r) => r.status === 'fulfilled')).toBe(true);
    expect(await statusOf(id)).toBe('interview_noshow');
  });

  it('최종 확정된 사람은 출결로 덮어쓰지 못한다 — 행을 잠근 뒤 다시 판정한다', async () => {
    // 라우트의 사전 판정을 건너뛴 경우(= 판정과 확정이 엇갈린 경우)를 서비스 단독으로 재현한다.
    const id = await makeApplicant('QA출결확정후', 'final_pass');
    await expect(setAttendance(id, true)).rejects.toBeInstanceOf(AttendanceConflictError);
    expect(await statusOf(id)).toBe('final_pass');
  });

  // 공용 메모지 — 여러 운영진이 같은 글을 고친다. 판(updatedAt)이 실제 DB 에서 밀리초로 맞대어지는지까지 본다.
  it('공용 메모지는 내가 불러온 뒤 남이 저장했으면 덮어쓰지 않고 지금 글을 돌려준다', async () => {
    const key = buildNoteKey(cohortId, 'interview-console');
    const first = await saveScreenNote(key, '가', scorers[0]!, null);
    const second = await saveScreenNote(key, '가\n나', scorers[1]!, first.updatedAt);
    expect(second.content).toBe('가\n나');

    // scorers[0] 는 아직 첫 판을 들고 있다 → 거절되고, 지금 글을 돌려받는다.
    const err = await saveScreenNote(key, '가\n다', scorers[0]!, first.updatedAt).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(NoteConflictError);
    expect((err as NoteConflictError).current?.content).toBe('가\n나');

    // 돌려받은 새 판으로 다시 쓰면 들어간다.
    const third = await saveScreenNote(key, '가\n나\n다', scorers[0]!, (err as NoteConflictError).current!.updatedAt);
    expect(third.content).toBe('가\n나\n다');

    // 메모지가 없던 상태에서 둘이 처음 쓰기를 겹친 경우도 뒤엣것은 거절된다.
    await expect(saveScreenNote(key, 'x', scorers[1]!, null)).rejects.toBeInstanceOf(NoteConflictError);
  });

  // 폐기는 지원자를 전부 지우므로 반드시 마지막에 돈다.
  it('폐기하면 지원자·점수·공용 메모지가 사라지고 익명 집계만 남는다', async () => {
    const noteKey = buildNoteKey(cohortId, 'doc', '1팀');
    await db.insert(screenNotes).values({ contextKey: noteKey, content: '홍길동 지각함', updatedBy: scorers[0]! });

    const before = await db.select({ id: recruitApplicants.id }).from(recruitApplicants).where(eq(recruitApplicants.cohortId, cohortId));
    expect(before.length).toBeGreaterThan(0);

    const stats = await purgeCohortApplicants(cohortId, scorers[0]!);
    expect(stats.totalApplicants).toBe(before.length);

    const after = await db.select({ id: recruitApplicants.id }).from(recruitApplicants).where(eq(recruitApplicants.cohortId, cohortId));
    expect(after).toHaveLength(0);

    // 메모지에는 지원자 실명이 적힌다 — 지원서만 지우고 남기면 "모두 폐기" 고지를 어긴다.
    const notes = await db.select().from(screenNotes).where(eq(screenNotes.contextKey, noteKey));
    expect(notes).toHaveLength(0);

    const [cohort] = await db.select().from(recruitCohorts).where(eq(recruitCohorts.id, cohortId));
    expect(cohort!.archivedStats).toBeTruthy();
    expect(cohort!.closedAt).toBeTruthy();
  });

  it('이미 폐기한 기수를 다시 폐기하면 막는다 — 남은 집계가 지워지지 않게', async () => {
    const [before] = await db.select({ stats: recruitCohorts.archivedStats }).from(recruitCohorts).where(eq(recruitCohorts.id, cohortId));

    await expect(purgeCohortApplicants(cohortId, scorers[0]!)).rejects.toBeInstanceOf(PurgeNotAllowedError);

    const [after] = await db.select({ stats: recruitCohorts.archivedStats }).from(recruitCohorts).where(eq(recruitCohorts.id, cohortId));
    expect(after!.stats).toEqual(before!.stats);
  });
});
