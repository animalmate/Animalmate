# 05. 자산 대장 (ASSET REGISTRY)

> Phase 0 산출물. 모든 인프라 계정·키·비용·갱신일을 한 곳에서 관리한다.
> **이 문서에 실제 비밀번호/토큰/키 값을 적지 않는다** (00 규칙 #4). 값은 비밀번호 금고에 두고,
> 여기에는 "무엇이 어디에 있는지, 누가 소유하는지, 언제 갱신하는지"만 기록한다.
> 운영진 교체 시 이 문서 + 금고를 인수인계한다 (02-TECH-STACK §7).

## 계정 소유 원칙
- 모든 인프라 계정은 **동아리 공용 Gmail** 소유. 개발자 개인 계정 소유 금지.
- GitHub은 **Organization**, 개발자는 멤버(소유권은 조직).
- 복구 이메일/전화번호는 회장단이 관리, 교체 시 로테이션.
- **소유 계정이 맞아도 "로그인 수단"을 따로 본다.** 계정 주인이 공용 Gmail 이어도 개발자 개인
  계정이 로그인 수단으로 함께 걸려 있으면, 비밀번호를 바꿔도 그 문은 닫히지 않는다.
  인수인계 때 **개인 로그인 수단을 지우는 것**까지가 인계다(아래 「로그인 수단」 표).

## 로그인 수단 (2026-07-31 실측 — 인수인계 때 반드시 확인)

계정 소유자와 **별개로** "무엇으로 들어가는가"를 적는다. 넘겨받는 사람이 금고에서 비밀번호를
꺼냈는데 로그인 화면에 그 방법이 없으면 못 들어간다.

| 서비스 | 로그인 수단 | 인수인계 시 조치 |
|---|---|---|
| Vercel | ① `animalmate1@gmail.com`(공용, primary) ② GitHub **`animalmate1`**(공용) | ✅ 해소(2026-08-08). 개인 GitHub `hanchaehun` 을 빼고 공용 계정으로 갈아끼웠다 — Git 연동이 이 연결을 쓰므로 제거가 아니라 교체다 |
| GitHub Org `animalmate` | 공용 계정 **`animalmate1`**(owner) + 개인 `hanchaehun`(owner) | ✅ 이중화(2026-08-08). 개인 계정 제거는 **겨울 인계 때** — 지금 빼면 개발자가 push 를 못 한다 |
| Supabase | `animalmate1@gmail.com`(공용) 단독 | ✅ 해소(2026-08-08). 개인 GitHub 로그인이 걸려 있던 것을 조직 멤버 교체로 정리했다 |
| 네이버(개발자센터·봇) | 공용 네이버 `animalmate1@naver.com` | ✅ 공용 계정 |
| UptimeRobot · Gemini(AI Studio) | 공용 Gmail | ✅ 공용 계정. 단 **Gemini 결제수단은 아직 개인 카드**(아래) |

> **아직 개인에게 묶인 것: Gemini 결제 카드 하나.** 카드가 끊기면 챗봇만 멈춘다(발행·모집·
> 캘린더·로그인은 무관). 동아리 카드로 바꾸되 순서는 **추가 → 청구 확인 → 개인 카드 제거** 다.
> 먼저 빼면 무료 티어로 떨어져 호출 제한에 자주 막힌다.

> **Vercel 은 Hobby(무료)라 멤버 초대가 불가능하다** — 팀 협업 기능은 Pro 전용(개발자 좌석 $20/인·월).
> 그래서 Vercel 인계는 "초대"가 아니라 **계정 로그인 수단 인계**다. 프로젝트 이전은 필요 없다
> (소유가 이미 공용 Gmail 이다 — 2026-07-31 확인).

## 계정 목록
| 서비스 | 용도 | 소유 계정 | 2FA | 비밀번호 위치 | 비용 | 갱신일 | 비고 |
|---|---|---|---|---|---|---|---|
| 공용 Gmail | 루트 계정·복구·알림 수신 | (공용) | 필수 | 금고 | 무료 | — | 복구=회장 개인메일 |
| GitHub Org | 소스 리포 | 공용 Gmail | 필수 | 금고 | 무료 | — | 개발자=멤버 |
| Vercel | 호스팅(Hobby) | 공용 Gmail ✅확인 | 권장 | 금고 | 무료 | — | Cron 사용 금지. **로그인 수단 2개 — 아래 참고** |
| Supabase (운영) | DB/Auth/벡터/스토리지 | 공용 Gmail | 권장 | 금고 | 무료 | — | 7일 미사용 정지 주의 |
| Supabase (테스트) | 통합 테스트 전용 DB `animalmate-test` | 공용 Gmail | 권장 | 금고 | 무료 | — | 운영과 **별개 프로젝트**. 아래 「테스트 DB 운용」 참고 |
| 네이버 개발자센터 | 카페 글쓰기 앱 | 조직/공용 네이버 | 필수 | 금고 | 무료 | — | 앱 소유=조직 계정 |
| 네이버 봇 계정 | 카페 글쓰기 실행 | 공용 네이버 | 필수 | 금고 | 무료 | — | 카페 가입·쓰기권한 필요 |
| LLM 제공사 | 생성+임베딩 | 공용 Gmail | 권장 | 금고 | 선불 크레딧 | 월 | 하드 한도+알림 설정 |
| Gmail SMTP | 이메일 발송(Auth+알림) | 공용 Gmail | 필수 | 금고(앱 비밀번호) | 무료(~500/일) | — | 2FA+앱 비밀번호, Supabase SMTP 연결 |
| GitHub 백업 리포 | DB 백업 보관 | GitHub Org(공용 Gmail) | 필수 | 금고 | 무료 | — | `animalmate-backups` **Private**. 메인 리포는 public 이라 아티팩트로 보관 불가(07-DECISIONS 45) |
| UptimeRobot | keep-alive/감시 | 공용 Gmail | 권장 | 금고 | 무료 | — | 5분 핑 /api/health |
| Sentry | 에러 모니터링 | 공용 Gmail | 권장 | 금고 | 무료 | — | 알림=공용 메일 |
| 도메인 | 서비스 주소 | 공용 Gmail | 권장 | 금고 | 연 ~2만원 | 매년 | 자동갱신 확인 |

> **스코프 피벗(2026-07-23) 자산 영향**: 신규 외부 계정 불필요. F8 총무 영수증은 기존 Supabase
> Storage의 **비공개 버킷**에 저장(공개 금지). F9 신입 지원자 PII 는 옛 계획이 "이름+전화번호 해시만
> 저장, 원문 미저장"이었으나 **개정됐다(2026-07-25, 07-DECISIONS 24)**: 서류·면접 심사를 사이트에서
> 직접 수행하므로 지원서 항목을 **원문 저장**한다(주소만 역명으로 축소). 열람=운영진 이상, 결정·내려받기=회장단, 모집 종료 시 기수 단위
> 완전 삭제로 보관을 제한한다. 모집 공고 포스터는 Storage **공개** 버킷 `recruit-notice` 를 쓴다.
> 카톡/오픈채팅 관련 자산 항목 없음(시스템 미관여).

### Storage 버킷

| 버킷 | 공개 | 담는 것 | 만들어야 하나 |
|---|---|---|---|
| `recruit-notice` | **공개** | 모집 공고 포스터(지원자 누구나 봐야 한다) | 생성 완료 |
| `team-guidebooks` | **비공개** | 팀 가이드북 PDF + 전체 부원 가이드북(`club/` 아래). 회원 전용 자료 | 생성 완료(2026-08-28 확인) |

**`team-guidebooks` 는 반드시 비공개로 만든다.** 공개 버킷이면 주소를 아는 사람은 누구나 받아 간다 —
주소는 공유되고 새어 나가므로 "안 알려주면 된다"는 방어가 아니다. 비공개라 앱이 화면을 열 때마다
30분짜리 서명 URL 을 새로 발급한다(`src/storage/guidebooks.ts`).

만드는 법: Supabase 대시보드 > Storage > New bucket > 이름 `team-guidebooks`,
**Public bucket 체크 해제**. 버킷 설정은 **파일 형식 `application/pdf` 만, 크기 상한 52428800 바이트(50MB)** 다
(2026-12-11 설정 — 결정 192. PDF 가 아닌 파일은 업로드 단계에서 `415 invalid_mime_type` 으로 거절된다).
크기 상한은 무료 플랜 전역값(50MB)·앱의 상한(`MAX_GUIDEBOOK_BYTES` = 50×1024×1024)과 **같은 값**이어야 한다 —
더 작은 값을 넣으면 앱은 통과시키는데 업로드가 413 으로 잘려 "파일을 올리지 못했습니다"만 뜬다(화면이 이유를 설명할 수 없는 자리다).
SQL 로 바꿀 때: `update storage.buckets set allowed_mime_types = array['application/pdf'], file_size_limit = 52428800 where id = 'team-guidebooks';`

> 실측(2026-09-03): 49MB PUT → 200, 55MB PUT → **413 `EntityTooLarge`**. 유료로 올려도 Gemini 의
> PDF 상한(50MB)이 그대로라 50MB 가 끝이다.

**없으면 가이드북 업로드가 서명 URL 발급 단계에서 실패한다**(화면에 "업로드를 시작하지 못했습니다").

## 시크릿/키 인벤토리 (값 아님 — 위치·로테이션만)
| 키 이름 | 용도 | 저장 위치 | 로테이션 주기 | 비고 |
|---|---|---|---|---|
| SUPABASE_SERVICE_ROLE_KEY | Storage 호출(가이드북·공고 포스터). DB 접근은 이 키가 아니라 `DATABASE_URL` 이다 | Vercel 환경변수 + 금고 | 운영진 교체 시 | 서버 전용. **값은 새 형식 `sb_secret_…`**(2026-12-01 전환, 결정 185). 변수 이름만 옛 이름이다 |
| SUPABASE_ANON_KEY | RLS 거부 증명 테스트(앱은 안 쓴다) | GitHub Actions 시크릿 + 로컬 `.env` | — | **값은 새 형식 `sb_publishable_…`**. 공개돼도 되는 키지만 관례대로 시크릿에 둔다 |
| GEMINI_API_KEY | Gemini 생성+임베딩 호출 | Vercel 환경변수 + 금고 | 운영진 교체 시 | 한도 설정 |
| NAVER_CLIENT_ID/SECRET | 카페 앱 | Vercel 환경변수 + 금고 | 운영진 교체 시 | |
| TOKEN_ENCRYPTION_KEY | refresh token 암호화 | Vercel 환경변수 + 금고 | 신중히(재암호화 필요) | |
| CRON_SECRET | pg_cron→API 인증 | Supabase + Vercel + 금고 | 운영진 교체 시 | 양쪽 일치 |
| BACKUP_ENCRYPTION_KEY | 백업 암호화(GPG 대칭) | GitHub Actions 시크릿 + 금고 | 신중히 | **잃으면 모든 백업이 열리지 않는다.** `.env`·Vercel 에 넣지 말 것(앱 런타임 변수 아님) |
| BACKUP_REPO_TOKEN | 백업 리포 push | GitHub Actions 시크릿 + 금고 | 지금 토큰은 **만료 없음**(2026-12-01 확인) | fine-grained PAT, 대상 `animalmate-backups` 한정, Contents read/write + Metadata read. 백업 잡이 **매번 만료일을 읽어 로그에 찍고**, 만료일이 있는 토큰으로 바꾸면 30일 전부터 이슈를 만든다(결정 184). 새로 발급할 때 만료를 걸었다면 그 이슈를 무시하지 말 것 |
| DIRECT_URL (Actions) | pg_dump 접속 + RLS 증명 | GitHub Actions 시크릿 + 금고 | DB 비밀번호 변경 시 | 세션 풀러(5432). 트랜잭션 풀러(6543)로는 pg_dump 불가 |
| TEST_DATABASE_URL | 통합 테스트 대상 DB | `.env` + GitHub Actions 시크릿 + 금고 | 테스트 프로젝트 비밀번호 변경 시 | **운영이 아닌** `animalmate-test` 프로젝트. 운영 값을 넣으면 테스트가 하드 실패한다 |
| TEST_DATABASE_URL · GEMINI_API_KEY (Dependabot) | Dependabot 보안 업데이트 PR 의 CI | GitHub **Dependabot 시크릿**(Actions 시크릿과 별도 저장소) | 위 두 값이 바뀔 때 함께 | Dependabot 이 띄운 워크플로는 Actions 시크릿을 받지 못한다. 없거나 죽으면 PR 의 `test` 잡이 실패해 자동 병합이 멈춘다(07-DECISIONS 190) |

**백업 실패 알림에는 시크릿이 필요 없다.** 실패하면 `backup.yml` 의 `alert` 잡이 `GITHUB_TOKEN`
(워크플로가 자동으로 받는 토큰, `issues: write`)으로 이 리포에 이슈를 만들고 담당자에게 배정한다.
배정 알림은 리포 워치 설정과 무관하게 반드시 가므로 "실패했는데 아무도 몰랐다"가 나오지 않는다.
담당자는 리포 변수 `ALERT_ASSIGNEE` 로 바꾼다(미설정 시 `hanchaehun`) — 인수인계 때 여기만 고치면 된다.

> **`BACKUP_ENCRYPTION_KEY` 교체하지 않기로 결정(2026-10-17, 결정 170).** 2026-07-28 복원 리허설 중
> 대화에 노출된 적은 있으나, 백업 보관소(`animalmate-backups`) 자체가 비공개 리포이고 키를 교체하면
> 과거 백업과 이후 백업의 키가 이원화되어 장기 운영·복원 시 혼선이 커지므로 현 키를 유지한다.

Actions 에 `SMTP_*` 를 **넣지 않는다.** 메일 자격증명을 Actions 에 두면 잡이 실메일을 보낼 수
있게 되는데, 이 프로젝트는 테스트 경로에서 메일이 새어 나간 사고를 이미 겪었고 그 뒤로
"테스트 환경에서는 항상 dry"를 원칙으로 지켜 왔다. 백업 알림 하나 때문에 그 원칙에 구멍을 내지 않는다.

## 테스트 DB 운용 (`animalmate-test`)

통합 테스트 전용 Supabase 프로젝트다. **운영과 완전히 별개 프로젝트**이고, 접속 문자열은
`TEST_DATABASE_URL`(로컬 `.env` + GitHub Actions 시크릿)에만 둔다.

**왜 만들었나.** 예전에는 통합 테스트 24개 파일이 `DIRECT_URL ?? DATABASE_URL` 을 집었다.
`.env` 가 있는 머신에서 `npm run test:rls` 를 치면 곧바로 운영 DB 였고, 이 테스트들은 읽기만
하지 않는다 — 회원·지원자·예약 행을 만들고 지운다. 규약(`@example.invalid` + 멱등 cleanup)으로
버텨 왔지만 그건 사람이 규약을 지킬 때만 성립하는 안전이었다. 실제로 한 번은 정리 코드가
`join_codes` 를 전부 지워 동아리의 실제 활성 가입코드가 삭제된 적이 있다.

| 항목 | 내용 |
|---|---|
| 스키마 맞추기 | `npm run db:migrate:test` — 운영과 **같은 마이그레이션**을 적용한다 |
| 테스트 실행 | `npm run test:integration` (28파일 / 271케이스, **약 16분** — 2026-09-28 실측) |
| 가드 | `test/db-url.ts` — 값이 없거나 운영 ref 를 가리키면 **skip 이 아니라 하드 실패** |
| 정지 방지 | `.github/workflows/keepalive-test-db.yml` — 3일마다 `npm run db:ping:test` |
| 운영과의 구분 | **프로젝트 ref 로만 구분된다.** 호스트도 DB 이름도 운영과 완전히 같다 |
| 넣지 말 것 | 실데이터·PII. 복원 리허설 중에만 예외이고, 끝나면 전량 삭제한다(아래 6단계) |

**16분은 정상이다.** 2026-09-06·09-28 두 런이 16분 15초·16분 33초로 같았다(둘 다 통과).
예전에 적혀 있던 "21파일 / 136케이스, 약 45초" 는 파일이 절반이던 시절의 숫자다.
그리고 **시간이 짧아진 것을 빨라졌다고 읽지 말 것** — 시크릿이 빠지면 `describe.skip` 으로
조용히 줄어들면서 초록이 된다. 판별은 항상 **케이스 개수**로 한다(`271 passed`, skip 0).

> **7일 미사용 시 일시정지된다** — 무료 티어 규칙은 운영 프로젝트와 같다. 운영은 UptimeRobot
> 5분 핑이 깨워 두지만, 테스트 DB 에는 `keepalive-test-db.yml` 이 **3일마다** select 하나를
> 던지는 것이 전부다(2026-09-28 추가). 그 전까지는 아무 장치가 없어 개발이 뜸하면 정지됐다 —
> 2026-09-18 CI 가 실제로 그렇게 죽었고 열흘 동안 아무도 몰랐다.
>
> **깨우는 법**: Supabase 대시보드에서 프로젝트를 열고 `Restore project` / `Resume` 를 누른다
> (1~2분). **유지 잡은 정지를 막을 뿐 깨우지는 못한다** — API 로는 안 되고 사람이 눌러야 한다.
> 정지된 상태에서 테스트를 돌리면 연결 실패로 CI 가 빨갛게 뜬다 — 코드 문제가 아니라
> 정지가 원인일 수 있으니 **CI 가 DB 연결 오류로 죽으면 대시보드부터 확인할 것.**
> 판별 신호는 `tenant/user postgres.<ref> not found` 다(DNS 실패가 아니다 — 풀러가 살아서
> "그런 테넌트를 모른다"고 답하는 것이다). 깨운 뒤 `npm run db:ping:test` 로 확인한다.
> 테스트 DB 는 언제든 버리고 다시 만들어도 된다 — `npm run db:reset:test` 한 줄로 복구된다.

## 백업·복원

> **복원은 개발자 작업이다.** 회장단 가이드에 넣지 않는다.
> Supabase 무료 티어에는 자동 백업이 없다 — 아래 잡이 **유일한 안전망**이다.

### 백업이 도는 방식

| 항목 | 값 |
|---|---|
| 워크플로 | `.github/workflows/backup.yml` (이름: 백업) |
| 주기 | 매주 일요일 18:00 UTC(= 월 03:00 KST) + **매월 1일** 18:00 UTC |
| 방식 | `pg_dump` → `gzip` → `gpg` 대칭 암호화(AES256) → 비공개 리포 `animalmate-backups` 의 `dumps/` 에 커밋 |
| 범위 | **`public` + `drizzle` 스키마만** (+ `vector` 확장). Supabase 관리 스키마는 담지 않는다 — 아래 참고 |
| 파일명 | `backup-YYYY-MM-DD.sql.gz.gpg` (UTC 날짜) |
| 보존 | 최근 8주 전부 + **매월 1일자는 6개월**. 초과분은 잡이 자동 삭제 |
| 실패 시 | 이 리포에 **이슈 자동 생성 + 담당자 배정**(메일 아님 — 위 「백업 실패 알림」 참고) |

- 평문 `.sql` 은 **디스크에 닿지 않는다** — 덤프·압축·암호화가 한 파이프라인이다.
- 암호는 명령행 인자가 아니라 파일 디스크립터로 넘긴다(프로세스 목록에 노출 금지).
- 푸시 전에 **복호화가 되는지 확인**한다. 열리지 않는 파일을 6개월 쌓지 않기 위해서다.
- 월간 잡을 따로 둔 이유: 주간 잡만으로는 1일에 걸리는 일이 드물어 월간 보존 규칙이 사실상 죽는다.

> **왜 `public` + `drizzle` 만 담는가 (2026-07-28 변경).** 그 전에는 DB 전체를 떴는데, 그러면
> Supabase 가 관리하는 `auth`·`storage`·`realtime` 스키마까지 들어간다. 복원 대상 Supabase
> 프로젝트에는 그것들이 **이미 있으므로** 복원이 `ERROR: schema "auth" already exists` 로
> 첫 줄에서 죽는다. 리허설에서 실제로 겪었다 — **그때까지의 백업은 "열리기는 하는데 되돌릴 수는
> 없는" 상태였다.** 빠지는 것들은 잃어도 되는 것이거나 있어도 소용이 없다:
> `auth`(세션이 커스텀 JWT 라 Supabase Auth 미사용), `storage`(파일 실체가 덤프에 없어 메타데이터만
> 되살려도 가리킬 파일이 없다), `realtime`(미사용).
> 범위를 좁히면 `CREATE EXTENSION` 이 빠져 `vector(768)` 에서 깨지므로 `--extension=vector` 를 함께 준다.

### 복원 리허설 (분기 1회 권장 — 백업은 복원해 본 적 있을 때만 백업이다)

준비물: `git`, `gpg`, Node 22+, (3단계부터) `psql` 17 클라이언트와 `TEST_DATABASE_URL`.

> **1~2단계는 DB 가 전혀 필요 없다.** 백업이 열리는지, 안에 무엇이 들었는지, **RLS 구문이 있는지**
> 까지 여기서 다 나온다. `psql` 이 없어도 최소 리허설은 지금 당장 할 수 있다.

> ⚠ **셸마다 되는 방법이 다르다.** 두 가지 제약이 겹친다.
> - `gpg` 는 **PowerShell PATH 에 없다**(Git for Windows 안에만 있다).
> - **Git Bash 는 Node 에 진짜 콘솔을 주지 않는다** — 스크립트가 키를 물어봐도 입력을 못 받는다.
>
> 그래서 셸에 맞는 명령을 골라 쓴다(아래 1단계).

**1단계 — 최신 백업을 받아 내용만 확인한다 (DB 불필요, 여기까지가 최소 리허설)**

**Git Bash 라면** — `read -s` 로 키를 감춰 읽어 그 명령에만 넘긴다:

```bash
read -s -p "키: " K && BACKUP_ENCRYPTION_KEY="$K" node scripts/restore-backup.mjs; unset K
```

**PowerShell 이라면** — gpg 경로를 먼저 넓히면 스크립트가 직접 물어본다:

```powershell
$env:PATH = "C:\Program Files\Git\usr\bin;$env:PATH"
node scripts/restore-backup.mjs
```

**어느 쪽도 안 되면** — 키를 파일에 두고 넘긴 뒤 그 파일을 지운다:

```bash
node scripts/restore-backup.mjs --key-file ./key.txt && rm key.txt
```

> **키를 명령줄에 그대로 붙여넣지 않는다.** `BACKUP_ENCRYPTION_KEY=실제값 node …` 로 주면 그 값이
> 셸 기록 파일(PowerShell `ConsoleHost_history.txt`, bash `.bash_history`)에 **평문으로 남는다.**
> 백업 전체를 여는 열쇠라 그렇게 두면 안 된다. 위 세 방법은 모두 기록에 값을 남기지 않는다.

이 명령은 백업 리포에서 최신 파일을 받아 복호화하고 **테이블 수와 테이블별 행 수만 출력**한다.
DB 는 전혀 건드리지 않는다. 확인할 것:

- `✔ 복호화 성공` 이 나오는가 (안 나오면 열쇠가 틀렸거나 파일이 깨졌다 — **즉시 조치 대상**)
- `public 테이블` 수가 현재 스키마와 맞는가 (0020 적용 전 29개 / 적용 후 27개)
- `RLS 활성화 구문` 이 테이블 수만큼 있는가 — 0 이면 복원본이 **기본 거부가 아니다**(규칙 #8)
- `users`, `recruit_applicants` 등 실제 데이터가 있어야 할 테이블의 행 수가 0 이 아닌가

> `그 밖의 스키마` 줄에는 이제 `drizzle`(마이그레이션 기록) 하나만 나와야 한다. 거기에
> `auth`·`storage`·`realtime` 이 보이면 **2026-07-28 이전의 옛 형식 백업**이다 — 그건 다른 Supabase
> 프로젝트에 복원되지 않는다(범위 축소 이유는 위 참고).

**2단계 — 덤프 원문을 눈으로 본다 (선택)**

```bash
read -s -p "키: " K && BACKUP_ENCRYPTION_KEY="$K" node scripts/restore-backup.mjs --keep ./check.sql; unset K
```

`check.sql` 은 **평문 개인정보**다. 확인이 끝나면 반드시 지운다: `rm check.sql`

> ⚠ **리허설 중에는 CI 가 깨진다.** 3~6단계는 테스트 DB 의 스키마를 통째로 갈아엎는데,
> CI 의 통합 테스트도 **같은 DB** 를 쓴다. 그동안 푸시하면 `relation "users" does not exist` 로
> 실패한다(2026-07-28 에 실제로 두 번 깨졌다). 리허설은 푸시하지 않는 동안 하고, 끝나면
> `npm run db:reset:test` 로 되돌린 뒤 CI 를 다시 돌린다.

**3단계 — 복원 대상은 테스트 프로젝트다 (`TEST_DATABASE_URL`)**

로컬 Postgres 를 세우지 않는다. **통합 테스트용 Supabase 프로젝트(`animalmate-test`)를 그대로 쓴다** —
어차피 유지하는 DB 이고, 스키마가 운영과 같은 마이그레이션으로 맞춰져 있어 비교가 정확하다.

> ⚠ **이 단계부터 테스트 DB 에 운영 PII 가 들어간다**(지원자 실명·전화·자기소개서). 6단계에서
> 전량 지우는 데까지가 리허설이다. 그 전에는 테스트 프로젝트의 anon key 를 아무 데도 노출하지 않는다.

덤프가 `CREATE SCHEMA public` 부터 시작하므로, 비우되 **다시 만들지 않는다**(덤프가 만든다).
`drizzle`(마이그레이션 기록) 스키마도 함께 지운다:

```bash
psql "$TEST_DATABASE_URL" -c "drop schema if exists public cascade; drop schema if exists drizzle cascade;"
```

> Supabase 가 관리하는 `auth`·`storage`·`realtime` 은 **건드리지 않는다.** 지우면 프로젝트가
> 망가진다. 백업도 2026-07-28부터 그 스키마들을 담지 않는다(아래 참고).

**4단계 — 테스트 DB 에 복원한다**

```bash
read -s -p "키: " K && BACKUP_ENCRYPTION_KEY="$K" node scripts/restore-backup.mjs \
  --to "$TEST_DATABASE_URL" --confirm; unset K
```

`--confirm` 이 없으면 대상만 확인하고 적용하지 않는다(사고 방지). 대상이 `.env` 의 운영 DB 와
같으면 경고 후 10초 기다린다 — 그때 Ctrl+C 로 멈출 수 있다. 판정은 **프로젝트 ref** 로 한다.
호스트로 비교하면 안 된다 — 운영과 테스트는 호스트도 DB 이름도 같다.

**5단계 — 복원 결과를 검증한다**

```bash
psql "$TEST_DATABASE_URL" -c "select count(*) as 테이블수 from pg_tables where schemaname='public';"
psql "$TEST_DATABASE_URL" -c "select count(*) as rls켜진테이블 from pg_tables where schemaname='public' and rowsecurity;"
psql "$TEST_DATABASE_URL" -c "select relname, n_live_tup from pg_stat_user_tables order by n_live_tup desc limit 10;"
```

테이블 수가 스키마와 맞고 주요 테이블에 행이 있으면 데이터 복원은 성공이다.
**그다음이 진짜 확인할 것 — `rls켜진테이블` 이 테이블 수와 같은가.** 다르면 복원본은 기본 거부가
아니다(규칙 #8).

> ✅ **덤프에 RLS 는 포함된다 — 2026-07-28 확인.** (예전에 이 문서는 "포함되지 않을 수 있다"고
> 적고 있었는데 사실이 아니었다.) `backup-2026-07-28` 을 뜯어 보니 `ALTER TABLE … ENABLE ROW
> LEVEL SECURITY` 가 **public 29개 테이블 전부**에 있었고, `CREATE POLICY` 는 **0개**였다 —
> 정확히 "RLS 켬 + 정책 미부여 = 기본 거부" 그대로다. 즉 **백업만으로 RLS 까지 되살아난다.**
> (시스템 스키마 포함 총 54개: auth 16 / public 29 / storage 8 / realtime 1.
> 1단계가 출력하는 숫자는 이 총합이라, public 이 다 덮였는지는 이 5단계에서 확인한다.)
>
> 그래도 **매번 확인한다.** `pg_dump` 옵션이나 Supabase 쪽 사정이 바뀌면 조용히 달라질 수 있고,
> 그때 복원본은 전 테이블이 뚫린 상태가 된다. 만약 0 이 나오면, 복원 직후 곧바로
> `npm run db:migrate:test`(운영이면 `db:migrate`)로 RLS 를 세우고 증명하기 전까지 그 DB 를
> 아무에게도 노출하지 않는다.

**6단계 — 뒷정리 (운영 PII 를 테스트 DB 에 남기지 않는다)**

복원한 실데이터를 지우고 테스트 DB 를 원래대로(빈 스키마 + 마이그레이션) 되돌린다. **한 줄이다:**

```bash
npm run db:reset:test
```

> **`db:migrate:test` 로는 안 된다.** `drop schema public cascade` 는 테이블만 지우고 마이그레이션
> **기록(`drizzle` 스키마)은 남긴다.** 그러면 migrate 가 "전부 적용됨"으로 보고 아무것도 하지 않은 채
> 통과하고, 테스트만 `relation "users" does not exist` 로 죽는다 — 원인을 짐작하기 어려운 실패다.
> `db:reset:test` 는 둘을 함께 지우고 다시 만든다. 어긋난 상태에서 부를 수 있는 유일한 복구 명령이다.
> (마이그레이션 0000 은 `CREATE SCHEMA public` 을 하지 않으므로 빈 public 을 먼저 만들어 줘야 하는데,
> 그것도 스크립트가 한다. 운영을 가리키면 하드 실패한다.)

되돌아왔는지 확인한다 — 테이블 수가 스키마와 같고, 모든 테이블의 행이 0 이어야 한다:

```bash
psql "$TEST_DATABASE_URL" -c "select coalesce(sum(n_live_tup),0) as 총행수 from pg_stat_user_tables;"
psql "$TEST_DATABASE_URL" -c "select count(*) as 지원자잔류 from recruit_applicants;"   -- 0 이어야 한다
```

리허설 날짜와 결과를 아래 표에 남긴다.

### 진짜 장애가 나서 운영 DB 를 되돌려야 할 때

1. **먼저 멈춘다.** Supabase 에서 앱을 부르는 pg_cron 잡 셋(`publish-worker`·`result-mails`·`draft-generate`)을 `cron.unschedule` 하거나 Vercel 배포를 잠근다.
   발행 워커가 도는 중에 DB 를 되돌리면 같은 공지가 카페에 다시 나갈 수 있고, 카페는 삭제 API 가 없다.
2. 1단계로 백업 내용을 확인한다(어느 시점 데이터인지).
3. `--to <운영 DIRECT_URL> --confirm` 으로 적용한다. 운영 DB 경고가 뜨고 10초를 기다린다.
4. `/api/health` 가 `{ok:true,db:"up"}` 인지 확인하고, 크론을 다시 켠다.
5. 되돌린 시점 이후의 데이터는 사라진다 — 회장단에게 무엇이 사라졌는지 알린다.

### 실행 기록

| 날짜 | 종류 | 결과 | 비고 |
|---|---|---|---|
| 2026-07-28 | **첫 백업**(수동 실행) | ✅ 성공 | `backup-2026-07-28.sql.gz.gpg` **601,809 bytes**. 커밋 `c2a7344`. 파일 형식 확인: `PGP symmetric key encrypted data - AES with 256-bit key, salted & iterated, SHA512`. 잡 전체 119초(덤프·암호화 72초) |
| 2026-07-28 | **복원 리허설 1단계**(내용 확인) | ✅ 성공 | 금고 키로 복호화 성공. 압축 해제 **5.28 MB**, public 테이블 **29개**(당시 스키마와 일치), Supabase 시스템 스키마 4개 별도. 주요 행 수: `audit_logs` 8,174 / `recruit_applicants` 50 / `users` 10 / `memberships` 8. **백업이 실제로 열리고 내용이 온전함을 확인** |
| 2026-07-28 | **복원 리허설 3~6단계**(테스트 DB 적용) | ✅ 성공 — **단, 결함 3건을 잡았다** | 아래 참고. 최종 상태: 복원본 public **29테이블 / RLS 29개 전부 켜짐 / 정책 0개**, pgvector 복원, `doc_chunks` 임베딩 2건 살아남(vector 타입 복원 확인). 뒷정리 후 운영 PII 잔류 **0** |
| 2026-07-28 | 새 형식 백업(범위 축소 후) | ✅ 성공 | **461,070 bytes**(기존 601,809 → 시스템 스키마 제외로 축소). 압축 해제 2.76 MB. 커밋 `6adcd7b`. public 29 / RLS 29 / `drizzle` 1 |
| ⬜ | 다음 리허설 | — | **분기 1회 권장.** 다음 예정: 2026-10 |

> **3~6단계에서 잡은 결함 3건.** 1단계(복호화 확인)만으로는 전부 보이지 않았다 —
> "파일이 열린다"와 "복원된다"는 다른 문제다.
>
> 1. **복원이 아예 안 됐다.** 덤프가 DB 전체라 Supabase 관리 스키마(`auth`·`storage`·`realtime`)가
>    들어 있었고, 대상 프로젝트에는 그것들이 이미 있어 `ERROR: schema "auth" already exists` 로
>    첫 줄에서 중단됐다. → 덤프 범위를 `public`+`drizzle`(+`vector` 확장)로 좁혔다.
> 2. **백업이 두 번째 실행부터 매주 실패할 상태였다.** 리포 준비 단계가 `ls-remote ... > /dev/null 2>&1`
>    로 "main 이 없다"와 "명령이 실패했다"를 구분하지 못해, 기존 백업이 있는데도 빈 히스토리를
>    새로 만들고 push 가 거부됐다. 첫 백업은 진짜 빈 리포였으므로 이 경로는 이날 처음 실행됐다.
>    → 클론을 먼저 시도하고 실패 사유로 판단한다. 접근 실패는 하드 실패(빈 히스토리를 만들지 않는다).
> 3. **복원 실패 시 원인이 화면에서 사라졌다.** psql 이 먼저 죽으면 남은 덤프가 닫힌 stdin 으로 흘러
>    EPIPE 가 나고, Node 스택 20줄이 진짜 원인인 `ERROR:` 줄을 밀어냈다. → EPIPE 를 잡고 파생 실패를
>    원인처럼 보고하지 않는다.
>
> 부수 발견: 리허설이 테스트 DB 를 갈아엎는 동안 **CI 가 같은 DB 를 써서 두 번 깨졌다.**
> 그리고 `db:migrate:test` 는 이 상태를 자가 복구하지 못한다(기록만 남아 no-op). → `db:reset:test` 신설.

> 첫 실행까지 두 번 실패했다. 같은 함정에 다시 빠지지 않도록 남긴다.
> 1. **빈 백업 리포에서 `actions/checkout` 이 죽는다** — 커밋이 없는 리포에는 `refs/heads/main`
>    자체가 없다(`couldn't find remote ref`). 지금은 `git ls-remote` 로 main 존재를 확인한 뒤
>    클론하거나 새로 init 한다.
> 2. **`/usr/bin/pg_dump` 는 pg_wrapper 라 16 을 골라 준다** — 러너에 postgresql-16 서버
>    클러스터가 있어서, client-17 을 설치해도 래퍼가 16 을 쓴다(`server version: 17.6;
>    pg_dump version: 16.14`). 지금은 `/usr/lib/postgresql/17/bin/pg_dump` 절대 경로를 쓰고,
>    없으면 즉시 실패시킨다.

## 네이버 카페 API 검증 기록 (Phase 0 GO/NO-GO)
| 항목 | 결과 | 날짜 | 비고 |
|---|---|---|---|
| refresh token 갱신 | ✅ 검증 | 2026-07-23 | verify 실행 시 refresh→access 갱신 성공 |
| 글쓰기 — 텍스트 | ✅ 검증 | 2026-07-23 | 글 URL: https://cafe.naver.com/animalmate2010/32987 (수동 삭제) |
| 글쓰기 — 이미지 1장 | ✅ 검증 | 2026-07-23 | 글 URL: https://cafe.naver.com/animalmate2010/32988 (수동 삭제) |
| 글쓰기 — 이미지 2장 | ✅ 검증 | 2026-07-23 | 글 URL: https://cafe.naver.com/animalmate2010/32989 (수동 삭제) |
| 일일 호출 한도 | ⬜ 미기록 | | 콘솔 수치: |
| **GO / NO-GO 결정** | ✅ **GO** | 2026-07-23 | 3/3 성공. 테스트 게시판 menuid 68(30기 자기소개). 연속 게시 방지(code 999)는 케이스 간 20초 지연으로 회피 — 실운영 발행 워커도 건별 간격 필요 |

## 게시판 레지스트리 (boards 초기 데이터 원본)
> 카페 전체 게시판의 menuid를 수집해 여기에 정리 → 마이그레이션/시드로 옮긴다.

> menuid 수집: 2026-07-23, 카페 animalmate2010 (clubid 29850342).
> **중요:** menuid 68(30기 자기소개)은 전체 공개 게시판이라 봇 글쓰기 성공. 반면 menuid 12(4팀 봉사공지)는
> `AP003 카페스탭 등급 필요`로 거부됨(2026-07-23 검증). **실제 봉사/공지 게시판은 대부분 카페스탭 전용일
> 가능성이 높음** → 실운영하려면 카페 매니저가 봇 계정을 **카페스탭으로 임명**해야 함(회장단 미팅 안건).
>
> ✅ **2026-07-24 해소: 봇 계정 카페스탭 임명 완료 + Vercel `NAVER_PUBLISH_DRY_RUN=false` 전환.**
> 이제 예약이 실제 카페에 게시된다. 아래 표의 `봇 쓰기` 열은 게시판별 실제 성공 여부로 갱신할 것
> (예약은 `bot_can_write=true` 인 게시판에만 만들 수 있다 — 게시판 게이트, 07-DECISIONS 참고).

| menuid | 게시판 이름 | 용도 | 봇 쓰기(bot_can_write) | 활성 |
|---|---|---|---|---|
| 68 | 30기 자기소개 | **테스트 전용**(실발행 안 함) | ✅ 검증됨 | ✅ |
| 14 | 공지사항 | 전체 공지 | ⬜ 미검증 | ✅ |
| 53 | 동아리 소개 | 소개 | ⬜ 미검증 | ✅ |
| 17 | 동아리 회칙 | 회칙 | ⬜ 미검증 | ✅ |
| 50 | 입양 홍보 게시판 | 입양 홍보 | ⬜ 미검증 | ✅ |
| 9 | 1팀 봉사 공지 | 팀 봉사 공지 | ⬜ 미검증 | ✅ |
| 10 | 2팀 봉사 공지 | 팀 봉사 공지 | ⬜ 미검증 | ✅ |
| 11 | 3팀 봉사 공지 | 팀 봉사 공지 | ⬜ 미검증 | ✅ |
| 12 | 4팀 봉사 공지 | 팀 봉사 공지 | ❌ 스탭 등급 필요(검증됨) | ✅ |
| 61 | 5팀 봉사 공지 | 팀 봉사 공지 | ⬜ 미검증 | ✅ |
| 33 | 1팀 외부봉사자 공지 | 외부봉사자 공지 | ⬜ 미검증 | ✅ |
| 34 | 2팀 외부봉사자 공지 | 외부봉사자 공지 | ⬜ 미검증 | ✅ |
| 35 | 3팀 외부봉사자 공지 | 외부봉사자 공지 | ⬜ 미검증 | ✅ |
| 36 | 4팀 외부봉사자 공지 | 외부봉사자 공지 | ⬜ 미검증 | ✅ |
| 62 | 5팀 외부봉사자 공지 | 외부봉사자 공지 | ⬜ 미검증 | ✅ |
| 15 | 총무 결산 | 회계 결산 | ⬜ 미검증 | ✅ |
| 66 | 영구회원 신청 | 영구회원 신청 | ⬜ 미검증 | ✅ |
| 65 | 영구회원 활동 신청 | 영구회원 활동 신청 | ⬜ 미검증 | ✅ |
| 70 | 번개 게시판 | 번개 모임 | ⬜ 미검증 | ✅ |
