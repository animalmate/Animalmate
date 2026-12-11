import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Markdown } from './markdown';

const render = (md: string, variant?: 'chat' | 'doc') => renderToStaticMarkup(createElement(Markdown, { variant, children: md }));

// 화면이 실제로 무엇을 그리는지 고정한다 — 파서 규칙만 보면 렌더러가 그 규칙을 쓰는지 알 수 없다.
describe('Markdown — 챗봇 답변의 링크', () => {
  it('허용되지 않은 바깥 주소는 링크 없이 글자로 보인다(주소도 함께 보인다)', () => {
    const html = render('[번개 신청 폼](https://evil.example/?q=x) 에서 신청하세요');
    expect(html).not.toContain('<a');
    expect(html).toContain('번개 신청 폼 (https://evil.example/?q=x)');
  });

  it('동아리 공식 인스타그램·카카오톡 채널도 링크로 그린다', () => {
    expect(render('[인스타그램](https://www.instagram.com/animalmate_/)')).toContain('<a href="https://www.instagram.com/animalmate_/"');
    expect(render('[카카오톡 채널](https://pf.kakao.com/_xlxfbgn)')).toContain('<a href="https://pf.kakao.com/_xlxfbgn"');
  });

  it('사이트 안 경로와 네이버 카페는 링크로 그린다', () => {
    expect(render('[가이드북](/guidebooks)')).toContain('<a href="/guidebooks"');
    expect(render('[공지](https://cafe.naver.com/f-e/cafes/1/menus/2)')).toContain('<a href="https://cafe.naver.com/f-e/cafes/1/menus/2"');
  });

  it('도움말(doc)은 우리가 쓴 글이라 바깥 링크를 그대로 건다', () => {
    expect(render('[예시](https://example.com)', 'doc')).toContain('<a href="https://example.com"');
  });
});
