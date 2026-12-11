// 요청 본문 입력 한도 — 길이 제한이 없는 문자열 필드를 막는다.
//
// 왜: 운영진 계정 하나만 있으면 제목·본문·팀 이름 같은 text 컬럼에 수 MB 를 밀어 넣을 수 있었다.
// 무료 티어 DB 용량을 소진시키거나, 그대로 카페 공지로 나가거나, 목록 응답을 부풀려
// 화면을 마비시키는 데 쓰인다. 서버에서 자르지 말고 **거부**해야 사용자가 잘린 줄 모르고
// 공지를 내보내는 사고가 없다.

export const LIMITS = {
  title: 200,
  contentMd: 20_000, // 카페 공지 한 편 분량으로 충분
  name: 100, // 팀·양식·게시판 이름, 회원 이름
  purpose: 500,
  place: 200,
  semesterLabel: 50,
  email: 254, // RFC 상한
  phone: 30,
  label: 50, // 팀장단 직위
  question: 1000, // 챗봇 질문
  essay: 5000, // 지원서 자기소개서 한 칸. 비로그인 공개 폼이라 넉넉하되 묶어 둔다(실제 분량은 수백~2천 자)
  joinCode: 64, // 가입코드(실제로는 6~12자). 비인증 경로라 길이를 묶어 둔다.
} as const;

export class InputTooLongError extends Error {
  readonly status = 400;
  constructor(
    readonly field: string,
    readonly max: number
  ) {
    super(`${field} 은(는) ${max}자를 넘을 수 없습니다.`);
    this.name = 'InputTooLongError';
  }
}

/** 문자열 필드 길이 검사. 넘으면 InputTooLongError(400). */
export function checkLength(field: string, value: string | null | undefined, max: number): void {
  if (value != null && value.length > max) throw new InputTooLongError(field, max);
}

/** 'YYYY-MM-DDTHH:mm' 등 날짜 문자열 → Date. 파싱 불가면 null(잘못된 값이 DB 로 가지 않게). */
export function parseDate(v: unknown): Date | null {
  if (v == null || v === '') return null;
  const d = new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : d;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^\d{2}:\d{2}$/;
export const MAX_CAPACITY = 10_000;

/**
 * 봉사 공지 날짜(YYYY-MM-DD)·시각(HH:mm)·정원(1..10000 정수) 검사.
 * 통과하면 null, 형식·범위 오류면 한국어 사유를 돌려준다.
 * POST(예약 생성)와 PATCH(예약 수정)가 같은 기준을 쓰도록 여기서 한 번만 정의한다.
 */
export function validateEventField(b: { eventDate?: unknown; meetTime?: unknown; capacity?: unknown }): string | null {
  if (b.eventDate != null && b.eventDate !== '') {
    if (typeof b.eventDate !== 'string' || !DATE_RE.test(b.eventDate)) {
      return '봉사 날짜 형식이 올바르지 않습니다.';
    }
    const [y = 0, m = 0, d = 0] = b.eventDate.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
      return '봉사 날짜 형식이 올바르지 않습니다.';
    }
  }
  if (b.meetTime != null && b.meetTime !== '') {
    if (typeof b.meetTime !== 'string' || !TIME_RE.test(b.meetTime)) {
      return '모이는 시각 형식이 올바르지 않습니다(예: 10:00).';
    }
    const [h = 99, min = 99] = b.meetTime.split(':').map(Number);
    if (h > 23 || min > 59) {
      return '모이는 시각 형식이 올바르지 않습니다(예: 10:00).';
    }
  }
  const hasCapacity = b.capacity != null && !(typeof b.capacity === 'string' && b.capacity.trim() === '');
  if (hasCapacity) {
    if (typeof b.capacity !== 'number' && typeof b.capacity !== 'string') {
      return '정원은 1 이상의 정수로 입력해 주세요.';
    }
    const n = Number(b.capacity);
    if (!Number.isInteger(n) || n <= 0 || n > MAX_CAPACITY) {
      return '정원은 1 이상의 정수로 입력해 주세요.';
    }
  }
  return null;
}
