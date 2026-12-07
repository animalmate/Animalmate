'use client';
import { useEffect, useState } from 'react';
import { apiGet, apiPost, errorMessage } from '@/lib/api';
import { Button, Card, CardSkeleton, DangerButton, EmptyState, ErrorText, Field, InfoText, Input, SecondaryButton } from '@/components/ui';
import { Toast } from '@/components/toast';

interface Board {
  menuid: number;
  name: string;
  botCanWrite: boolean;
  isActive: boolean;
}

export function BoardsPanel() {
  const [boards, setBoards] = useState<Board[]>([]);
  const [menuid, setMenuid] = useState('');
  const [name, setName] = useState('');
  const [botCanWrite, setBotCanWrite] = useState(true);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [busy, setBusy] = useState(false);
  const [rowBusy, setRowBusy] = useState<number | null>(null);

  // 불러오는 중과 "정말로 없음"을 구분한다 — 예전엔 응답 전에도 "아직 없습니다"가 떠서
  // 등록된 게시판이 있는데도 없다고 오해할 수 있었다.
  const [loading, setLoading] = useState(true);

  async function load() {
    try {
      const r = await apiGet<{ boards: Board[] }>('/api/boards');
      if (r.ok) setBoards(r.data.boards ?? []);
      else setError(errorMessage(r.data.error));
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    void load();
  }, []);

  async function create(e?: React.FormEvent) {
    e?.preventDefault();
    if (!menuid || !name.trim() || busy) return;
    setError('');
    setBusy(true);
    const r = await apiPost('/api/boards', { menuid: Number(menuid), name: name.trim(), botCanWrite });
    setBusy(false);
    if (!r.ok) return setError(errorMessage(r.data.error, r.data.message));
    setMenuid('');
    setName('');
    setToast('게시판을 추가했어요.');
    void load();
  }

  async function patch(id: number, body: Record<string, unknown>, msg: string) {
    setError('');
    setRowBusy(id);
    const res = await fetch(`/api/boards/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    setRowBusy(null);
    if (!res.ok) { const d = await res.json().catch(() => ({})); setError(errorMessage(d.error, d.message)); return; }
    setToast(msg);
    void load();
  }

  async function deactivate(b: Board) {
    if (typeof window !== 'undefined' && !window.confirm(`게시판 "${b.name}"(${b.menuid})을 비활성화할까요?`)) return;
    await patch(b.menuid, { isActive: false }, `"${b.name}" 게시판을 비활성화했어요.`);
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-[22px] font-bold text-ink-900">게시판 레지스트리</h1>
        <InfoText>공지 예약에서 글을 올릴 네이버 카페 게시판을 등록하고 관리해요.</InfoText>
      </div>
      <Card>
        <form onSubmit={(e) => void create(e)} className="space-y-3.5">
          <h2 className="text-base font-semibold text-ink-900">게시판 추가</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="menuid" required hint="카페 게시판 URL 의 menus/ 뒤 숫자">
              <Input inputMode="numeric" value={menuid} onChange={(e) => setMenuid(e.target.value.replace(/\D/g, ''))} placeholder="14" />
            </Field>
            <Field label="이름" required>
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="공지사항" />
            </Field>
          </div>
          <label className="inline-flex min-h-tap cursor-pointer items-center gap-2.5 text-sm font-medium text-ink-900">
            <input
              type="checkbox"
              checked={botCanWrite}
              onChange={(e) => setBotCanWrite(e.target.checked)}
              className="h-5 w-5 rounded border-ink-300 text-blue-600 focus:ring-blue-500"
            />
            봇 글쓰기 가능
          </label>
          <ErrorText>{error}</ErrorText>
          <div>
            <Button type="submit" disabled={busy || !menuid || !name.trim()}>
              {busy ? '추가 중…' : '추가'}
            </Button>
          </div>
        </form>
      </Card>

      <Card>
        <h2 className="mb-3 text-base font-semibold text-ink-900">등록된 게시판</h2>
        {loading ? (
          <CardSkeleton rows={2} label="게시판 목록 불러오는 중" />
        ) : boards.length === 0 ? (
          <EmptyState plain icon="board" title="아직 등록된 게시판이 없어요." description="위에서 카페 게시판 번호와 이름을 입력해 추가해 보세요." />
        ) : (
          <ul className="divide-y divide-ink-100 text-sm">
            {boards.map((b) => (
              <li
                key={b.menuid}
                className="-mx-2 flex flex-wrap items-center justify-between gap-2.5 rounded-xl px-2 py-2.5 transition-colors hover:bg-cream-25"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-lg bg-cream-100 px-2 py-0.5 font-mono text-xs font-semibold tabular-nums text-ink-700">
                    {b.menuid}
                  </span>
                  <span className="font-semibold text-ink-900">{b.name}</span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                      b.botCanWrite ? 'bg-blue-50 text-blue-700' : 'bg-ink-100 text-ink-700'
                    }`}
                  >
                    {b.botCanWrite ? '봇쓰기' : '봇불가'}
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                      b.isActive ? 'bg-success-100 text-success-700' : 'bg-ink-100 text-ink-700'
                    }`}
                  >
                    {b.isActive ? '활성' : '비활성'}
                  </span>
                </div>
                <span className="flex flex-wrap gap-2">
                  <SecondaryButton
                    type="button"
                    disabled={rowBusy === b.menuid}
                    onClick={() =>
                      patch(
                        b.menuid,
                        { botCanWrite: !b.botCanWrite },
                        b.botCanWrite ? `"${b.name}" 봇쓰기를 껐어요.` : `"${b.name}" 봇쓰기를 켰어요.`
                      )
                    }
                  >
                    {b.botCanWrite ? '봇쓰기 끄기' : '봇쓰기 켜기'}
                  </SecondaryButton>
                  {b.isActive ? (
                    <DangerButton type="button" disabled={rowBusy === b.menuid} onClick={() => void deactivate(b)}>
                      비활성화
                    </DangerButton>
                  ) : (
                    <SecondaryButton
                      type="button"
                      disabled={rowBusy === b.menuid}
                      onClick={() => patch(b.menuid, { isActive: true }, `"${b.name}" 게시판을 활성화했어요.`)}
                    >
                      활성화
                    </SecondaryButton>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Toast text={toast} onDone={() => setToast('')} />
    </div>
  );
}
