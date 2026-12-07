'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { apiPost, errorMessage } from '@/lib/api';
import { Button, Card, DangerButton, ErrorText, Field, InfoText, Input, SecondaryButton } from '@/components/ui';
import { Icon } from '@/components/icon';
import { Modal } from '@/components/modal';
import { Toast } from '@/components/toast';

// 서버(DELETE /api/me)가 요구하는 확인 문구와 같아야 한다.
const WITHDRAW_CONFIRM = '탈퇴합니다';

export function ProfilePanel({ name, email, phone }: { name: string; email: string; phone: string }) {
  const router = useRouter();
  const [value, setValue] = useState(phone);
  const [saved, setSaved] = useState(phone);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [toast, setToast] = useState('');
  const [showWithdraw, setShowWithdraw] = useState(false);
  const [confirmText, setConfirmText] = useState('');
  const [withdrawError, setWithdrawError] = useState('');
  const [withdrawing, setWithdrawing] = useState(false);

  async function save() {
    setError('');
    setDone(false);
    setBusy(true);
    const r = await apiPost<{ phone: string }>('/api/me', { phone: value.trim() }, 'PATCH');
    setBusy(false);
    if (!r.ok) return setError(errorMessage(r.data.error));
    setSaved(r.data.phone);
    setValue(r.data.phone);
    setDone(true);
    setToast('전화번호를 저장했어요.');
  }

  async function withdraw() {
    setWithdrawError('');
    setWithdrawing(true);
    const res = await fetch('/api/me', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirm: confirmText.trim() }),
    });
    setWithdrawing(false);
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      setWithdrawError(d.message || errorMessage(d.error));
      return;
    }
    // 계정이 사라졌으므로 남은 화면을 그대로 두지 않는다.
    router.push('/login');
    router.refresh();
  }

  const closeWithdraw = () => {
    setShowWithdraw(false);
    setConfirmText('');
    setWithdrawError('');
  };

  return (
    <div className="mx-auto max-w-md space-y-5">
      <div>
        <h1 className="text-[22px] font-bold text-ink-900">내 정보</h1>
        <InfoText>동아리 활동과 운영 연락에 쓰이는 기본 정보예요.</InfoText>
      </div>
      <Card className="space-y-4">
        <Field label="이름">
          <Input value={name} disabled readOnly />
        </Field>
        <Field label="이메일">
          <Input value={email} disabled readOnly />
        </Field>
        <Field label="전화번호" hint="봉사 공지 팀장단 표시·운영 연락에 쓰여요.">
          <Input
            type="tel"
            value={value}
            onChange={(e) => {
              setValue(e.target.value);
              setDone(false);
            }}
            placeholder="010-1234-5678"
            autoComplete="tel"
          />
        </Field>
        <ErrorText>{error}</ErrorText>
        {done ? (
          <p role="status" className="flex items-center gap-1.5 text-[13px] font-semibold text-success-700">
            <Icon name="check" size={15} />
            저장했어요.
          </p>
        ) : null}
        <Button type="button" disabled={busy || value.trim() === saved.trim()} onClick={save}>
          {busy ? '저장 중…' : '전화번호 저장'}
        </Button>
      </Card>

      {/* 탈퇴는 되돌릴 수 없으므로 저장 카드와 분리하고, 눌러도 바로 실행되지 않게 한다. */}
      <Card className="space-y-3 border-coral-300/70 bg-coral-50/20">
        <div>
          <h2 className="text-base font-semibold text-ink-900">동아리 탈퇴</h2>
          <p className="mt-1 text-[13px] leading-relaxed text-ink-500">
            탈퇴하면 이름·이메일·전화번호가 지워지고 계정을 다시 쓸 수 없어요.{' '}
            <strong className="text-ink-700">되돌릴 수 없어요.</strong> 잠시 쉬는 거라면 운영진에게 말해 주세요.
          </p>
        </div>
        <div>
          <DangerButton type="button" onClick={() => setShowWithdraw(true)}>
            탈퇴하기
          </DangerButton>
        </div>
      </Card>

      {showWithdraw ? (
        <Modal
          title="정말 탈퇴할까요?"
          onClose={closeWithdraw}
          footer={
            <div className="flex gap-2">
              <SecondaryButton type="button" onClick={closeWithdraw} disabled={withdrawing} className="flex-1">
                돌아가기
              </SecondaryButton>
              <DangerButton
                type="button"
                disabled={withdrawing || confirmText.trim() !== WITHDRAW_CONFIRM}
                onClick={withdraw}
                className="flex-1"
              >
                {withdrawing ? '처리 중…' : '탈퇴하기'}
              </DangerButton>
            </div>
          }
        >
          <div className="space-y-4">
            <p className="text-[13px] leading-relaxed text-ink-700">
              탈퇴하면 <strong>{name}</strong> 님의 이름·이메일·전화번호가 지워지고 즉시 로그아웃돼요. 되돌릴 수 없어요.
              <br />
              (작성했던 공지 예약·양식·문서는 남고, 작성자만 &lsquo;탈퇴한 회원&rsquo;으로 표시돼요.)
            </p>
            <Field label={`계속하려면 "${WITHDRAW_CONFIRM}"를 입력해 주세요`}>
              <Input
                value={confirmText}
                onChange={(e) => setConfirmText(e.target.value)}
                placeholder={WITHDRAW_CONFIRM}
                autoComplete="off"
              />
            </Field>
            <ErrorText>{withdrawError}</ErrorText>
          </div>
        </Modal>
      ) : null}
      <Toast text={toast} onDone={() => setToast('')} />
    </div>
  );
}
