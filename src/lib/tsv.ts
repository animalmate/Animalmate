// 표 복사(탭 구분 텍스트) 한 칸. 엑셀·구글시트에 붙여 넣는 텍스트라 두 가지를 막는다.
//  - 칸 안의 탭·줄바꿈: 붙여 넣으면 칸이 밀리거나 줄이 갈라진다.
//  - `= + - @` 로 시작하는 값: 시트가 수식으로 실행한다(`=IMAGE("https://…"&B3)` 처럼 옆 칸 값을 밖으로 보낼 수 있다).
//    지원자 이름은 비로그인 폼에서 그대로 온다. 앞에 `'` 를 붙이면 시트가 글자로 받는다.

export function tsvCell(value: string): string {
  const flat = value.replace(/[\t\r\n]+/g, ' ');
  return /^[=+\-@]/.test(flat) ? `'${flat}` : flat;
}

/** 한 줄 — 칸마다 tsvCell 을 거친다. */
export function tsvRow(cells: readonly string[]): string {
  return cells.map(tsvCell).join('\t');
}
