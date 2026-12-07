// F9 화면별 공용 메모지 서비스 (운영진 공유)
import { db } from '../db/client';
import { screenNotes } from '../db/schema';
import { and, eq, sql } from 'drizzle-orm';

type ScreenNote = typeof screenNotes.$inferSelect;

/** 내가 불러온 뒤 다른 사람이 먼저 저장했다. current = 지금 저장돼 있는 메모지(없으면 null). */
export class NoteConflictError extends Error {
  readonly status = 409;
  constructor(readonly current: ScreenNote | null) {
    super('다른 운영진이 먼저 메모지를 저장했습니다.');
    this.name = 'NoteConflictError';
  }
}

/**
 * 공용 메모지를 저장한다 — **내가 불러온 판이 아직 최신일 때만.**
 *
 * 공용 메모지는 운영진 여럿이 같은 글을 고친다. 그냥 덮어쓰면, 내가 불러온 뒤 다른 사람이 저장한 글이
 * 내 저장에 소리 없이 지워진다(둘 다 "저장됨"을 본다). 그래서 불러올 때의 `updatedAt` 을 함께 받아,
 * 그 뒤로 바뀌었으면 쓰지 않고 지금 글을 돌려준다(NoteConflictError). 합치는 일은 화면이 한다(note-merge).
 *
 * baseUpdatedAt: 불러온 메모지의 updatedAt. 메모지가 없던 상태에서 썼으면 null.
 * 비교는 밀리초로 자른다 — 화면에 오가는 시각(JS Date)은 밀리초까지라, DB 의 마이크로초와 그대로 맞대면 늘 다르다.
 */
export async function saveScreenNote(
  contextKey: string,
  content: string,
  updatedBy: string,
  baseUpdatedAt: Date | null
): Promise<ScreenNote> {
  const now = new Date();
  if (baseUpdatedAt === null) {
    const [created] = await db
      .insert(screenNotes)
      .values({ contextKey, content, updatedBy, updatedAt: now })
      .onConflictDoNothing()
      .returning();
    if (created) return created;
  } else {
    const [updated] = await db
      .update(screenNotes)
      .set({ content, updatedBy, updatedAt: now })
      .where(
        and(
          eq(screenNotes.contextKey, contextKey),
          sql`date_trunc('milliseconds', ${screenNotes.updatedAt}) = ${baseUpdatedAt.toISOString()}::timestamptz`
        )
      )
      .returning();
    if (updated) return updated;
  }
  throw new NoteConflictError(await getScreenNote(contextKey));
}

/**
 * 판을 확인하지 않고 덮어쓴다. 이 배포 전에 열어 둔 화면(판을 보내지 않는 옛 화면)이 저장할 때만 쓴다.
 * 새 코드에서 부르지 말 것 — 위 saveScreenNote 를 쓴다.
 */
export async function upsertScreenNote(
  contextKey: string,
  content: string,
  updatedBy: string
) {
  const [updated] = await db
    .insert(screenNotes)
    .values({
      contextKey,
      content,
      updatedBy,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: [screenNotes.contextKey],
      set: {
        content,
        updatedBy,
        updatedAt: new Date(),
      },
    })
    .returning();
  return updated;
}

export async function getScreenNote(contextKey: string) {
  const [found] = await db
    .select()
    .from(screenNotes)
    .where(eq(screenNotes.contextKey, contextKey));
  return found ?? null;
}
