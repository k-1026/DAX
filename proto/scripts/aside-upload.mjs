// Aside 매물 파일(.xlsx / .csv / .json)을 검사하고 수집 API(/api/ingest)로 올리는 스크립트
// 안내서: scripts/Aside_매물_올리기_안내.md
//
// 실행 (proto 폴더에서):
//   node scripts/aside-upload.mjs 매물.xlsx                  ← 검사만 (기본값, 아무것도 올리지 않음)
//   node scripts/aside-upload.mjs 매물.xlsx --out 확인.json  ← 검사 + 변환 결과를 파일로 저장
//   node scripts/aside-upload.mjs 매물.xlsx --send           ← 검사 통과하면 실제로 올림
//
// 옵션:
//   --send                 실제로 올린다. 없으면 검사만 한다.
//   --url <주소>           받는 주소. 없으면 INGEST_URL, 그다음 NEXT_PUBLIC_SITE_URL + /api/ingest
//   --source <이름>        출처 이름(영문 소문자·숫자·-·_). 기본값 aside
//   --collected-at <시각>  실제로 수집한 시각(예: 2026-12-01T09:00:00+09:00). 없으면 올린 시각
//   --out <파일>           변환된 매물 목록을 JSON으로 저장
//
// 인증값 INGEST_SECRET 은 명령줄에 쓰지 않는다. 환경변수나 proto/.env.local 에서 읽는다.

import { readFile, writeFile } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import { extname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// 수집 API 품질 검사와 같은 필수 항목 (lib/pipeline/orchestrator.ts REQUIRED_FIELDS)
export const REQUIRED_FIELDS = ["id", "gu", "dong", "floor", "area_m2", "deposit", "rent", "url", "confirmed_at"];
export const MAX_ITEMS = 10_000;
export const MAX_BODY_BYTES = 4 * 1024 * 1024;
const MAX_MISSING_PCT = 10; // DB 설정 pipeline.max_missing_pct 기본값

// 한국어 칸 이름 → DB 칸 이름. 영어 칸 이름은 그대로 쓴다.
const HEADER_ALIASES = {
  id: ["매물번호", "매물id", "매물 id", "고유번호"],
  gu: ["구", "자치구", "시군구"],
  dong: ["동", "법정동", "행정동", "읍면동"],
  floor: ["층", "해당층", "해당 층"],
  total_floors: ["전체층", "총층", "총 층", "건물층수"],
  area_m2: ["전용면적", "전용면적(㎡)", "전용면적(m2)", "전용"],
  supply_area_m2: ["공급면적", "계약면적", "공급면적(㎡)", "공급면적(m2)"],
  deposit: ["보증금", "보증금(만원)"],
  rent: ["월세", "월세(만원)", "임대료"],
  maintenance_fee: ["관리비", "관리비(만원)"],
  url: ["링크", "주소링크", "원문", "원문링크", "매물링크"],
  confirmed_at: ["확인일", "확인일자", "매물확인일", "확인날짜"],
  posted_at: ["게시일", "등록일", "게시일자", "등록일자", "노출시작일"],
  lat: ["위도"],
  lng: ["경도"],
  building_name: ["건물명", "건물이름"],
  address: ["주소", "도로명주소"],
  jibun: ["지번", "지번주소"],
  property_type: ["매물종류", "매물 종류", "종류", "유형"],
  subtype: ["세부종류", "세부 종류", "세부유형"],
  deal_type: ["거래유형", "거래 유형", "거래종류"],
  current_use: ["현재업종", "현업종", "현재 업종", "현재용도"],
  recommended_use: ["추천업종", "추천 업종", "추천용도"],
  building_use_class: ["건축물용도", "건축물 용도"],
  approval_date: ["사용승인일", "준공일"],
  station_distance_m: ["역거리", "지하철거리", "역까지거리(m)", "역거리_m"],
  bus_stop_distance_m: ["버스정류장거리", "정류장거리", "정류장까지거리(m)", "정류소거리_m"],
  features: ["특징", "매물특징", "설명", "상세설명"],
  status: ["상태", "거래상태"],
};

const NUMBER_FIELDS = new Set([
  "area_m2", "supply_area_m2", "deposit", "rent", "maintenance_fee", "lat", "lng",
  "station_distance_m", "bus_stop_distance_m",
]);
// 전체층(total_floors)은 화면이 "2층/5층"처럼 글자로 쓰므로 숫자로 바꾸지 않는다.
const AREA_FIELDS = new Set(["area_m2", "supply_area_m2"]);
const DATE_FIELDS = new Set(["confirmed_at", "posted_at", "approval_date"]);

const squash = (text) => String(text).replace(/\s+/g, "").toLowerCase();
const ALIAS_LOOKUP = new Map();
for (const [key, names] of Object.entries(HEADER_ALIASES)) {
  ALIAS_LOOKUP.set(squash(key), key);
  for (const name of names) ALIAS_LOOKUP.set(squash(name), key);
}

export function headerKey(name) {
  const raw = String(name ?? "").replace(/^﻿/, "").trim();
  if (!raw) return null;
  return ALIAS_LOOKUP.get(squash(raw)) ?? (/^[a-z][a-z0-9_]*$/.test(raw) ? raw : null);
}

// CSV 읽기 (따옴표 안의 쉼표·줄바꿈 처리)
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  const src = text.replace(/^﻿/, "");
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += ch;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

// 표(첫 줄 = 칸 이름) → 객체 목록. 모르는 칸 이름은 따로 모아 알려 준다.
export function rowsToObjects(rows) {
  const [header = [], ...body] = rows;
  const keys = header.map(headerKey);
  const unknown = header.filter((name, i) => String(name ?? "").trim() && !keys[i]).map(String);
  const items = body.map((row) => {
    const item = {};
    keys.forEach((key, i) => { if (key) item[key] = row[i]; });
    return item;
  });
  return { items, unknown };
}

function toNumber(value) {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  const text = String(value).replace(/,/g, "").replace(/(만원|원|㎡|m2|m²|m|평)$/i, "").trim();
  if (!/^-?\d+(\.\d+)?$/.test(text)) return null;
  return Number(text);
}

const pad = (n) => String(n).padStart(2, "0");
function toDate(value) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    // 엑셀 날짜는 한국 시간 기준 날짜로 바꾼다.
    const kst = new Date(value.getTime() + 9 * 3600 * 1000);
    return `${kst.getUTCFullYear()}-${pad(kst.getUTCMonth() + 1)}-${pad(kst.getUTCDate())}`;
  }
  const m = String(value).trim().match(/^(\d{4})[.\-/년\s]+(\d{1,2})[.\-/월\s]+(\d{1,2})/);
  return m ? `${m[1]}-${pad(m[2])}-${pad(m[3])}` : null;
}

