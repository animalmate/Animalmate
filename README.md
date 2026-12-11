# Animalmate

대학생 동물 봉사 동아리 **애니멀메이트**의 운영을 돕는 웹 서비스입니다.
네이버 카페는 그대로 쓰고, 그 위에서 반복되는 운영 일을 덜어 줍니다. 
-> https://cafe.naver.com/animalmate2010

- **봉사 공지 예약 발행** — 미리 예약해 둔 공지가 정해진 시각에 카페에 올라갑니다.
- **동아리 챗봇** — 회칙·회비·봉사 일정 같은 질문에 동아리 자료를 근거로 답합니다.
- **신입 모집** — 지원서 접수부터 채점, 면접, 결과 안내까지 한곳에서 진행합니다.
- **캘린더 · 번개 · 가이드북** — 동아리 일정과 소모임 신청, 팀 가이드북을 부원 누구나 봅니다.

- 회원용: https://animalmate.vercel.app
- 모집 공고: https://animalmate.vercel.app/recruit/notice

## 구성

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/architecture-dark.svg">
  <img src="docs/assets/architecture-light.svg" alt="애니멀메이트 서비스 구성도. 브라우저는 Vercel 의 Next.js 앱에 접속하고, 앱은 Supabase Postgres·Gemini·Gmail 을 쓴다. Supabase pg_cron 이 /api/cron/* 을 불러 네이버 카페에 예약 공지를 올린다." width="880">
</picture>

부원의 요청은 Next.js 앱이 처리하고, 예약 발행·결과 메일·일일 점검은 Supabase pg_cron 이 부르는 `/api/cron/*` 이 처리합니다.

## 관리자 방명록

| # | 이름 | GitHub |
|---|---|---|
| 0 | 한채훈 | https://github.com/hanchaehun |
| 1 | 김지혜 | |
