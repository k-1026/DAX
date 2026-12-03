# B 검토용: 디자인1 / 최신 new 기준

## 준비 상태

- 작업 브랜치: `codex/design1-new-review` (로컬 커밋만 생성)
- 기준: `origin/new`의 `1a4b452997172219e0a5b031bbbdd25c449de386` (PR #31 포함). 정리 후 원격 new HEAD를 다시 조회했으며 동일했습니다.
- 작업 폴더: `C:/Users/Green/.codex/worktrees/design1-new-review/_sc`
- push, PR 작성, merge, 배포, 공용 DB의 스키마/데이터 변경은 실행하지 않았습니다.
- 기존 로컬 작업은 `C:/Users/Green/Desktop/k뉴딜/data/_sc`에 보존했습니다.
- 원본 변경 52개 백업: `C:/Users/Green/Desktop/k뉴딜/data/local-backups/design1-before-new-20261202.zip` (환경 파일 제외).

## 디자인 변경

- 상단 로고·6개 메뉴를 왼쪽에, 사용 안내·알림·계정을 오른쪽에 배치. 공유·글자 크기·중복 추천 버튼 제거.
- 지도 위 작은 조건 막대와 아래로 펼쳐지는 필터 패널. 필터 내부 스크롤과 하단 추천 버튼, 적용 후 패널 닫힘.
- PC 지도 영역을 최대화하고 매물 목록 폭 380px 유지. 지도 기본 휠 확대·축소 동작 유지.
- 추천 목록 위에 짧은 AI 분석 요약, 매물 수·주요 지역·월 비용 칩, 상세 내용 펼치기.
- 스튜디오 6개 기능을 한 열로 배치.
- 첫 진입은 일반 로딩, 실제 조건 적용 때만 AI 진행 표시 및 확대된 스피너.
- 사용자별 첫 사용 3단계 안내: 실제 업종 선택 → 추천 버튼 → 지도·매물 결과. 나중에 보기·다시 시작, 주변 어둡게, 점선 강조, 안내창 위치 계산.
- 투명 배경 찍스 캐릭터(기존 버튼 대비 2.5배), 머리 위 말풍선, 드래그·방향키 이동·X 숨기기. 대화 기능은 최신 new 유지.
- 회사소개·공지사항 메뉴는 간단한 안내창이며 게시판/별도 페이지를 새로 구현하지 않았습니다.

## 스코어링 분리

이번 브랜치는 실제 DB에 저장된 점수만 사용합니다. 이전 로컬 미리보기와 숫자가 다르거나 점수가 없을 수 있습니다.

- 제외: 로컬 점수 계산기/preview, 로컬 점수 근거 대체 UI, 로컬 점수 테스트, `DAX_LOCAL_*` 설정, Leaflet/OSM 대체 지도, PC별 Turbopack 경로.
- 보존: new의 검색 RPC, `proto/lib/listing/score.ts`의 `listing_score_detail` 조회와 상세 접근 권한 검사. 점수 재계산 코드는 추가하지 않았습니다.
- 추가 UI 연결: 업종 ID를 검색 → 순위/지도 상세 링크 → 일반 상세/모달까지 전달하고 해당 업종 근거를 자동으로 펼칩니다.
- `proto/lib/scoring/context.ts`는 업종 파라미터 검증과 상세 URL 생성만 합니다. 점수를 계산하거나 DB를 수정하지 않습니다.
- 최신 new의 AI 업종 질문·업종 점수 문구·직접 입력에서 category_id 유지 동작을 보존했습니다.

## DB 및 서버 함수

**origin/new 대비 SQL·migration 추가/변경/삭제 0개입니다. 이번 디자인을 위해 먼저 적용할 새 DB 파일은 없습니다.**

`sentence-search.tsx`는 메인 화면에서만 제외했습니다. 파일 자체와 `sentence-search-actions.ts` 서버 함수는 삭제/수정하지 않았습니다. 찍스(기존 공실이) 직접 입력은 계속 같은 서버 함수를 사용합니다. `gongsil-actions.ts`도 new와 동일합니다.

B 확인: new 자체에 이미 들어 있는 아래 마이그레이션의 시험/실서비스 적용 여부는 별도로 확인해 주세요. 파일이 Git에 있다는 사실로 실제 DB 적용을 단정할 수 없으며, 이번 작업에서 적용하지 않았습니다.

- `proto/supabase/migrations/20261201030405_payment_records.sql`
- `proto/supabase/migrations/20261201120000_browser_alerts.sql`
- `proto/supabase/migrations/20261201143000_browser_alerts_listing.sql`
- `proto/supabase/migrations/20261202020000_listing_score_detail.sql`

스코어링 v1 기존 마이그레이션과 업종/규칙/점수 적재 상태, `listing_score_detail` RPC 실행 권한 및 반환값도 확인해 주세요. 연결된 DB의 공식 점수가 준비되지 않았으면 UI 연결만으로 숫자를 생성하지 않습니다.

## 검증 결과와 한계

- 이관 전 최신 new: 자동 테스트 156/156, production build 성공.
- 이관 후: `npm run lint` 성공, `npm test` 170/170 성공, `npm run build` 성공(TypeScript 및 40개 페이지 생성 포함), `git diff --check` 성공.
- 독립 코드 리뷰: 중요한 오류/회귀 발견 없음.
- 기존 CSS 빌드 오류는 새 worktree의 최신 new 의존성과 표준 설정에서 재현되지 않았습니다. 의존성/lockfile/next.config.ts는 new 그대로입니다.
- 테스트의 DB 검증은 테스트가 만드는 로컬 PGlite에서 실행됐습니다. 공용 Supabase에 migration/재계산을 실행하지 않았습니다.
- 새 주소 `http://localhost:3001/`는 이용 동의 화면으로 이동했습니다. 동의를 대신 제출하지 않았고, 이번 새 브랜치의 로그인 후 PC/모바일 화면 및 지도·순위 동시 갱신을 실브라우저에서 최종 확인하지 못했습니다. 관련 자동 테스트는 통과했습니다.

## B 최종 점검 순서

1. 새 작업 폴더의 proto에서 실행합니다. 기존 3000 포트의 로컬 미리보기와 구분해 3001 포트를 사용합니다.
2. 본인 계정의 동의/로그인 상태로 업종 선택 후 추천받기 → 지도 번호와 순위, 다른 업종/지역 적용 → 상세의 선택 업종·총점·근거를 확인합니다.
3. PC와 모바일에서 사용 안내 1~3단계, 나중에 보기/다시 시작, 안내창 겹침, 필터·목록 스크롤, 찍스 이동/숨기기를 확인합니다.
4. 시험 사이트 검증은 아직 하지 않았습니다. 이후 사용자 승인으로 push할 때 연결된 Vercel 자동 빌드 여부와 환경 변수(Kakao 도메인·키 포함)를 확인합니다. env 값은 문서/커밋에 포함하지 않습니다.
5. new/main 반영 직전 새로 들어온 커밋과 SQL 변경을 다시 확인합니다. 필요 DB 반영은 B가 별도 수행합니다.

```powershell
Set-Location 'C:/Users/Green/.codex/worktrees/design1-new-review/_sc/proto'
npm run dev -- --port 3001
```

현재 해당 주소의 로컬 개발 서버는 실행해 두었습니다. 원격에 브랜치가 없으므로 B의 다른 컴퓨터에서는 아직 조회할 수 없습니다. 로컬 검토용 패치와 bundle을 함께 준비합니다.
