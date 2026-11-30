# Aside 매물 수집 → 올리기 안내

> 담당: **B(데이터·DB 관리자)**, B가 없으면 짝꿍 **D**.
> Aside에서 받은 매물을 우리 서비스 DB에 넣는 방법이에요. 받는 쪽은 이미 있어요(`proto/app/api/ingest/route.ts`).
> 우선순위 1번(꼭 해야 함): **12/1(화) 오전까지 시험 DB에 1회 이상** 올리기.

## 한눈에 보기

```
Aside 매물 파일(JSON/CSV)
   │  node scripts/aside-upload.mjs 파일 --send
   ▼
/api/ingest  (비밀 값 INGEST_SECRET 확인)
   ▼
갱신 4단계: 품질 검사 → 바뀐 것 찾기 → 확인 → 점수 매기기
   ▼
매물 표(listings)에 반영 → 검색·지도에 보임
```

## 1. 매물 파일 모양

JSON(`[ {...}, {...} ]` 또는 `{ "items": [...] }`)이나 CSV(첫 줄이 항목 이름) 둘 다 돼요.

**꼭 있어야 하는 항목 9개** (서버 품질 검사 기준, `lib/pipeline/orchestrator.ts`)

| 항목 | 뜻 | 예 |
|---|---|---|
| `id` | Aside 쪽 매물 번호(바뀌지 않는 값) | `"A12345"` |
| `gu` | 구 | `"중구"` |
| `dong` | 동 | `"동인동"` |
| `floor` | 층 (아래 형식 지키기) | `"1층"`, `"지하1층"` |
| `area_m2` | 전용면적(㎡) | `50.2` |
| `deposit` | 보증금(만원) | `1000` |
| `rent` | 월세(만원) | `100` |
| `url` | 원래 매물 주소 | `"https://..."` |
| `confirmed_at` | 매물 확인 날짜 | `"2026-11-29"` |

**있으면 좋은 항목**: `lat`, `lng`(지도 핀, 같은 매물 판별), `address`, `road_address`, `building_name`, `maintenance_fee`(관리비), `property_type`, `subtype`, `total_floors`, `features`(특징 글: 전화번호는 자동으로 가려요), `current_use`, `recommended_use`, `posted_at`, `approval_date`, `station_distance_m`, `bus_stop_distance_m`, `status`(거래 끝난 매물은 `"sold_out"`).

- 층 검색이 `"1층"`이라는 글자로 1층을 찾아요. **`"1"`이나 `"1F"`가 아니라 `"1층"`** 으로 맞춰 주세요.
- 금액은 **만원 단위 숫자**로 맞춰요(`"1,000만원"` 말고 `1000`).

## 2. 꼭 알아야 할 규칙 3가지

1. **한 번에 전체를 올려요.** 이번 파일에 없는 매물은 "사라짐(gone)"으로 처리돼요. 나눠서 올리면 앞에 올린 매물이 사라져요.
2. **한도**: 한 번에 10,000건, 4MB까지. 넘으면 스크립트가 미리 막아요.
3. **보류될 수 있어요.** 아래 경우엔 바로 반영되지 않고 관리자 "매물 갱신" 화면에서 승인해야 해요.
   - 필수 항목이 빈 매물이 **10% 이상**
   - 지난번보다 건수가 **30% 이상** 늘거나 줄었을 때 (첫 업로드도 해당될 수 있어요)

## 3. 올리는 순서

**준비(한 번만)**
- `proto/.env.local`에 `INGEST_SECRET=긴임의문자열`이 있어야 해요(팀에서 받은 값). Vercel 시험 사이트로 올릴 땐 Vercel에 넣은 값과 같아야 해요.
- 키 값은 팀방에 그대로 붙여 넣지 말고, 정해 둔 안전한 방법으로 주고받아요(`CLAUDE.md` 1절).

**① 검사만 (아무것도 안 올라가요)** · `proto` 폴더에서
```bash
node scripts/aside-upload.mjs aside_1201.json
```
비어 있는 항목 수, 보류 예상 여부, 크기를 보여 줘요. ⚠️가 많으면 Aside 쪽 파일을 먼저 고쳐요.

**② 내 컴퓨터(로컬)로 시험 올리기** — 다른 창에서 `npm run dev`를 켜 둔 상태로
```bash
node scripts/aside-upload.mjs aside_1201.json --send
```

**③ 시험 사이트로 올리기**
```bash
node scripts/aside-upload.mjs aside_1201.json --send --url=https://dax-web-xi.vercel.app/api/ingest
```
- 시험 사이트의 입장 비밀번호는 `/api/` 주소에는 걸리지 않아요(`lib/gate.ts`). 그대로 올리면 돼요.
- 실제 수집 시각을 남기려면 `--collected-at=2026-12-01T09:00:00+09:00`을 붙여요(30일 이내만 받아요).

**④ 결과 확인**

| 화면 메시지 | 뜻 | 할 일 |
|---|---|---|
| ✅ 갱신 완료 (200) | 반영됨 | 검색 화면에서 매물 확인 |
| ⏸️ 보류됨 (202) | 품질 기준에 걸림 | 관리자 "매물 갱신" 화면에서 내용 보고 승인 |
| ❌ 비밀 값이 달라요 (401) | `INGEST_SECRET` 불일치 | 로컬/Vercel 값 비교 |
| ❌ 수집 설정 없음 (503) | 서버에 `INGEST_SECRET`이나 Supabase 키 없음 | D에게 환경변수 확인 요청 |
| ⏳ 실행 중 (409) | 이전 갱신이 아직 도는 중 | 몇 분 뒤 다시 |
| ❌ 서버 처리 실패 (500) | 단계 중 오류 | 응답의 `step` 값을 팀방에 공유 |

올린 뒤 팀방에 **"○○건 올림, 결과: 완료/보류"** 한 줄 남겨요.

## 4. 3일마다 갱신 (cron)

받는 주소는 `POST /api/ingest`(헤더 `Authorization: Bearer <INGEST_SECRET>`)예요. 원래 계획은 Aside가 3일마다 이 주소를 부르는 것이에요.
Aside 쪽 자동 호출이 마감 전에 안 되면 **이 스크립트를 손으로 실행**하는 것으로 대신해요(우선순위 3번이라 괜찮아요).
