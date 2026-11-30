// Aside에서 받은 매물 파일(JSON 또는 CSV)을 /api/ingest로 올리는 스크립트
// 안내서: supabase/Aside_수집_안내.md
//
// 사용법 (proto 폴더에서)
//   검사만:  node scripts/aside-upload.mjs 매물파일.json
//   올리기:  node scripts/aside-upload.mjs 매물파일.json --send
// 선택:     --url=https://주소/api/ingest   (기본: http://localhost:3000/api/ingest)
//           --source=aside                  (영문 소문자·숫자·-·_ 40자 이내)
//           --collected-at=2026-12-01T09:00:00+09:00  (실제 수집 시각, 없으면 올린 시각)
// 비밀 값:  INGEST_SECRET 은 환경변수 또는 proto/.env.local 에서 읽어요. 화면에 출력하지 않아요.
// 외부 패키지 없이 Node 18 이상에서 실행돼요.

import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { extname } from "node:path";

// 서버의 수집 품질 검사(lib/pipeline/orchestrator.ts REQUIRED_FIELDS)와 같은 목록
const REQUIRED = ["id", "gu", "dong", "floor", "area_m2", "deposit", "rent", "url", "confirmed_at"];
// 있으면 좋은 항목: 지도 핀(lat, lng)과 같은 매물 판별에 쓰여요.
const RECOMMENDED = ["lat", "lng", "address", "maintenance_fee", "property_type"];
const MAX_ITEMS = 10_000;
const MAX_BYTES = 4 * 1024 * 1024;
const HOLD_MISSING_PCT = 10; // DB 설정 pipeline.max_missing_pct 기본값

function fail(message) {
  console.error(`\n❌ ${message}`);
  process.exit(1);
}

function parseArgs(argv) {
  const opts = { send: false, url: "http://localhost:3000/api/ingest", source: "aside" };
  for (const arg of argv) {
    if (arg === "--send") opts.send = true;
    else if (arg.startsWith("--url=")) opts.url = arg.slice(6);
    else if (arg.startsWith("--source=")) opts.source = arg.slice(9);
    else if (arg.startsWith("--collected-at=")) opts.collectedAt = arg.slice(15);
    else if (arg.startsWith("--")) fail(`모르는 옵션이에요: ${arg}`);
    else opts.file = arg;
  }
  return opts;
}

// 큰따옴표·쉼표·줄바꿈이 들어간 칸도 읽는 CSV 해석기
function parseCsv(text) {
  const rows = [];
  let row = [], cell = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += ch;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  const [header, ...body] = rows.filter((r) => r.some((c) => c.trim() !== ""));
  if (!header) return [];
  const keys = header.map((h) => h.trim());
  return body.map((r) => {
    const item = {};
    keys.forEach((k, idx) => {
      const v = (r[idx] ?? "").trim();
      if (k && v !== "") item[k] = v;
    });
    return item;
  });
}

async function loadItems(file) {
  let text;
  try { text = await readFile(file, "utf8"); } catch { fail(`파일을 열지 못했어요: ${file}`); }
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1); // 엑셀 CSV의 BOM 제거
  if (extname(file).toLowerCase() === ".csv") return parseCsv(text);
  let data;
  try { data = JSON.parse(text); } catch { fail("JSON 형식이 올바르지 않아요."); }
  const items = Array.isArray(data) ? data : data?.items;
  if (!Array.isArray(items)) fail("JSON은 매물 배열이거나 { \"items\": [...] } 모양이어야 해요.");
  return items;
}

