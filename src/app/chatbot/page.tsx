// 챗봇 — 활성 멤버십이 있는 로그인 사용자 전원. 서버 게이트(requireActiveActor)만 하고 대화는 클라이언트 패널이 담당.
// 콘솔 상단 메뉴(ConsoleNav)는 그대로 유지해 다른 화면과의 일관성을 지키되, 본문은 뷰포트 전체를
// 쓰는 개방형 대화 캔버스로 구성한다(네모 상자 안에 갇힌 위젯 느낌을 없앤다).
import { Jua } from 'next/font/google';
import { requireActiveActor } from '@/auth/current-user';
import { ConsoleNav } from '@/components/console-nav';
import { ChatbotPanel } from './panel';

export const dynamic = 'force-dynamic';

// 공개 모집 공고(/recruit/notice)와 같은 제목용 글꼴 — 첫 인사말에만 가볍게 써서 브랜드 톤을 잇는다.
const jua = Jua({ weight: '400', display: 'swap', preload: false });

export default async function ChatbotPage() {
  const actor = await requireActiveActor();
  return (
    <div className="flex h-[100dvh] flex-col overflow-hidden bg-cream-50">
      <ConsoleNav role={actor.role} membershipActive={actor.membershipActive} />
      <main className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
        <ChatbotPanel userName={actor.name?.trim() || ''} displayFont={jua.className} />
      </main>
    </div>
  );
}
