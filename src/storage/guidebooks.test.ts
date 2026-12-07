import { describe, it, expect } from 'vitest';
import { looksLikePdf, parseTotalBytes } from './guidebooks';

const enc = (s: string) => new TextEncoder().encode(s);

describe('looksLikePdf — 올린 쪽이 붙인 형식이 아니라 내용으로 본다', () => {
  it('PDF 서명이 맨 앞에 있으면 PDF 다', () => {
    expect(looksLikePdf(enc('%PDF-1.7\n%âãÏÓ\n1 0 obj'))).toBe(true);
  });

  it('서명 앞에 잡음이 조금 있어도 첫 1KB 안이면 받는다(명세가 허용한다)', () => {
    expect(looksLikePdf(enc(`${'\n'.repeat(20)}%PDF-1.4`))).toBe(true);
  });

  it('PDF 라고 우기는 다른 파일은 거부한다', () => {
    expect(looksLikePdf(enc('<!doctype html><script>alert(1)</script>'))).toBe(false);
    expect(looksLikePdf(enc('%PD'))).toBe(false); // 잘린 서명
    expect(looksLikePdf(new Uint8Array())).toBe(false);
  });
});

describe('parseTotalBytes — Content-Range 전체 크기 파싱', () => {
  it('206 Content-Range 의 /total 값을 우선 사용한다', () => {
    expect(parseTotalBytes('bytes 0-1023/54321', '1024', 206)).toBe(54321);
  });

  it('206 에서 /* 이 오면 부분 Content-Length 로 속지 않고 null 을 돌려준다', () => {
    expect(parseTotalBytes('bytes 0-1023/*', '1024', 206)).toBeNull();
  });

  it('200 응답이면 Content-Length 를 사용한다', () => {
    expect(parseTotalBytes('', '9876', 200)).toBe(9876);
    expect(parseTotalBytes('bytes 0-1023/*', '9876', 200)).toBe(9876);
  });

  it('크기 헤더가 아예 없으면 null', () => {
    expect(parseTotalBytes(null, null, 200)).toBeNull();
  });
});