async function loadSecret() {
  if (process.env.INGEST_SECRET) return process.env.INGEST_SECRET;
  try {
    const env = await readFile(fileURLToPath(new URL("../.env.local", import.meta.url)), "utf8");
    const line = env.split(/\r?\n/).find((l) => l.startsWith("INGEST_SECRET="));
    const value = line?.slice("INGEST_SECRET=".length).trim().replace(/^["']|["']$/g, "");
    if (value) return value;
  } catch { /* 파일 없음 */ }
  return null;
}

function inspect(items) {
  const n = items.length;
  const missing = Object.fromEntries([...REQUIRED, ...RECOMMENDED].map((k) => [k, 0]));
  let rowsMissingRequired = 0;
  const ids = new Map();
  for (const item of items) {
    let bad = false;
    for (const k of Object.keys(missing)) {
      const empty = item?.[k] === undefined || item?.[k] === null || String(item[k]).trim() === "";
      if (empty) { missing[k]++; if (REQUIRED.includes(k)) bad = true; }
    }
    if (bad) rowsMissingRequired++;
    const id = item?.id == null ? "" : String(item.id);
    if (id) ids.set(id, (ids.get(id) ?? 0) + 1);
  }
  const duplicates = [...ids.values()].filter((c) => c > 1).length;
  return { n, missing, rowsMissingRequired, duplicates };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (!opts.file) fail("매물 파일 경로를 적어 주세요. 예: node scripts/aside-upload.mjs aside.json");
  if (!/^[a-z0-9_-]{1,40}$/.test(opts.source)) fail("--source 는 영문 소문자·숫자·-·_ 40자 이내여야 해요.");
  if (opts.collectedAt && Number.isNaN(Date.parse(opts.collectedAt))) fail("--collected-at 날짜 형식이 올바르지 않아요.");

  const items = await loadItems(opts.file);
  if (items.length === 0) fail("매물이 0건이에요.");
  if (items.length > MAX_ITEMS) fail(`한 번에 ${MAX_ITEMS}건까지만 올릴 수 있어요(지금 ${items.length}건).`);

  const r = inspect(items);
  const pct = (c) => ((c / r.n) * 100).toFixed(1);
  console.log(`\n📦 매물 ${r.n}건 (source: ${opts.source})`);
  console.log("\n[꼭 있어야 하는 항목] 비어 있는 건수");
  for (const k of REQUIRED) console.log(`  ${r.missing[k] ? "⚠️ " : "✅"} ${k.padEnd(13)} ${r.missing[k]}건 (${pct(r.missing[k])}%)`);
  console.log("[있으면 좋은 항목] 비어 있는 건수");
  for (const k of RECOMMENDED) console.log(`  ${r.missing[k] ? "· " : "✅"} ${k.padEnd(13)} ${r.missing[k]}건`);
  const missingPct = (r.rowsMissingRequired / r.n) * 100;
  console.log(`\n필수 항목이 하나라도 빈 매물: ${r.rowsMissingRequired}건 (${missingPct.toFixed(1)}%)`);
  if (r.duplicates) console.log(`⚠️ 같은 id가 여러 번 나온 경우 ${r.duplicates}개 → 첫 번째 것만 반영돼요.`);
  if (missingPct >= HOLD_MISSING_PCT) {
    console.log(`⚠️ ${HOLD_MISSING_PCT}% 이상이라 올리면 "보류"될 거예요. 관리자 "매물 갱신" 화면에서 승인해야 반영돼요.`);
  }

  const body = JSON.stringify({ source: opts.source, items, ...(opts.collectedAt && { collected_at: opts.collectedAt }) });
  const bytes = Buffer.byteLength(body);
  console.log(`보낼 크기: ${(bytes / 1024 / 1024).toFixed(2)}MB (한도 4MB)`);
  if (bytes > MAX_BYTES) fail("4MB를 넘어요. features 같은 긴 글 칸을 줄여 주세요. (나눠 올리면 안 돼요: 빠진 매물이 '사라짐'으로 처리돼요.)");

  if (!opts.send) {
    console.log("\n🔍 검사만 했어요. 실제로 올리려면 끝에 --send 를 붙이세요.");
    return;
  }

  const secret = await loadSecret();
  if (!secret) fail("INGEST_SECRET 을 찾지 못했어요. proto/.env.local 에 넣거나 환경변수로 주세요.");

  console.log(`\n🚀 올리는 중: ${opts.url}`);
  let res;
  try {
    res = await fetch(opts.url, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${secret}` },
      body,
    });
  } catch (e) {
    fail(`주소에 연결하지 못했어요 (${e.message}). 로컬이면 npm run dev 가 켜져 있는지 확인하세요.`);
  }
  const result = await res.json().catch(() => ({}));
  const meaning = {
    200: "✅ 갱신 완료",
    202: "⏸️ 보류됨: 관리자 '매물 갱신' 화면에서 확인·승인이 필요해요",
    400: "❌ 보낸 내용 형식 오류",
    401: "❌ 비밀 값(INGEST_SECRET)이 서버와 달라요",
    409: "⏳ 이미 실행 중인 갱신이 있어요. 잠시 뒤 다시 하세요",
    413: "❌ 파일이 너무 커요",
    500: "❌ 서버 처리 중 실패",
    503: "❌ 서버에 수집 설정(INGEST_SECRET 또는 Supabase 키)이 없어요",
  };
  console.log(`${meaning[res.status] ?? `응답 ${res.status}`}`);
  console.log(JSON.stringify(result, null, 2));
  if (!res.ok) process.exit(1);
}

main();
