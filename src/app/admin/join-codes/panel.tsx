'use client';
import { useEffect, useState } from 'react';
import { apiGet, apiPost, errorMessage } from '@/lib/api';
import { Button, Card, ErrorText, Field, InfoText, Input } from '@/components/ui';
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

  async function issue() {
    setError('');
    setBusy(true);
    const r = await apiPost('/api/admin/join-codes', { semesterLabel: semester.trim(), code: code.trim() || undefined });
    setBusy(false);
    if (!r.ok) return setError(errorMessage(r.data.error));
    setSemester('');
    setCode('');
    void load();
  }

  return (
    <div className="space-y-4">
      <h1 className="text-[22px] font-bold text-ink-900">가입코드</h1>
      <Card>
        <div className="text-sm text-ink-500">현재 활성 코드</div>
        {loading ? (
          <InfoText>불러오는 중…</InfoText>
        ) : active ? (
          <div className="mt-1">
            <span className="font-mono text-lg font-bold">{active.code}</span>
            <span className="ml-2 text-sm text-ink-500">({active.semesterLabel})</span>
          </div>
        ) : (
          <InfoText>아직 발급된 코드가 없습니다.</InfoText>
        )}
      </Card>

      <Card className="space-y-3">
        <div className="font-medium">발급 / 재발급</div>
        <InfoText>재발급하면 기존 코드는 즉시 무효화됩니다. 카페 공지로 새 코드를 배포하세요.</InfoText>
        <Field label="학기 라벨" hint={`예: ${example}`}>
          <Input value={semester} onChange={(e) => setSemester(e.target.value)} placeholder={example} />
        </Field>
        <Field label="코드 (비우면 자동 생성)">
          <Input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="자동 생성" />
        </Field>
        <ErrorText>{error}</ErrorText>
        <Button disabled={busy || !semester.trim()} onClick={issue}>
          {busy ? '발급 중…' : '발급'}
        </Button>
      </Card>
    </div>
  );
}
