/**
 * 동아리 활동 사진 — 모집 공고(랜딩)의 "우리가 하는 일"이 쓴다.
 *
 * 'use client' 파일 밖에 두는 이유: 클라이언트 모듈이 내보낸 **값**은 서버 컴포넌트에서 진짜 배열이
 * 아니라 클라이언트 참조로 넘어온다. 모집 공고는 서버 컴포넌트라 거기서 꺼내 쓰면 비어 있다.
 */

export interface ActivityPhoto {
  src: string;
  width: number;
  height: number;
  alt: string;
  /** 모집 공고 카드 제목. 사진에 실제로 찍힌 일만 적는다(alt 와 같은 내용). */
  title: string;
}

// 원본(1440×1800, 장당 1.4MB)을 1000px webp 로 줄여 둔 것 — 공개 페이지라 용량이 곧 이탈이다.
// width/height 를 적어 두면 사진이 도착하기 전에도 자리를 잡아 아래 내용이 밀리지 않는다.
export const ACTIVITY_PHOTOS: ActivityPhoto[] = [
  {
    src: '/about/shelter.webp',
    width: 1000,
    height: 1250,
    alt: '보호소 조리실 앞에 모여든 강아지들과 방역복을 입고 밥을 준비하는 부원들',
    title: '밥 준비',
  },
  {
    src: '/about/cleaning.webp',
    width: 1000,
    height: 1250,
    alt: '견사 바닥을 밀대로 물청소하는 부원들',
    title: '견사 청소',
  },
  {
    src: '/about/walk.webp',
    width: 1000,
    height: 1248,
    alt: '목줄을 잡고 강아지들을 산책시키는 부원들',
    title: '산책',
  },
];
