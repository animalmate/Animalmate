'use client';
import { useEffect, useState } from 'react';
import { apiGet, apiPost, errorMessage } from '@/lib/api';
import { Button, Card, ErrorText, Field, InfoText, Input, SecondaryButton, Skeleton } from '@/components/ui';
import { Toast } from '@/components/toast';
import { copyText } from '@/lib/clipboard';
import { semesterLabelOf } from '@/lib/kst-date';

interface Active {
  code: string;
  semesterLabel: string;
}

export function JoinCodesPanel() {
  const [active, setActive] = useState<Active | null>(null);
  const [semester, setSemester] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [busy, setBusy] = useState(false);
  // 입력 예시는 **지금 학기**로 보여 준다. `2026-1` 로 박아 두면 해가 바뀐 뒤에도 그대로 따라 적는다.
  const [example] = useState(() => semesterLabelOf());

  // 가입코드는 "없음"이 곧 "가입이 막혀 있음"을 뜻해서 오해가 특히 위험하다.
  // 불러오는 중과 실제 미발급을 구분한다.
  const [loading, setLoading] = useState(true);

  async function load() {
    try {
      const r = await apiGet<{ active: Active | null }>('/api/admin/join-codes');
      if (r.ok) setActive(r.data.active ?? null);
      else setError(errorMessage(r.data.error));
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    void load();
  }, []);

  async function issue(e?: React.FormEvent) {
    e?.preventDefault();
    if (!semester.trim() || busy) return;
    setError('');
    setBusy(true);
    const r = await apiPost('/api/admin/join-codes', { semesterLabel: semester.trim(), code: code.trim() || undefined });
    setBusy(false);
    if (!r.ok) return setError(errorMessage(r.data.error));
    setSemester('');
    setCode('');
    setToast('새 가입코드를 발급했어요.');
    void load();
  }

  async function copyCode() {
    if (!active) return;
    const ok = await copyText(active.code);
    setToast(ok ? '가입코드를 복사했어요.' : '복사하지 못했어요. 코드를 직접 선택해 복사해 주세요.');
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-[22px] font-bold text-ink-900">가입코드</h1>
        <InfoText>새 부원이 회원가입할 때 입력하는 학기별 코드예요.</InfoText>
      </div>
      <Card className="space-y-2">
        <div className="text-sm font-semibold text-ink-500">현재 활성 코드</div>
        {loading ? (
          <Skeleton className="h-9 w-48" />
        ) : active ? (
          <div className="flex flex-wrap items-center gap-3">
            <span className="rounded-xl border border-ink-200 bg-cream-50 px-3.5 py-1.5 font-mono text-lg font-bold tracking-wider text-ink-900">
              {active.code}
            </span>
            <span className="text-sm font-medium text-ink-500">({active.semesterLabel})</span>
            <SecondaryButton type="button" onClick={() => void copyCode()}>
              코드 복사
            </SecondaryButton>
          </div>
        ) : (
          <InfoText>아직 발급된 코드가 없어요.</InfoText>
        )}
      </Card>

      <Card>
        <form onSubmit={(e) => void issue(e)} className="space-y-3.5">
          <div>
            <h2 className="text-base font-semibold text-ink-900">발급 / 재발급</h2>
            <InfoText>새로 발급하면 기존 코드는 바로 쓸 수 없게 돼요. 카페 공지로 새 코드를 알려 주세요.</InfoText>
          </div>
          <Field label="학기 라벨" required hint={`예: ${example}`}>
            <Input value={semester} onChange={(e) => setSemester(e.target.value)} placeholder={example} />
          </Field>
          <Field label="코드 (비우면 자동 생성)">
            <Input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="자동 생성" />
          </Field>
          <ErrorText>{error}</ErrorText>
          <Button type="submit" disabled={busy || !semester.trim()}>
            {busy ? '발급 중…' : active ? '재발급' : '발급'}
          </Button>
        </form>
      </Card>
      <Toast text={toast} onDone={() => setToast('')} />
    </div>
  );
}
