'use client';
import { useEffect, useState } from 'react';
import { apiGet, apiPost, errorMessage } from '@/lib/api';
import { Card, CardSkeleton, Button, DangerButton, Field, Input, ErrorText, InfoText, SecondaryButton, Textarea } from '@/components/ui';
import { Toast } from '@/components/toast';

interface Usage {
  enabled: boolean;
  dailyPerUser: number;
  globalQuarter: number;
  globalUsedThisQuarter: number;
  todayTotal: number;
}

interface GapItem {
  question: string;
  count: number;
  lastAskedAt: string;
}
interface Gaps {
  total: number;
  items: GapItem[];
}

/** 지금 임베딩 모델과 다른 모델로 만든 조각 — 0 이 아니면 그 문서들은 검색에서 빠져 있다. */
interface IndexHealth {
  currentModel: string;
  staleChunks: number;
  staleDocuments: number;
}

export function ChatbotAdminPanel() {
  const [u, setU] = useState<Usage | null>(null);
  const [gaps, setGaps] = useState<Gaps | null>(null);
  const [daily, setDaily] = useState('');
  const [quarter, setQuarter] = useState('');
  const [fallback, setFallback] = useState('');
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [index, setIndex] = useState<IndexHealth | null>(null);

  async function load() {
    setLoading(true);
    setError('');
    try {
      const r = await apiGet<{ usage: Usage; gaps: Gaps; volunteerFallback: string; index?: IndexHealth }>('/api/admin/chatbot');
      if (r.ok) {
        setU(r.data.usage);
        setGaps(r.data.gaps);
        setIndex(r.data.index ?? null);
        setFallback(r.data.volunteerFallback ?? '');
        setDaily(String(r.data.usage.dailyPerUser));
        setQuarter(String(r.data.usage.globalQuarter));
      } else {
        setError(errorMessage(r.data.error));
      }
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    void load();
  }, []);

  async function patch(body: Record<string, unknown>, doneMsg: string) {
    setError('');
    setBusy(true);
    const r = await apiPost<{ usage: Usage; volunteerFallback?: string }>('/api/admin/chatbot', body, 'PATCH');
    setBusy(false);
    if (!r.ok) return setError(errorMessage(r.data.error, '변경에 실패했어요.'));
    setU(r.data.usage);
    if (typeof r.data.volunteerFallback === 'string') setFallback(r.data.volunteerFallback);
    setToast(doneMsg);
  }

  function saveLimits() {
    const d = daily.trim();
    const q = quarter.trim();
    if (!d || !q) {
      setError('하루 한도와 분기 한도를 모두 입력해 주세요.');
      return;
    }
    const dn = Number(d);
    const qn = Number(q);
    if (!Number.isInteger(dn) || dn < 0 || !Number.isInteger(qn) || qn < 0) {
      setError('한도는 0 이상의 정수로 입력해 주세요.');
      return;
    }
    void patch({ dailyPerUser: dn, globalQuarter: qn }, '사용 한도를 저장했어요.');
  }

  const pct = u && u.globalQuarter > 0 ? Math.min(100, Math.round((u.globalUsedThisQuarter / u.globalQuarter) * 100)) : 0;

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div>
        <h1 className="text-[22px] font-bold text-ink-900">챗봇 운영</h1>
        <p className="text-[13px] text-ink-500">사용량을 보고 한도와 활성 상태를 조정해요.</p>
      </div>

      <ErrorText>{error}</ErrorText>

      {/* 임베딩 모델이 바뀐 뒤 다시 만들지 않은 문서는 검색에서 빠진다 — 챗봇이 그 문서 내용을 모른다고 답한다. */}
      {index && index.staleChunks > 0 ? (
        <Card className="space-y-1.5 border-amber-300 bg-amber-50">
          <p className="text-[14px] font-bold text-amber-700">
            문서 {index.staleDocuments}개가 챗봇 검색에서 빠져 있어요
          </p>
          <p className="text-[13px] leading-relaxed text-ink-700">
            지금 임베딩 모델(<code>{index.currentModel}</code>)과 다른 모델로 만든 조각이 {index.staleChunks}개 있어요.
            모델이 다르면 검색이 엉뚱한 조각을 집기 때문에 빼 두었어요. 문서를 다시 저장하거나, 개발 담당자가
            재색인 스크립트(<code>scripts/reindex-docs.ts</code>)를 한 번 돌리면 돌아와요.
          </p>
        </Card>
      ) : null}

      {loading && !u ? (
        <CardSkeleton rows={3} label="챗봇 운영 현황 불러오는 중" />
      ) : !u ? (
        <Card className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-[14px] text-ink-700">챗봇 운영 현황을 불러오지 못했어요.</p>
          <SecondaryButton type="button" onClick={() => void load()}>
            다시 불러오기
          </SecondaryButton>
        </Card>
      ) : (
        <>
          {/* 사용량보다 위에 둔다 — 이 화면에서 사람이 **할 일**은 한도 조정이 아니라 구멍 메우기다.
              같은 목록이 주 1회 회장단 메일로도 나간다(콘솔을 안 열어도 도착하게). */}
          <Card className="space-y-3">
            <div>
              <h2 className="text-base font-semibold text-ink-900">답하지 못한 질문</h2>
              <p className="mt-0.5 text-[13px] leading-relaxed text-ink-500">
                지난 7일간 챗봇이 답을 못 찾아 운영진에게 넘긴 질문이에요. 여기에 답이 될 내용을{' '}
                <a href="/documents" className="font-semibold underline underline-offset-2">
                  문서
                </a>
                에 채우면 다음부터는 챗봇이 대신 답해요.
              </p>
            </div>
            {gaps && gaps.items.length > 0 ? (
              <>
                <ul className="divide-y divide-ink-100">
                  {gaps.items.map((g) => (
                    <li key={g.question} className="flex items-start justify-between gap-3 py-2.5">
                      <span className="text-[14px] leading-relaxed text-ink-900">{g.question}</span>
                      <span className="shrink-0 whitespace-nowrap pt-0.5 text-[12px] tabular-nums text-ink-500">
                        {g.count > 1 ? `${g.count}번 · ` : ''}
                        {g.lastAskedAt}
                      </span>
                    </li>
                  ))}
                </ul>
                <p className="text-[13px] tabular-nums text-ink-500">기간 내 답 못 한 질의 {gaps.total.toLocaleString()}건</p>
              </>
            ) : (
              <p className="rounded-xl bg-cream-50 p-3 text-[13px] text-ink-500">
                지난 7일간 답하지 못한 질문이 없어요. 문서가 잘 맞고 있다는 뜻이에요.
              </p>
            )}
          </Card>

          <Card className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-base font-semibold text-ink-900">챗봇 상태</h2>
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                      u.enabled ? 'bg-success-100 text-success-700' : 'bg-ink-100 text-ink-700'
                    }`}
                  >
                    <i className="h-1.5 w-1.5 rounded-full bg-current" />
                    {u.enabled ? '켜짐' : '꺼짐'}
                  </span>
                </div>
                <p className="mt-0.5 text-[13px] text-ink-500">
                  {u.enabled ? '회원이 지금 사용할 수 있어요.' : '분기 한도 도달 또는 수동으로 꺼져 있어요.'}
                </p>
              </div>
              {u.enabled ? (
                <DangerButton
                  type="button"
                  disabled={busy}
                  onClick={() => void patch({ enabled: false }, '챗봇을 껐어요.')}
                >
                  끄기
                </DangerButton>
              ) : (
                <Button
                  type="button"
                  disabled={busy}
                  onClick={() => void patch({ enabled: true }, '챗봇을 켰어요.')}
                >
                  켜기
                </Button>
              )}
            </div>
          </Card>

          <Card className="space-y-3">
            <div className="flex items-center justify-between gap-2 text-[14px]">
              <span className="font-medium text-ink-500">이번 분기 사용량</span>
              <span className="font-semibold tabular-nums text-ink-900">
                {u.globalUsedThisQuarter.toLocaleString()} / {u.globalQuarter.toLocaleString()}건{' '}
                <span className="text-[13px] font-medium text-ink-500">({pct}%)</span>
              </span>
            </div>
            <div
              role="progressbar"
              aria-label="이번 분기 사용량"
              aria-valuenow={pct}
              aria-valuemin={0}
              aria-valuemax={100}
              className="h-2.5 overflow-hidden rounded-full bg-ink-100"
            >
              <div
                className={`h-full rounded-full transition-all ${pct >= 90 ? 'bg-coral-500' : pct >= 70 ? 'bg-amber-500' : 'bg-blue-500'}`}
                style={{ width: `${pct}%` }}
              />
            </div>
            <p className="text-[13px] tabular-nums text-ink-500">오늘 전체 질의: {u.todayTotal.toLocaleString()}건</p>
          </Card>

          <Card className="space-y-4">
            <h2 className="text-base font-semibold text-ink-900">사용 한도</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="인당 하루 한도">
                <Input inputMode="numeric" value={daily} onChange={(e) => setDaily(e.target.value.replace(/\D/g, ''))} />
              </Field>
              <Field label="분기 전체 한도" hint="예산 ÷ 건당 단가로 정해요">
                <Input inputMode="numeric" value={quarter} onChange={(e) => setQuarter(e.target.value.replace(/\D/g, ''))} />
              </Field>
            </div>
            <Button type="button" disabled={busy || !daily.trim() || !quarter.trim()} onClick={saveLimits}>
              한도 저장
            </Button>
          </Card>

          {/*
            등록된 봉사 회차가 없을 때 챗봇이 하는 안내.
            이 문구가 필요한 이유: 회차가 없다고 "봉사 없어요"로 끝내면 부원이 봉사를 놓친다.
            팀 가이드북에도 운영 방식이 없을 때 마지막으로 나가는 말이라 **항상** 쓰인다.
          */}
          <Card className="space-y-3">
            <div>
              <h2 className="text-base font-semibold text-ink-900">봉사 일정이 없을 때 하는 안내</h2>
              <InfoText>
                등록된 봉사 회차가 없고 팀 가이드북에도 운영 방식이 없을 때, 챗봇이 이 내용을 바탕으로 답해요.
                비워 두면 기본 문구를 써요.
              </InfoText>
            </div>
            <Textarea
              rows={4}
              aria-label="봉사 일정이 없을 때 하는 안내 문구"
              value={fallback}
              onChange={(e) => setFallback(e.target.value)}
              placeholder="예: 봉사가 있는 주에는 팀장단이 단톡방에 공지를 올려요. 그 공지를 보고 카페 댓글로 신청하세요."
            />
            <Button
              type="button"
              disabled={busy}
              onClick={() => void patch({ volunteerFallback: fallback }, '안내 문구를 저장했어요.')}
            >
              안내 문구 저장
            </Button>
          </Card>
        </>
      )}
      <Toast text={toast} onDone={() => setToast('')} />
    </div>
  );
}