// "1" → "1층", "B1"·"-1"·"지1" → "지하1층" (검색의 층 조건이 이 형식을 쓴다)
export function normalizeFloor(value) {
  const text = String(value).replace(/\s+/g, "");
  let m = text.match(/^(?:B|b|지하|지|-)(\d+)층?$/);
  if (m) return `지하${Number(m[1])}층`;
  m = text.match(/^(\d+)(?:층|F|f)?$/);
  if (m) return `${Number(m[1])}층`;
  return text;
}

// 매물 1건 정리. 고칠 수 없는 값은 problems에 적는다.
export function normalizeItem(raw) {
  const item = {};
  const problems = [];
  for (const [key, value] of Object.entries(raw)) {
    if (value === null || value === undefined) continue;
    if (typeof value === "string" && value.trim() === "") continue;
    if (NUMBER_FIELDS.has(key)) {
      // 면적에 "평"이 붙어 있으면 ㎡로 바꾼다(1평 = 3.3058㎡). 다른 칸의 "평"은 단위만 뗀다.
      const pyeong = AREA_FIELDS.has(key) && /평\s*$/.test(String(value));
      const raw = toNumber(value);
      const n = raw !== null && pyeong ? Math.round(raw * 3.3058 * 100) / 100 : raw;
      if (n === null) problems.push(`${key} 숫자 아님: ${String(value).slice(0, 30)}`);
      else item[key] = n;
    } else if (DATE_FIELDS.has(key)) {
      const d = toDate(value);
      if (d === null) problems.push(`${key} 날짜 아님: ${String(value).slice(0, 30)}`);
      else item[key] = d;
    } else if (key === "floor") {
      item.floor = normalizeFloor(value);
    } else if (key === "status") {
      const s = String(value).trim();
      item.status = /^(sold_out|거래완료|계약완료|완료)$/.test(s) ? "sold_out" : s;
    } else {
      item[key] = typeof value === "string" ? value.trim() : value;
    }
  }
  if (item.id !== undefined) item.id = String(item.id);
  if (item.lat !== undefined && (item.lat < 33 || item.lat > 39)) problems.push(`lat 범위 밖: ${item.lat}`);
  if (item.lng !== undefined && (item.lng < 124 || item.lng > 132)) problems.push(`lng 범위 밖: ${item.lng}`);
  if (item.url !== undefined && !/^https?:\/\//.test(item.url)) problems.push(`url 형식 아님: ${String(item.url).slice(0, 40)}`);
  return { item, problems };
}

// 전체 검사: errors가 하나라도 있으면 올리지 않는다. warnings는 올릴 수는 있지만 확인할 것.
export function checkItems(rawItems) {
  const errors = [];
  const warnings = [];
  const items = [];
  const missing = Object.fromEntries(REQUIRED_FIELDS.map((f) => [f, 0]));
  const seen = new Map();
  let rowsMissing = 0;
  rawItems.forEach((raw, index) => {
    const line = index + 2; // 엑셀·CSV 기준 줄 번호(첫 줄은 칸 이름)
    const { item, problems } = normalizeItem(raw);
    for (const p of problems) warnings.push(`${line}번째 줄: ${p}`);
    let rowMissing = false;
    for (const f of REQUIRED_FIELDS) if (item[f] === undefined || item[f] === "") { missing[f]++; rowMissing = true; }
    if (rowMissing) rowsMissing++;
    if (item.id) {
      if (seen.has(item.id)) errors.push(`${line}번째 줄: 매물번호 ${item.id}가 ${seen.get(item.id)}번째 줄과 겹침`);
      else seen.set(item.id, line);
    } else errors.push(`${line}번째 줄: 매물번호(id) 없음`);
    items.push(item);
  });
  if (items.length === 0) errors.push("매물이 0건이에요.");
  if (items.length > MAX_ITEMS) errors.push(`매물이 ${items.length}건이에요. 한 번에 ${MAX_ITEMS}건까지만 받아요.`);
  const total = Math.max(items.length, 1);
  // 서버(pipeline_quality_check)와 같은 방식: 필수 칸이 하나라도 빈 매물의 비율, 기준 이상이면 보류
  const missingPct = Math.round((rowsMissing / total) * 1000) / 10;
  if (missingPct >= MAX_MISSING_PCT) {
    warnings.push(`필수 항목이 ${missingPct.toFixed(1)}% 비어 있어요(기준 ${MAX_MISSING_PCT}%). 올리면 "보류"되고 관리자 승인이 필요해요.`);
  }
  const noCoord = items.filter((i) => i.lat === undefined || i.lng === undefined).length;
  if (noCoord) warnings.push(`좌표(lat·lng) 없는 매물 ${noCoord}건: 지도에 안 보이고 중복 판단도 안 돼요.`);
  const bytes = Buffer.byteLength(JSON.stringify({ source: "aside", items }), "utf8");
  if (bytes > MAX_BODY_BYTES) {
    errors.push(`보낼 크기가 ${(bytes / 1024 / 1024).toFixed(1)}MB예요(한도 4MB). 특징(features) 같은 긴 칸을 줄여 주세요. 나눠 올리면 빠진 매물이 "사라짐"으로 바뀌니 나누지 마세요.`);
  }
  return { items, errors, warnings, missing, missingPct, bytes };
}

// 엑셀 칸 값 → 글자/숫자/날짜
function cellValue(value) {
  if (value === null || value === undefined) return "";
  if (value instanceof Date || typeof value !== "object") return value;
  if ("result" in value) return cellValue(value.result);
  if ("hyperlink" in value && typeof value.hyperlink === "string") return value.hyperlink;
  if ("text" in value) return cellValue(value.text);
  if (Array.isArray(value.richText)) return value.richText.map((r) => r.text).join("");
  return String(value);
}

export async function readRows(path) {
  const ext = extname(path).toLowerCase();
  if (ext === ".csv") return { kind: "table", rows: parseCsv(await readFile(path, "utf8")) };
  if (ext === ".json") {
    const data = JSON.parse(await readFile(path, "utf8"));
    const list = Array.isArray(data) ? data : data?.items;
    if (!Array.isArray(list)) throw new Error("JSON은 매물 배열이거나 { items: [...] } 형식이어야 해요.");
    return { kind: "objects", items: list };
  }
  if (ext === ".xlsx") {
    const { default: ExcelJS } = await import("exceljs");
    const book = new ExcelJS.Workbook();
    await book.xlsx.readFile(path);
    const sheet = book.worksheets[0];
    if (!sheet) throw new Error("엑셀에 시트가 없어요.");
    const rows = [];
    sheet.eachRow({ includeEmpty: false }, (row) => {
      const cells = [];
      for (let c = 1; c <= sheet.columnCount; c++) cells.push(cellValue(row.getCell(c).value));
      rows.push(cells);
    });
    return { kind: "table", rows };
  }
  throw new Error(`.xlsx, .csv, .json 파일만 읽을 수 있어요 (받은 파일: ${ext || "확장자 없음"})`);
}

function loadEnvLocal() {
  const file = resolve(fileURLToPath(new URL("..", import.meta.url)), ".env.local");
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}

function parseArgs(argv) {
  const opts = { send: false, source: "aside" };
  const files = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--send") opts.send = true;
    else if (["--url", "--source", "--collected-at", "--out"].includes(a)) {
      const v = argv[++i];
      if (!v) throw new Error(`${a} 뒤에 값이 필요해요.`);
      opts[a.slice(2).replace("-a", "A")] = v;
    } else if (a.startsWith("--")) throw new Error(`모르는 옵션: ${a}`);
    else files.push(a);
  }
  if (files.length !== 1) throw new Error("파일을 하나만 적어 주세요. 예: node scripts/aside-upload.mjs 매물.xlsx");
  return { ...opts, file: files[0] };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (!/^[a-z0-9_-]{1,40}$/.test(opts.source)) throw new Error("--source는 영문 소문자·숫자·-·_ 40자 이내여야 해요.");
  if (opts.collectedAt && Number.isNaN(Date.parse(opts.collectedAt))) throw new Error("--collected-at 시각 형식이 올바르지 않아요.");

  const read = await readRows(opts.file);
  let raw = read.items;
  if (read.kind === "table") {
    const { items, unknown } = rowsToObjects(read.rows);
    raw = items;
    if (unknown.length) console.log(`ℹ️  모르는 칸 이름이라 빼고 올려요: ${unknown.join(", ")}`);
  } else {
    raw = raw.map((obj) => Object.fromEntries(Object.entries(obj ?? {}).map(([k, v]) => [headerKey(k) ?? k, v])));
  }

  const result = checkItems(raw);
  console.log(`\n📄 ${opts.file}: 매물 ${result.items.length}건, 보낼 크기 ${(result.bytes / 1024).toFixed(1)}KB`);
  console.log("필수 항목이 빈 건수:", Object.entries(result.missing).map(([k, v]) => `${k} ${v}`).join(" · "));
  const show = (list, mark) => {
    list.slice(0, 20).forEach((m) => console.log(`${mark} ${m}`));
    if (list.length > 20) console.log(`${mark} ...외 ${list.length - 20}건`);
  };
  show(result.warnings, "⚠️ ");
  show(result.errors, "❌");

  if (opts.out) {
    await writeFile(opts.out, JSON.stringify({ source: opts.source, items: result.items }, null, 2));
    console.log(`💾 변환 결과 저장: ${opts.out}`);
  }
  if (result.errors.length) {
    console.log("\n❌ 고칠 것이 있어서 올리지 않았어요.");
    process.exitCode = 1;
    return;
  }
  if (!opts.send) {
    console.log("\n✅ 검사 통과. 실제로 올리려면 같은 명령 끝에 --send 를 붙이세요.");
    return;
  }

  loadEnvLocal();
  const secret = process.env.INGEST_SECRET;
  if (!secret) throw new Error("INGEST_SECRET이 없어요. proto/.env.local 에 넣거나 환경변수로 주세요.");
  const site = process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "");
  const url = opts.url ?? process.env.INGEST_URL ?? (site ? `${site}/api/ingest` : null);
  if (!url) throw new Error("받는 주소가 없어요. --url https://.../api/ingest 를 붙여 주세요.");

  console.log(`\n🚚 ${url} 로 ${result.items.length}건 올리는 중... (갱신이 끝날 때까지 1~2분 걸릴 수 있어요)`);
  const body = { source: opts.source, items: result.items };
  if (opts.collectedAt) body.collected_at = new Date(opts.collectedAt).toISOString();
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${secret}` },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let reply;
  try { reply = JSON.parse(text); } catch { reply = { raw: text.slice(0, 300) }; }
  const meaning = {
    200: "✅ 갱신 완료",
    202: "⏸️  보류: 건수 변화나 빈 항목이 기준을 넘었어요. 관리자 화면 > 매물 갱신에서 승인해 주세요.",
    400: "❌ 보낸 내용 형식 문제",
    401: "❌ 인증 실패: INGEST_SECRET 값이 서버와 달라요.",
    409: "⏳ 이미 다른 갱신이 실행 중이에요. 몇 분 뒤 다시 올려 주세요.",
    413: "❌ 파일이 너무 커요(4MB 한도).",
    503: "❌ 서버에 INGEST_SECRET 또는 SUPABASE_SERVICE_ROLE_KEY가 설정되지 않았어요.",
  };
  console.log(meaning[res.status] ?? `❌ 서버 오류 (${res.status})`);
  console.log("서버 응답:", JSON.stringify(reply));
  if (res.status >= 400) process.exitCode = 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(`❌ ${error.message}`);
    process.exitCode = 1;
  });
}
