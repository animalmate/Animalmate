import { NextResponse } from 'next/server';
import { db } from '@/db/client';
import { getCurrentActor } from '@/auth/current-user';
import { isPrivileged } from '@/auth/permissions';
import { issueJoinCode, getActiveJoinCode, InvalidJoinCodeError, DuplicateJoinCodeError } from '@/auth/join-codes';
import { PermissionError } from '@/auth/guard';
import { internalError } from '@/http/errors';
import { LIMITS, InputTooLongError, checkLength } from '@/http/input';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// 현재 활성 가입코드 조회(회장단).
export async function GET(): Promise<Response> {
  const actor = await getCurrentActor();
  if (!actor) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  if (!isPrivileged(actor.role)) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  const active = await getActiveJoinCode(db);
  return NextResponse.json({ active: active ? { code: active.code, semesterLabel: active.semesterLabel } : null });
}

// 가입코드 발급/재발급(회장단). 기존 활성 코드는 비활성화.
export async function POST(req: Request): Promise<Response> {
  const actor = await getCurrentActor();
  if (!actor) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  if (!isPrivileged(actor.role)) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  try {
    const body = await req.json();
    const semesterLabel = typeof body?.semesterLabel === 'string' ? body.semesterLabel.trim() : '';
    const code = typeof body?.code === 'string' ? body.code.trim() : '';
    if (!semesterLabel) return NextResponse.json({ error: 'semester_label_required' }, { status: 400 });
    checkLength('학기 이름', semesterLabel, LIMITS.semesterLabel);
    const jc = await issueJoinCode(db, actor, { semesterLabel, code: code || undefined });
    return NextResponse.json({ ok: true, code: jc.code, semesterLabel: jc.semesterLabel });
  } catch (e) {
    if (e instanceof PermissionError) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
    if (e instanceof InvalidJoinCodeError) return NextResponse.json({ error: 'invalid_join_code_format', message: e.message }, { status: 400 });
    if (e instanceof DuplicateJoinCodeError) return NextResponse.json({ error: 'duplicate_join_code', message: e.message }, { status: 409 });
    if (e instanceof InputTooLongError) return NextResponse.json({ error: 'too_long', field: e.field, max: e.max }, { status: 400 });
    return internalError('POST /api/admin/join-codes', e);
  }
}
