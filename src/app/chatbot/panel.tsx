'use client';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { apiGet, apiPost } from '@/lib/api';
import { copyText } from '@/lib/clipboard';
import { Markdown } from '@/components/markdown';
import { Icon } from '@/components/icon';
import { ChatDog, type DogMood } from '@/components/chat-dog';
import { Modal } from '@/components/modal';
import { Toast } from '@/components/toast';
import { DangerButton, ErrorText, SecondaryButton } from '@/components/ui';

interface Msg {
  role: 'user' | 'bot';
  text: string;
  pending?: boolean;
}

interface AskResponse {
  answer?: string;
  message?: string;
  error?: string;
}
// 서버는 `sources`·`handedOff` 도 함께 돌려주지만 화면은 읽지 않는다(출처 표시를 걷어냈다 — 결정 69).
// 값은 chat_logs 에 남아 있어 나중에 되짚을 수 있다.

interface PromptCard {
  category: string;
  question: string;
  icon: string;
  chipCls: string;
}

// 이 화면은 활동 회원만 들어온다(page.tsx 의 requireActiveActor) — 가입 방법처럼 비회원이 물을 질문은 두지 않는다.
// 첫 화면에서 누르는 질문이 "자료에 없습니다"로 끝나면 안 되므로, eval/questions.json 에서 답이 나오는 것을 고른다.
const SUGGESTIONS: PromptCard[] = [
  {
    category: '봉사 일정',
    question: '다음 봉사 언제예요?',
    icon: 'calendar',
    chipCls: 'bg-blue-50 text-blue-600',
  },
  {
    category: '회비 · 규정',
    question: '회비는 얼마예요?',
    icon: 'doc',
    chipCls: 'bg-amber-50 text-amber-700',
  },
  {
    category: '봉사 시간',
    question: '봉사시간은 몇 번 가야 받을 수 있어요?',
    icon: 'clock',
    chipCls: 'bg-coral-50 text-coral-600',
  },
  {
    category: '총회 · MT',
    question: '총회나 MT 일정은 어디서 확인해요?',
    icon: 'users',
    chipCls: 'bg-success-100 text-success-700',
  },
];

/** GET /api/chatbot/history — 초기화 경계 이후의 내 대화(오래된 순). */
interface HistoryItem {
  question: string;
  answer: string;
}

/** 공개 모집 공고(/recruit/notice) 히어로와 같은 15px 점무늬 — 첫 화면 마스코트 뒤에만 은은하게 깐다. */
const WELCOME_DOTS: CSSProperties = {
  backgroundImage: 'radial-gradient(circle, #D9D5CC 1.5px, transparent 1.9px)',
  backgroundSize: '15px 15px',
  maskImage: 'radial-gradient(ellipse 56% 52% at 50% 34%, #000 0%, transparent 74%)',
  WebkitMaskImage: 'radial-gradient(ellipse 56% 52% at 50% 34%, #000 0%, transparent 74%)',
};

