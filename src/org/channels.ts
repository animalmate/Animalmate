// 동아리 공식 문의 창구. CONTACT 화면·개인정보처리방침·공개 상단 메뉴가 함께 쓴다 — 주소가 한 곳에서 바뀌게.
// 개인 이메일·공용 메일은 문의 창구로 싣지 않는다. 실제로 답이 오는 곳은 이 둘이다.

/** 인스타그램·카카오톡 채널에서 같이 쓰는 검색용 아이디. */
export const SNS_HANDLE = '@Animalmate_';

export const INSTAGRAM_URL = 'https://www.instagram.com/animalmate_/';

// 카카오톡 채널 주소는 검색용 아이디(@Animalmate_)와 다르다 — 짐작하면 404 로 간다.
export const KAKAO_CHANNEL_URL = 'https://pf.kakao.com/_xlxfbgn';

export const CONTACT_CHANNELS = [
  { label: '인스타그램', href: INSTAGRAM_URL },
  { label: '카카오톡 채널', href: KAKAO_CHANNEL_URL },
] as const;
