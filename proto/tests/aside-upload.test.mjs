import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkItems, headerKey, normalizeFloor, normalizeItem, parseCsv, rowsToObjects } from '../scripts/aside-upload.mjs';

test('한국어 칸 이름을 DB 칸 이름으로 바꾼다', () => {
  assert.equal(headerKey('매물번호'), 'id');
  assert.equal(headerKey(' 전용면적(㎡) '), 'area_m2');
  assert.equal(headerKey('﻿보증금'), 'deposit');
  assert.equal(headerKey('area_m2'), 'area_m2');
  assert.equal(headerKey('알 수 없는 칸'), null);
});

test('층 표기를 검색 형식으로 맞춘다', () => {
  assert.equal(normalizeFloor('1'), '1층');
  assert.equal(normalizeFloor(2), '2층');
  assert.equal(normalizeFloor('3F'), '3층');
  assert.equal(normalizeFloor('B1'), '지하1층');
  assert.equal(normalizeFloor('-2'), '지하2층');
  assert.equal(normalizeFloor('지하1층'), '지하1층');
  assert.equal(normalizeFloor('저층'), '저층');
});

test('CSV: 따옴표 안 쉼표·줄바꿈, BOM, CRLF', () => {
  const rows = parseCsv('﻿매물번호,특징\r\n1,"넓고, 밝음"\r\n2,"두 줄\n설명"\r\n\r\n');
  assert.deepEqual(rows, [['매물번호', '특징'], ['1', '넓고, 밝음'], ['2', '두 줄\n설명']]);
  const { items, unknown } = rowsToObjects([['매물번호', '비고'], ['7', 'x']]);
  assert.deepEqual(items, [{ id: '7' }]);
  assert.deepEqual(unknown, ['비고']);
});

test('매물 1건 정리: 숫자·날짜·상태·빈칸', () => {
  const { item, problems } = normalizeItem({
    id: 12, gu: '중구', dong: '동인동', floor: '1', area_m2: '33.5㎡', deposit: '1,000', rent: '80만원',
    maintenance_fee: '', confirmed_at: '2026.11.28', posted_at: new Date('2026-11-01T00:00:00+09:00'),
    url: 'https://example.com/1', status: '거래완료', lat: '35.87', lng: 'abc',
  });
  assert.deepEqual(problems, ['lng 숫자 아님: abc']);
  assert.deepEqual(item, {
    id: '12', gu: '중구', dong: '동인동', floor: '1층', area_m2: 33.5, deposit: 1000, rent: 80,
    confirmed_at: '2026-11-28', posted_at: '2026-11-01', url: 'https://example.com/1', status: 'sold_out', lat: 35.87,
  });
});

test('전체 검사: 겹치는 매물번호는 막고, 빈 항목이 많으면 보류 경고', () => {
  const ok = { gu: '중구', dong: '동인동', floor: '1층', area_m2: 30, deposit: 500, rent: 50, url: 'https://e.com', confirmed_at: '2026-11-30', lat: 35.8, lng: 128.6 };
  const good = checkItems([{ ...ok, id: 'a' }, { ...ok, id: 'b' }]);
  assert.deepEqual(good.errors, []);
  assert.deepEqual(good.warnings, []);

  const dup = checkItems([{ ...ok, id: 'a' }, { ...ok, id: 'a' }]);
  assert.match(dup.errors[0], /3번째 줄: 매물번호 a가 2번째 줄과 겹침/);

  const sparse = checkItems([{ id: 'x' }, { id: 'y' }]);
  assert.equal(sparse.errors.length, 0);
  assert.ok(sparse.warnings.some((w) => /보류/.test(w)));
  assert.ok(sparse.warnings.some((w) => /좌표/.test(w)));

  assert.ok(checkItems([]).errors.some((e) => /0건/.test(e)));
});

test('Aside 견본 CSV(27칸)의 칸 이름을 시험 DB 칸 이름으로 바꾼다', () => {
  const pairs = {
    유형: 'property_type', 세부유형: 'subtype', 거래유형: 'deal_type', 현재용도: 'current_use',
    추천용도: 'recommended_use', 노출시작일: 'posted_at', 역거리_m: 'station_distance_m', 정류소거리_m: 'bus_stop_distance_m',
  };
  for (const [korean, key] of Object.entries(pairs)) assert.equal(headerKey(korean), key, korean);
  // 시험 DB에 없던 칸은 일부러 빼고 올린다.
  assert.equal(headerKey('합쳐진_매물수'), null);
  assert.equal(headerKey('삭제된_매물번호'), null);
});

test('전체층은 화면이 쓰는 글자 그대로 둔다 ("5층")', () => {
  const { item, problems } = normalizeItem({ total_floors: '5층' });
  assert.deepEqual(problems, []);
  assert.equal(item.total_floors, '5층');
});

test('면적에 "평"이 붙어 있으면 ㎡로 바꾼다 (1평 = 3.3058㎡)', () => {
  const { item, problems } = normalizeItem({ area_m2: '10평', supply_area_m2: '20 평', deposit: '1000' });
  assert.deepEqual(problems, []);
  assert.equal(item.area_m2, 33.06);
  assert.equal(item.supply_area_m2, 66.12);
  assert.equal(item.deposit, 1000);
});

test('너무 넓은 칸 이름(번호·면적·용도)은 자동으로 연결하지 않는다', () => {
  assert.equal(headerKey('번호'), null);
  assert.equal(headerKey('면적'), null);
  assert.equal(headerKey('용도'), null);
  assert.equal(headerKey('매물번호'), 'id');
  assert.equal(headerKey('전용면적'), 'area_m2');
});

test('보류 경고는 서버와 같은 방식: 필수 칸이 하나라도 빈 매물이 10% 이상이면', () => {
  const ok = { gu: '중구', dong: '동인동', floor: '1층', area_m2: 30, deposit: 500, rent: 50, url: 'https://e.com', confirmed_at: '2026-11-30', lat: 35.8, lng: 128.6 };
  // 10건 중 1건만 url이 빔 → 매물 기준 정확히 10% → 서버는 보류
  const ten = Array.from({ length: 10 }, (_, i) => ({ ...ok, id: `t${i}`, ...(i === 0 ? { url: '' } : {}) }));
  const r10 = checkItems(ten);
  assert.equal(r10.missingPct, 10);
  assert.ok(r10.warnings.some((w) => /보류/.test(w)));
  // 매물마다 1칸씩 비면 서버는 100%로 본다
  const each = Array.from({ length: 4 }, (_, i) => ({ ...ok, id: `e${i}`, rent: '' }));
  assert.equal(checkItems(each).missingPct, 100);
});