export function ChatbotPanel({ userName = '', displayFont = '' }: { userName?: string; displayFont?: string }) {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [mood, setMood] = useState<DogMood>('idle'); // 강아지 반응: idle → thinking → answer
  const [answerNonce, setAnswerNonce] = useState(0); // answer 진입마다 점프 재생
  const [restoring, setRestoring] = useState(true); // 지난 대화를 불러오는 중
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [clearError, setClearError] = useState('');
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);
  const [showJumpDown, setShowJumpDown] = useState(false);
  const [toast, setToast] = useState('');
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  // 지난 대화 복원 — 나갔다 들어와도 이미 받은 답을 다시 묻지 않아도 된다.
  // ⚠ 이 기록은 화면 복원용이며 모델에게는 보내지 않는다(보내면 매 턴 입력 토큰이 늘어 비용이 커진다).
  useEffect(() => {
    void (async () => {
      const r = await apiGet<{ history?: HistoryItem[] }>('/api/chatbot/history');
      setRestoring(false);
      if (!r.ok) return; // 복원 실패는 조용히 넘어간다 — 새 대화는 그대로 할 수 있다
      const restored = (r.data.history ?? []).flatMap((h): Msg[] => [
        { role: 'user', text: h.question },
        { role: 'bot', text: h.answer },
      ]);
      if (restored.length > 0) setMsgs(restored);
    })();
  }, []);

  async function clearHistory() {
    setClearing(true);
    setClearError('');
    try {
      const r = await fetch('/api/chatbot/history', { method: 'DELETE' });
      if (!r.ok) {
        const d = (await r.json().catch(() => ({}))) as { message?: string };
        setClearError(d.message ?? '대화를 초기화하지 못했어요. 잠시 후 다시 시도해 주세요.');
        return;
      }
      setConfirmClear(false);
      setMsgs([]);
      setShowJumpDown(false);
      setToast('새 대화를 시작했어요.');
      setTimeout(() => inputRef.current?.focus(), 60);
    } catch {
      setClearError('네트워크 오류가 발생했어요. 연결을 확인한 뒤 다시 시도해 주세요.');
    } finally {
      setClearing(false);
    }
  }

  function scrollToBottom(behavior: ScrollBehavior = 'smooth') {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior });
  }

  useEffect(() => {
    if (msgs.length === 0) return;
    scrollToBottom('smooth');
  }, [msgs]);

  function handleScroll() {
    const el = scrollRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    setShowJumpDown(distance > 180);
  }

  async function handleCopyAnswer(index: number, text: string) {
    const ok = await copyText(text);
    if (!ok) return;
    setCopiedIdx(index);
    setToast('답변을 복사했어요.');
    window.setTimeout(() => {
      setCopiedIdx((prev) => (prev === index ? null : prev));
    }, 1800);
  }

  /** @param fromComposer 입력창(Enter·보내기 버튼)에서 보냈는지. 추천 질문 카드는 false. */
  async function send(text: string, fromComposer = false) {
    const q = text.trim();
    if (!q || busy) return;
    const wasEmpty = msgs.length === 0;
    setInput('');
    if (inputRef.current) inputRef.current.style.height = '';
    setBusy(true);
    setMood('thinking'); // 질문 받는 즉시 꼬리 흔들며 생각
    setMsgs((m) => [...m, { role: 'user', text: q }, { role: 'bot', text: '', pending: true }]);
    // 첫 화면 → 대화 화면 전환 시 입력창이 새로 그려지므로, 입력창에서 보냈을 때만 커서를 다시 둔다.
    // 보내기 버튼을 누르면 커서가 버튼으로 옮겨 가므로 activeElement 로는 판단할 수 없다.
    // 추천 질문 카드에서는 다시 두지 않는다 — 폰에서 키보드가 올라와 답변을 가린다.
    if (wasEmpty && fromComposer) {
      requestAnimationFrame(() => inputRef.current?.focus());
    }

    const r = await apiPost<AskResponse>('/api/chatbot/ask', { question: q });
    const data = r.data;
    const answer = r.ok
      ? data.answer ?? ''
      : data.message ??
        (data.error === 'too_long'
          ? '질문이 너무 길어요. 짧게 나눠서 물어봐 주세요.'
          : '지금은 답할 수 없어요. 잠시 후 다시 시도해 주세요.');

    setMsgs((m) => {
      const next = m.slice(0, -1); // pending 제거
      return [...next, { role: 'bot', text: answer }];
    });
    setBusy(false);
    setMood('answer'); // 대답하며 폴짝
    setAnswerNonce((n) => n + 1);
    window.setTimeout(() => setMood('idle'), 900); // 점프 후 다시 가만히
  }

  const hasConversation = msgs.length > 0;

  const composer = (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void send(input, true);
      }}
      className="w-full"
    >
      <div className="flex items-end gap-2 rounded-[26px] border-[1.5px] border-ink-200 bg-white p-2 pl-4 shadow-raised transition-all focus-within:border-blue-400 focus-within:ring-4 focus-within:ring-blue-500/10">
        <textarea
          ref={inputRef}
          value={input}
          onChange={(e) => {
            setInput(e.target.value);
            const el = e.currentTarget;
            el.style.height = 'auto';
            el.style.height = `${Math.min(el.scrollHeight, 144)}px`;
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void send(input, true);
            }
          }}
          rows={1}
          placeholder="봉사 일정, 회비, 규정 등 무엇이든 물어보세요"
          aria-label="질문 입력"
          className="max-h-36 min-h-[44px] flex-1 resize-none bg-transparent py-2.5 text-[15px] leading-snug text-ink-900 outline-none placeholder:text-ink-400"
        />
        <button
          type="submit"
          disabled={busy || !input.trim()}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-blue-600 text-white shadow-card transition-all hover:bg-blue-700 active:bg-blue-800 disabled:cursor-not-allowed disabled:bg-ink-100 disabled:text-ink-400 disabled:shadow-none"
          aria-label="보내기"
        >
          <Icon name="arrowUp" size={20} strokeWidth={2.2} />
        </button>
      </div>
      <div className="mt-2 flex items-center justify-between gap-2 px-2 text-[12px] text-ink-500">
        <span>개인정보(이름·연락처)는 입력하지 마세요. 답변이 정확하지 않을 수 있어요.</span>
        <span className="hidden shrink-0 text-[11px] text-ink-400 sm:inline">Shift+Enter 줄바꿈</span>
      </div>
    </form>
  );

  return (
    <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
      {/* 은은한 브랜드 배경빛 — 공개 공고(/recruit/notice)의 하늘색(#AAC3EA)·산호색 톤을 잔잔하게 잇는다. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          backgroundImage: [
            'radial-gradient(ellipse 68% 42% at 50% -4%, rgba(170, 195, 234, 0.30) 0%, transparent 72%)',
            'radial-gradient(ellipse 36% 30% at 86% 12%, rgba(253, 227, 228, 0.34) 0%, transparent 70%)',
          ].join(', '),
        }}
      />
      {!hasConversation && !restoring ? (
        <div aria-hidden="true" className="pointer-events-none absolute inset-0" style={WELCOME_DOTS} />
      ) : null}

      {/* ── 1) 초기 로딩(지난 대화 복원) ──────────────────────────────── */}
      {restoring && !hasConversation ? (
        <div className="relative z-10 flex flex-1 flex-col items-center justify-center gap-4 px-4 text-center">
          <div className="flex h-24 w-24 items-center justify-center rounded-[28px] bg-white/95 shadow-card ring-1 ring-ink-200/70">
            <ChatDog mood="thinking" size={82} />
          </div>
          <div className="flex items-center gap-2 text-[14px] font-medium text-ink-500" role="status">
            <span>지난 대화를 불러오고 있어요</span>
            <span className="inline-flex gap-1" aria-hidden="true">
              <Dot /> <Dot delay={150} /> <Dot delay={300} />
            </span>
          </div>
        </div>
      ) : !hasConversation ? (
        /* ── 2) 빈 화면: 중앙 집중형 웰컴 스튜디오 ─────────────────────── */
        <div className="relative z-10 flex min-h-0 flex-1 overflow-y-auto px-4 py-8 sm:px-6">
          <div className="mx-auto my-auto flex w-full max-w-2xl flex-col items-center gap-7">
            <div className="flex flex-col items-center text-center">
              <div className="relative flex h-28 w-28 items-center justify-center rounded-[32px] bg-white/95 shadow-raised ring-1 ring-ink-200/70">
                <ChatDog mood={mood} answerNonce={answerNonce} size={96} />
              </div>
              <span className="mt-4 inline-flex items-center gap-1.5 rounded-full border border-ink-200/80 bg-white/90 px-3.5 py-1 text-[12px] font-semibold text-ink-700 shadow-card">
                <i className="h-2 w-2 rounded-full bg-success" />
                동아리 안내 · 봉사 일정 도우미
              </span>
              <h1
                className={`${displayFont} mt-4 text-balance text-[28px] font-normal leading-[1.25] text-ink-900 sm:text-[38px]`}
              >
                {userName ? `${userName}님, 무엇이 궁금하신가요?` : '무엇이 궁금하신가요?'}
              </h1>
              <p className="mt-2 max-w-md text-[14px] leading-relaxed text-ink-500 sm:text-[15px]">
                동아리 안내 문서와 캘린더 일정을 바탕으로 바로 답해 드려요.
              </p>
            </div>

            {composer}

            <div className="w-full space-y-2.5">
              <p className="px-1 text-center text-[12px] font-semibold text-ink-500 sm:text-left">
                자주 묻는 질문으로 바로 시작해 보세요
              </p>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {SUGGESTIONS.map((item) => (
                  <button
                    key={item.question}
                    type="button"
                    onClick={() => void send(item.question)}
                    className="group flex min-h-[68px] items-center gap-3.5 rounded-2xl border border-ink-200/90 bg-white/90 px-4 py-3 text-left shadow-card transition-all duration-150 hover:-translate-y-0.5 hover:border-blue-300 hover:bg-white hover:shadow-raised"
                  >
                    <span
                      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${item.chipCls}`}
                    >
                      <Icon name={item.icon} size={19} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[11px] font-semibold text-ink-500">{item.category}</span>
                      <span className="mt-0.5 block truncate text-[14px] font-semibold text-ink-900">
                        {item.question}
                      </span>
                    </span>
                    <Icon
                      name="chevronRight"
                      size={16}
                      className="shrink-0 text-ink-400 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-blue-600"
                    />
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      ) : (
        /* ── 3) 대화 진행 중: 개방형 에디토리얼 스트림 + 하단 플로팅 입력창 ── */
        <>
          <div className="relative z-10 shrink-0 border-b border-ink-200/70 bg-cream-50/85 backdrop-blur-md">
            <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
              <div className="flex min-w-0 items-center gap-3">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center overflow-visible rounded-2xl border border-ink-200/80 bg-white pt-0.5 shadow-card">
                  <ChatDog mood={mood} answerNonce={answerNonce} size={38} />
                </span>
                <div className="min-w-0">
                  <h1 className="truncate text-[16px] font-bold text-ink-900">동아리 챗봇</h1>
                  <p className="truncate text-[12px] text-ink-500" aria-live="polite">
                    {busy ? '안내 문서와 일정을 살펴보고 있어요…' : '동아리 안내 · 봉사 일정 도우미'}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  setClearError('');
                  setConfirmClear(true);
                }}
                className="inline-flex min-h-tap shrink-0 items-center gap-1.5 rounded-xl border border-ink-200 bg-white px-3.5 text-[13px] font-semibold text-ink-700 shadow-card transition-colors hover:border-coral-300 hover:bg-coral-50/60 hover:text-coral-700"
              >
                <Icon name="refresh" size={14} />
                <span>새 대화</span>
              </button>
            </div>
          </div>

          <div
            ref={scrollRef}
            onScroll={handleScroll}
            role="log"
            aria-label="챗봇 대화 내용"
            className="relative z-10 min-h-0 flex-1 overflow-y-auto"
          >
            <div className="mx-auto w-full max-w-3xl space-y-6 px-4 py-6 pb-8 sm:px-6">
              {msgs.map((m, i) =>
                m.role === 'user' ? (
                  <div key={i} className="flex justify-end">
                    <div className="max-w-[84%] whitespace-pre-wrap break-words rounded-[22px] rounded-br-md bg-blue-600 px-4 py-3 text-[15px] leading-relaxed text-white shadow-card sm:max-w-[75%]">
                      {m.text}
                    </div>
                  </div>
                ) : (
                  <div key={i} className="flex items-start gap-2.5 sm:gap-3">
                    <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl border border-ink-200/80 bg-white shadow-card">
                      <DogAvatar />
                    </span>
                    <div className="min-w-0 max-w-[86%] flex-1 sm:max-w-[82%]">
                      <div className="rounded-[22px] rounded-tl-md border border-ink-200/80 bg-white px-4 py-3.5 shadow-card sm:px-5 sm:py-4">
                        {m.pending ? (
                          <div className="flex items-center gap-2.5 py-0.5 text-[14px] text-ink-500" aria-label="답변 생성 중">
                            <span className="inline-flex gap-1">
                              <Dot /> <Dot delay={150} /> <Dot delay={300} />
                            </span>
                            <span>답변을 정리하고 있어요…</span>
                          </div>
                        ) : (
                          <Markdown>{m.text}</Markdown>
                        )}
                      </div>
                      {!m.pending && m.text.trim() ? (
                        <div className="mt-1.5 flex items-center gap-1 pl-1">
                          <button
                            type="button"
                            onClick={() => void handleCopyAnswer(i, m.text)}
                            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[12px] font-medium text-ink-500 transition-colors hover:bg-cream-100 hover:text-ink-900"
                          >
                            <Icon name={copiedIdx === i ? 'check' : 'copy'} size={13} className={copiedIdx === i ? 'text-success' : ''} />
                            <span>{copiedIdx === i ? '복사됨' : '답변 복사'}</span>
                          </button>
                        </div>
                      ) : null}
                    </div>
                  </div>
                )
              )}
            </div>
          </div>

          <div className="relative z-10 shrink-0 bg-gradient-to-t from-cream-50 via-cream-50/95 to-transparent px-4 pb-3 pt-4 sm:px-6">
            {showJumpDown ? (
              <div className="pointer-events-none absolute -top-11 inset-x-0 flex justify-center">
                <button
                  type="button"
                  onClick={() => scrollToBottom('smooth')}
                  className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full border border-ink-200 bg-white/95 px-3.5 py-1.5 text-[12px] font-semibold text-ink-700 shadow-raised backdrop-blur-sm transition-colors hover:border-blue-300 hover:text-blue-700"
                >
                  <Icon name="arrowDown" size={14} />
                  <span>최신 대화로</span>
                </button>
              </div>
            ) : null}
            <div className="mx-auto w-full max-w-3xl">{composer}</div>
          </div>
        </>
      )}

      {confirmClear ? (
        <Modal
          title="새 대화를 시작할까요?"
          onClose={() => {
            if (!clearing) {
              setClearError('');
              setConfirmClear(false);
            }
          }}
          footer={
            <div className="flex gap-2">
              <SecondaryButton
                type="button"
                onClick={() => {
                  setClearError('');
                  setConfirmClear(false);
                }}
                disabled={clearing}
                className="flex-1"
              >
                취소
              </SecondaryButton>
              <DangerButton type="button" onClick={() => void clearHistory()} disabled={clearing} className="flex-1">
                {clearing ? '지우는 중…' : '새 대화 시작'}
              </DangerButton>
            </div>
          }
        >
          <div className="space-y-3">
            <p className="text-[14px] leading-relaxed text-ink-700">
              지금까지 나눈 대화가 화면에서 지워지고 처음 화면으로 돌아가요.
            </p>
            <ErrorText>{clearError}</ErrorText>
          </div>
        </Modal>
      ) : null}

      <Toast text={toast} onDone={() => setToast('')} />
    </div>
  );
}

// 출처 칩("근거 문서" + 문서 이름)은 **화면에서 걷어냈다**(2026-07-31 사용자 지시, 07-DECISIONS 69).
// 물어본 사람이 원한 것은 답이지 어느 문서에서 나왔는지가 아니었다. 답변마다 문서 이름이 붙으니
// 대화가 아니라 검색 결과처럼 읽혔다. 07-DECISIONS 46 의 "본문이 아니라 UI 가 그린다"는
// **본문에 쓰지 않는다는 쪽만 남고**, 그리는 쪽은 없앤다.
//
// `sources` 자체는 계속 `chat_logs` 에 저장한다 — 답이 이상할 때 무엇을 집어 왔는지 되짚고
// 평가셋(`npm run eval`)을 돌리려면 필요한 값이다. 화면에만 안 나온다.

/** 말풍선 옆에 붙는 정적 강아지 얼굴 배지(ChatDog 와 같은 색). 메시지마다 애니메이션 루프를 돌리지 않는다. */
function DogAvatar() {
  return (
    <svg width="24" height="24" viewBox="-22 -22 44 44" aria-hidden="true">
      <path d="M-11 -6 q -7 -10 -1 -13 q 6 -1 7 9 z" fill="#C79A6A" />
      <path d="M11 -6 q 7 -10 1 -13 q -6 -1 -7 9 z" fill="#C79A6A" />
      <circle cx="0" cy="2" r="14" fill="#E8C79A" />
      <ellipse cx="0" cy="7" rx="7.5" ry="5.5" fill="#F5E2C6" />
      <circle cx="-5" cy="-1" r="2" fill="#3B2B1E" />
      <circle cx="5" cy="-1" r="2" fill="#3B2B1E" />
      <ellipse cx="0" cy="5" rx="2.6" ry="2" fill="#3B2B1E" />
    </svg>
  );
}

function Dot({ delay = 0 }: { delay?: number }) {
  return <span className="inline-block h-2 w-2 animate-bounce rounded-full bg-blue-400" style={{ animationDelay: `${delay}ms` }} />;
}
