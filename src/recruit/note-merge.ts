// 공용 메모지 충돌 합치기 — 순수 규칙(부수효과 없음).
//
// 공용 메모지는 운영진 여럿이 같은 글을 고친다. 내가 불러온 뒤 다른 사람이 먼저 저장했으면, 내 저장은
// 서버가 거절한다(덮어쓰면 그 사람 글이 소리 없이 사라진다). 그때 화면에 띄울 글을 여기서 만든다.
// 원칙은 하나다 — **누구의 글도 버리지 않는다.** 겹쳐 보이는 것은 사람이 지우면 되지만, 사라진 글은 되찾을 수 없다.

/** 두 글을 줄바꿈 하나로 잇는다(이미 줄이 바뀌어 있으면 더 넣지 않는다). */
function joinLines(head: string, tail: string): string {
  if (!head) return tail;
  if (!tail) return head;
  return head.endsWith('\n') || tail.startsWith('\n') ? head + tail : `${head}\n${tail}`;
}

/** 내 글이 그대로 붙는 구분선. 사람이 보고 정리하라는 표시다. */
export const MINE_DIVIDER = '── 내가 쓴 내용 (아직 저장 안 됨) ──';

/**
 * base   = 내가 불러왔던 글
 * mine   = 내가 고친 글(저장이 거절된 것)
 * theirs = 그사이 다른 사람이 저장한 지금 글
 *
 * 1. 내가 아무것도 안 고쳤거나 결과가 같으면 → 지금 글.
 * 2. 둘 다 **끝에 덧붙이기만** 했으면(가장 흔하다 — 메모지는 아래로 쌓인다) → 지금 글 + 내가 덧붙인 부분.
 * 3. 그 밖에는 자동으로 합칠 수 없다 → 지금 글 아래에 구분선을 두고 내 글을 통째로 붙인다.
 */
export function mergeNoteOnConflict(base: string, mine: string, theirs: string): string {
  if (mine === theirs || mine === base) return theirs;
  if (mine.startsWith(base) && theirs.startsWith(base)) {
    return joinLines(theirs, mine.slice(base.length).replace(/^\n+/, ''));
  }
  return joinLines(theirs, `\n${MINE_DIVIDER}\n${mine}`);
}
