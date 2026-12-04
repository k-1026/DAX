# D:ON (디온) · 대구 공실 AI 추천

![D:ON 서비스 소개: 흩어진 대구 공실을 모아 내 업종에 맞는 자리를 점수와 근거로 찾아 주는 화면](public/readme/don-banner.png)

> 대구에서 가게 자리를 찾는 예비 창업자에게, 흩어진 공실 매물을 한곳에 모아 **내 업종에 맞는 자리를 점수와 근거로 추천**하는 서비스입니다.
> 부동산 앱 이용자 불만(VOC) 513건을 분석해 "매물이 흩어져 있다", "이 자리가 내 업종에 맞는지 모르겠다"는 문제를 기능으로 풀었습니다.

[서비스 사용하기](https://dax-beta-orcin.vercel.app)

## 프로젝트 소개

| 구분 | 내용 |
|---|---|
| **누구를 위한 프로젝트인가요?** | 대구에서 상가 자리를 찾는 예비 창업자·소상공인 |
| **어떤 문제를 해결하나요?** | 공실 매물이 여러 곳에 흩어져 있고, 그 자리가 내 업종에 맞는지 판단할 근거가 없습니다. 대구에는 빈 상가와 창업자가 모두 있지만 서로 만나지 못하고 있습니다. |
| **무엇을 제공하나요?** | 대구 공실 매물(약 3천 곳)을 3일마다 모아 지도·목록으로 보여 주고, 업종 8개(식음료·소매·뷰티·공연문화·사무업무·교육·의료·운동시설)별 적합도를 10개 항목 점수와 근거로 설명합니다. 담기·비교·알림·추천 메일로 후보를 좁히도록 돕습니다. |
| **중요하게 생각한 원칙** | **정확성:** 근사로 맞춘 값은 "추정"으로 표시하고, 화면에서 점수를 다시 계산하지 않습니다. **무료·공공데이터:** 현장조사 없이 공공데이터와 무료 API만 사용합니다. **개인정보 보호:** 비밀 키는 서버에서만 쓰고, AI에 보내는 문장의 개인정보는 가립니다. **정직한 안내:** 매물은 중개사 게시 정보이므로 계약 전 원문·현장 확인을 항상 안내합니다. |

## 주요 기능

| 기능 | 설명 | 구현 방식 |
|---|---|---|
| 첫 화면 소개 | 처음 들어오면 소개 영상과 "D:ON 켜기" 스위치, 업종 카드를 보여 줍니다 | `proxy.ts`에서 첫 방문만 `/intro`로 보내고 세션 쿠키로 기억 |
| 지도·목록·상세 | 조건(업종·지역·월세·보증금·넓이·층)으로 찾고, 지도 순위 핀과 매물 상세를 봅니다 | Next.js App Router, 카카오맵 JavaScript SDK, Supabase 조회 |
| 문장으로 찾기 | "수성구 20평 카페, 월세 200 이하 1층"처럼 문장으로 입력하면 검색 조건으로 바꿉니다 | Google Gemini API. 키가 없으면 규칙 방식으로 동작 |
| 업종별 추천 점수 | 업종마다 0~100점 총점과 비용·공간·입지·업종적합 4개 그룹 10개 항목의 근거를 보여 줍니다 | 스코어링 v3: Python 엔진으로 미리 계산한 점수를 Supabase에 넣고, 화면은 그대로 표시 |
| 담기·비교·스튜디오 | 매물을 목록에 담고 나란히 비교, 임대료 비율 계산기, 현장 체크리스트를 씁니다 | Supabase(로그인 회원별 저장), React 서버·클라이언트 컴포넌트 |
| 공실이(찍스) AI 상담 | 캐릭터 "찍스"가 조건을 물어보고 매물을 찾아 추천 한마디를 붙입니다 | 버튼식 대화 + Gemini 추천 문장 |
| 알림함·추천 메일·브라우저 알림 | 무료 회원은 주 1회 알림함, 구독 회원은 새 매물 메일·브라우저 알림을 받습니다 | Supabase 예약 실행(pg_cron)이 `/api/cron/*` 호출, Gmail SMTP(nodemailer), Web Push(VAPID) |
| 구독 결제 | 요금제를 고르고 결제·해지합니다 (현재 시험 결제) | 토스페이먼츠 시험 모드 |
| 매물 갱신 파이프라인 | 수집 파일을 올리면 품질 검사 → 바뀐 매물 비교 → 확인 신호 → 메일까지 자동으로 진행됩니다 | `scripts/aside-upload.mjs` → `/api/ingest`, 건수 급변 시 관리자 승인 보류 |
| 관리자 화면 | 매물 갱신, 에이전트 실행, 메일 발송, 품질·개선 제안, 가중치 보정안 승인, 사용자, AI 사용량, 구독·결제를 봅니다 | `/admin` 10개 화면, 관리자 권한 검사, 승인·반려 서버 액션 |
| 로그인·동의 | 이메일·카카오·구글 로그인, 필수 동의, 회원 탈퇴 | Supabase Auth, 동의 기록 테이블 |

## 사용 기술 및 자료

- **언어·프레임워크:** TypeScript, Next.js 16 (App Router), React 19, Tailwind CSS 4, Python(스코어링 엔진)
- **데이터·자료 출처:**
  - 매물: 네이버 부동산에 중개사가 올린 대구 상가 매물 (Aside로 3일마다 수집, 약 3,079건 · 2026-12-03 기준)
  - 상권: 소상공인시장진흥공단 상가(상권)정보 (대구, 2026-09)
  - 인구: 행정안전부 행정동별 주민등록 인구 (2026-10)
  - 교통: 국토교통부 전국 버스정류장 위치정보, 도시철도 역사 정보
  - 경계·통계: 행정동·법정동 경계, 통계청 SGIS 집계구
  - 건물: 건축물대장 (없는 경우 같은 용도 건물 점수로 추정하고 화면에 표시)
  - 업종 수요 참고: 2022년 국민생활체육조사
  - 문제 정의: 부동산 앱 이용자 불만(VOC) 513건 분석
- **외부 서비스·API:** Supabase(DB·로그인·예약 실행), 카카오맵 API, Google Gemini API, 토스페이먼츠(시험 모드), Gmail SMTP, Web Push, Vercel(배포)

> 스코어링 엔진의 원본 외부 자료와 계산 코드는 `권혜림` 브랜치의 `data/` 폴더에 있습니다. 이 저장소의 `scripts/scoring-v3/`는 그 엔진을 앱 매물 파일에 돌려 DB에 넣는 연결 도구입니다.

## 실행 방법

### 준비 사항

- Node.js 20.9 이상(Next.js 16 요구 사항), npm
- Supabase 프로젝트 1개 (DB·로그인)
- 카카오 개발자센터 JavaScript 키 (지도)
- (선택) Google AI Studio API 키, 토스페이먼츠 시험 키, Gmail 앱 비밀번호, Web Push VAPID 키
- (선택, 점수 계산 시) Python 3, `pip install numpy openpyxl`

### 설치 및 실행

```bash
# 저장소 복제
git clone https://github.com/k-1026/DAX.git

# 프로젝트 폴더로 이동
cd DAX

# 필요한 패키지 설치
npm install

# 프로젝트 실행 (http://localhost:3000)
npm run dev
```

DB는 `supabase/migrations/`의 SQL 파일을 이름 순서대로 Supabase SQL Editor에서 실행해 만듭니다. 적용 여부는 `supabase/적용확인.sql`로 확인합니다.

예약 실행(상태 점검·추천 메일·주간 알림)은 마이그레이션이 아니라 따로 한 번 등록합니다. 사이트를 배포한 뒤 Supabase 대시보드 → Project Settings → Vault에 `site_url`(배포 주소, 끝에 `/` 없이)과 `cron_secret`(환경 변수 `CRON_SECRET`과 같은 값)을 넣고, `supabase/scheduled/cron_jobs.sql`을 SQL Editor에서 실행합니다.

### 환경 변수 설정

`.env.local.example`을 `.env.local`로 복사한 뒤 필요한 값을 입력합니다. 각 값의 발급 방법은 예시 파일의 주석에 적혀 있습니다.

```text
NEXT_PUBLIC_SUPABASE_URL=Supabase 프로젝트 주소
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=Supabase 공개 키
SUPABASE_SERVICE_ROLE_KEY=Supabase 비밀 키 (서버 전용)
NEXT_PUBLIC_KAKAO_MAP_KEY=카카오맵 JavaScript 키
INGEST_SECRET=매물 올리기 API 인증값 (임의의 긴 문자열)
CRON_SECRET=예약 실행 인증값 (임의의 긴 문자열)
UNSUBSCRIBE_SECRET=수신 거부 링크 서명값
IP_HASH_SECRET=비로그인 IP 해시용 비밀값
NEXT_PUBLIC_SITE_URL=사이트 주소
GMAIL_USER / GMAIL_APP_PASSWORD=메일 발송 계정 (비우면 미리보기만)
MAIL_MODE=test 또는 live (live 전에는 시험 주소로만 발송)
MAIL_TEST_TO / MAIL_FROM / MAIL_CONTACT / MONITOR_ALERT_TO=메일 주소 설정
NEXT_PUBLIC_TOSS_CLIENT_KEY / TOSS_SECRET_KEY=토스페이먼츠 시험 키
GEMINI_API_KEY=Google AI Studio 키 (비우면 규칙 방식)
GEMINI_MODEL / GEMINI_CHECK_MODEL=(선택) 모델 이름
NEXT_PUBLIC_VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY=브라우저 알림 키
SITE_GATE_PASSWORD=(시험 배포에만) 입장 비밀번호
NEXT_PUBLIC_SOCIAL_LOGIN=(선택) off로 두면 카카오·구글 로그인 버튼을 숨기고 이메일 로그인만 사용
INGEST_URL=(선택) 매물 올리기 스크립트가 보낼 주소 (비우면 NEXT_PUBLIC_SITE_URL + /api/ingest)
```

> 비밀번호, API 키 등 비밀 정보는 README나 Git 저장소에 올리지 마세요. `NEXT_PUBLIC_`으로 시작하는 값만 브라우저에 보이며, 비밀 키에는 절대 붙이지 않습니다.

## 폴더 구조

```text
DAX/
├── app/                  # 화면과 서버 기능 (Next.js App Router)
│   ├── page.tsx          # 지도·목록 메인 화면
│   ├── intro/            # 첫 화면 소개
│   ├── listings/         # 매물 상세
│   ├── admin/            # 관리자 화면 10개
│   ├── api/              # 매물 올리기(ingest), 예약 실행(cron), 수신 거부
│   └── ...               # 마이페이지, 담은 매물, 알림함, 요금제, 약관 등
├── lib/                  # 검색·점수·메일·결제·AI·알림 등 공용 로직
├── supabase/             # DB 변경 파일(migrations), 되돌리기(rollback), 예약 실행(scheduled), 적용 확인 SQL
├── scripts/              # 매물 올리기, 스코어링 v3 점수 넣기, 관리자 시험 도구
├── content/              # 관리자 운영 안내 문서
├── public/               # 이미지·영상·로고·알림용 서비스 워커
├── tests/                # 자동 테스트
├── proxy.ts              # 모든 요청 전 실행: 입장 확인·로그인 갱신·첫 방문 소개 화면
├── vercel.json           # 자동 배포할 브랜치 지정 (main, new)
├── .env.local.example    # 환경 변수 예시 (이름만)
└── README.md             # 프로젝트 안내 문서
```

| 폴더·파일 | 내용 |
|---|---|
| `app/` | 화면(페이지·컴포넌트)과 서버 액션, API 경로 |
| `lib/` | 화면과 서버가 함께 쓰는 로직 (검색 조건, 점수 해석, 메일, 결제, Gemini 호출 등) |
| `supabase/` | DB 구조를 바꾸는 SQL 파일 40개와 되돌리기 SQL, 예약 실행 등록 SQL(`scheduled/cron_jobs.sql`) |
| `scripts/` | `aside-upload.mjs`(매물 올리기), `scoring-v3/`(점수 넣기), `admin-sim/`(관리자 화면 시험) |
| `tests/` | `node --test`로 실행하는 자동 테스트 |
| `proxy.ts` | 모든 페이지 요청이 지나가는 진입점 |

## 테스트

```bash
npm test
```

- 테스트 결과: 223개 통과 (2026-12-04, `main` 기준)
- 배포 전 확인: `npx next typegen && npx tsc --noEmit`(타입 검사), `npm run build`(빌드)
  - 새로 받은 폴더에서는 `next typegen`으로 페이지 타입(`PageProps`)을 먼저 만들어야 타입 검사가 통과합니다.

## 브랜치

| 브랜치 | 내용 |
|---|---|
| `main` | 제출·실서비스 브랜치. 앱 코드만 최상위 폴더에 있으며, 머지되면 실서비스(dax-beta-orcin.vercel.app)에 자동 배포 |
| `new` | 팀 작업 기준 브랜치. 앱 코드는 `proto/`, 그 밖에 기획 문서가 있으며 시험 사이트에 자동 배포 |
| `feat/*`, `fix/*` | 기능별 작업 브랜치. PR로 `new`에 합침 (실서비스 급한 수정은 `main`에 바로 합친 적 있음: PR #60) |
| `release/*` | `new`의 변경을 `main` 구조에 맞춰 옮기는 배포용 브랜치. PR로 `main`에 합침 |
| `권혜림` | 스코어링 엔진, 외부 데이터, 가중치 분석 자료 |
| 그 밖의 브랜치 | `chaeeun`·`지해나`·`신은혜`(개인 작업), `발표`(발표 자료), `old-main`·`backup/*`(이전 구조 보관), `claude/*`(AI 도구 작업 기록) |

## 만든 사람

팀 **DAX** (4명)

- **정채은** (조장 · AI·관리자): AI 검색·찍스 상담, 관리자 현황 화면
- **지해나** (데이터·DB): 매물 수집, DB 관리, 점수 반영
- **신은혜** (알림·메일 · 디자인): 알림·메일, 스코어링, 공통 디자인
- **권혜림** (결제·배포 · 디자인): 결제·배포, 스코어링, 메인 디자인

## 참고 및 출처

- [Next.js](https://nextjs.org/docs) — 웹 앱 프레임워크
- [Supabase](https://supabase.com/docs) — DB, 로그인(카카오·구글), 서버 함수
- [Kakao Maps API](https://apis.map.kakao.com/) — 지도, 좌표·주소 변환
- [Google Gemini API](https://ai.google.dev/) — 문장으로 찾기, 리뷰 분류, 추천 한마디
- [토스페이먼츠](https://docs.tosspayments.com/) — 구독 시험 결제
- [공공데이터포털](https://www.data.go.kr/) — 소상공인시장진흥공단 상가(상권)정보, 버스정류장 위치정보, 도시철도 역사 정보, 건축물대장
- [통계청 SGIS](https://sgis.kostat.go.kr/) — 집계구 경계·통계
- [행정안전부 주민등록 인구통계](https://jumin.mois.go.kr/) — 행정동별 인구
- [네이버 부동산](https://land.naver.com/) — 중개사 게시 매물 (원문 확인 링크 제공)
- [Vercel](https://vercel.com/docs) — 배포
- [Supabase Cron](https://supabase.com/docs/guides/cron) — 예약 실행(pg_cron)
