import { describe, it, expect } from 'vitest';
import { queryEmbedInput, documentEmbedInput } from './embed-format';

// 이 형식은 **저장된 벡터와 짝**이다. 한 글자라도 바뀌면 운영의 조각을 전부 다시 임베딩해야 하므로
// (07-DECISIONS 178), 무심코 고친 변경이 테스트에서 먼저 걸리게 문자열을 그대로 못 박는다.
describe('임베딩 입력 형식', () => {
  it('질문에는 question answering 접두사를 붙인다', () => {
    expect(queryEmbedInput('회비는 언제까지 내요?')).toBe('task: question answering | query: 회비는 언제까지 내요?');
  });

  it('질문 앞뒤 공백은 떼어 낸다', () => {
    expect(queryEmbedInput('  OT 언제야?\n')).toBe('task: question answering | query: OT 언제야?');
  });

  it('문서에는 제목과 본문을 정해진 자리에 넣는다', () => {
    expect(documentEmbedInput('동아리 기본 정보', '[동아리 기본 정보 › 회비]\n학기당 2만원')).toBe(
      'title: 동아리 기본 정보 | text: [동아리 기본 정보 › 회비]\n학기당 2만원'
    );
  });

  it('제목이 비면 none 을 쓴다(문서 규약)', () => {
    expect(documentEmbedInput('', '본문')).toBe('title: none | text: 본문');
    expect(documentEmbedInput('   ', '본문')).toBe('title: none | text: 본문');
  });

  it('제목의 줄바꿈·연속 공백은 한 칸으로 접는다 — 머리말이 여러 줄로 깨지지 않게', () => {
    expect(documentEmbedInput('1팀\n  가이드북', '본문')).toBe('title: 1팀 가이드북 | text: 본문');
  });

  it('본문은 손대지 않는다 — 줄바꿈과 머리말이 그대로 남는다', () => {
    const content = '[제목 › 경로]\n첫 줄\n\n둘째 문단  ';
    expect(documentEmbedInput('제목', content).endsWith(content)).toBe(true);
  });

  it('질문과 문서는 서로 다른 형식이다 — 같은 글이어도 입력이 달라야 한다', () => {
    const text = '봉사는 매주 토요일';
    expect(queryEmbedInput(text)).not.toBe(documentEmbedInput('제목', text));
  });
});
