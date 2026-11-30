import { and, eq, sql } from 'drizzle-orm';
import { cookies } from 'next/headers';
import { db } from '@/db/client';
import { users } from '@/db/schema';
import { verifySession, SESSION_COOKIE } from '@/auth/session';
import { clearedSession } from '@/auth/route-helpers';
import { loggableError } from '@/http/error-text';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// 로그아웃: 세션 쿠키 삭제 + 현재 토큰의 세대 번호(session_version)를 올려 탈취·복제된 토큰 재사용을 막는다.
export async function POST(): Promise<Response> {
  const secret = process.env.SESSION_SECRET;
  if (secret) {
    try {
      const jar = await cookies();
      const payload = verifySession(jar.get(SESSION_COOKIE)?.value, secret);
      if (payload) {
        await db
          .update(users)
          .set({ sessionVersion: sql`${users.sessionVersion} + 1` })
          .where(and(eq(users.id, payload.sub), eq(users.sessionVersion, payload.sv)));
      }
    } catch (e) {
      console.error('[api] POST /api/auth/logout revoke failed', loggableError(e));
    }
  }
  return clearedSession();
}
