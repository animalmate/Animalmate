// 동명이인 구분 표시 — 순수 규칙(부수효과 없음).
//
// 한 기수에 같은 이름이 둘 이상이면 이름만으로는 누구를 앉혔는지 알 수 없다. 시간표 칸에는 팀도
// 적혀 있지 않다. 그래서 **이름이 겹치는 사람에게만** 전화번호 뒷자리 4자를 괄호로 붙인다 — '가나다(0013)'.
// 겹치지 않는 사람은 이름 그대로 둔다(번호가 늘 붙어 있으면 읽기만 번거롭다).
// 전체 번호는 화면에 두지 않는다(PII 최소화).

export interface NamedPerson {
  id: string;
  name: string;
  phone?: string | null;
}

/** 공백을 걷어낸 비교용 키. '가 나다' 와 '가나다' 를 같은 이름으로 본다. */
const nameKey = (name: string) => name.replace(/\s+/g, '');

/** 전화번호의 숫자만 모아 뒤 4자. 숫자가 없으면 null. */
export function phoneTail(phone: string | null | undefined): string | null {
  const digits = (phone ?? '').replace(/\D/g, '');
  return digits ? digits.slice(-4) : null;
}

/**
 * id → 화면에 쓸 이름. 이름이 겹치는 사람만 '이름(뒷자리)' 가 된다.
 * 번호가 없는 사람은 겹쳐도 이름 그대로다(지어낼 수 없다).
 */
export function disambiguateNames(people: NamedPerson[]): Map<string, string> {
  const count = new Map<string, number>();
  for (const p of people) count.set(nameKey(p.name), (count.get(nameKey(p.name)) ?? 0) + 1);

  const labels = new Map<string, string>();
  for (const p of people) {
    const tail = (count.get(nameKey(p.name)) ?? 0) > 1 ? phoneTail(p.phone) : null;
    labels.set(p.id, tail ? `${p.name}(${tail})` : p.name);
  }
  return labels;
}
