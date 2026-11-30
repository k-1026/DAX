import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSearchTextSystem, outsideAreaMessage, SEARCH_TEXT_SCHEMA, toInterpretation } from '../lib/ai/search-text-ai.ts';

const AREAS = { 수성구: ['범어동', '만촌동'], 중구: ['동인동', '삼덕동'] };
const LIMITS = { rentMax: 700, depositMax: 10000, areaMin: 0, areaMax: 400, sqmPerPyeong: 3.3058 };
const empty = { gu: [], dong: [], unknown_areas: [], floors: [], rent_max: null, deposit_max: null, area_min_pyeong: null, area_max_pyeong: null, industry: null };

test('대구 밖 지역을 골라내고, 대구 이름(줄임말 포함)은 대구 밖으로 보지 않는다', () => {
  const result = toInterpretation(
    { ...empty, gu: ['수성구'], unknown_areas: ['강남구', '서울', '수성', '범어동', '강남구'], area_min_pyeong: 11, area_max_pyeong: 20 },
    AREAS,
    LIMITS,
  );
  assert.deepEqual(result.unknownAreas, ['강남구', '서울']);
  const none = toInterpretation({ ...empty, gu: ['중구'] }, AREAS, LIMITS);
  assert.deepEqual(none.unknownAreas, []);
});

test('대구 밖 지역 안내 문구: 받침에 따라 은/는', () => {
  assert.equal(
    outsideAreaMessage(['강남구']),
    '강남구는 아직 서비스하지 않는 지역이에요. 지금은 대구 지역만 찾을 수 있어요. 대구의 구·군 이름을 넣어 다시 물어봐 주세요. (예: "수성구 15평 월세 100 이하")',
  );
  assert.match(outsideAreaMessage(['서울']), /^서울은 /);
  assert.match(outsideAreaMessage(['강남구', '서울']), /^강남구, 서울은 /);
  assert.match(outsideAreaMessage(['LA']), /^LA은\(는\) /);
});

test('Claude 답을 규칙 방식과 같은 모양·문구로 바꾼다', () => {
  const result = toInterpretation(
    { ...empty, gu: ['수성구'], dong: ['범어동'], floors: ['ground1'], rent_max: 200, deposit_max: 3000, area_min_pyeong: 15, area_max_pyeong: 26 },
    AREAS,
    LIMITS,
  );
  assert.equal(result.found, true);
  assert.deepEqual(result.filters, { gu: ['수성구'], dong: ['범어동'], floors: ['ground1'], area_min: 50, area_max: 86, rent_max: 200, deposit_max: 3000 });
  assert.deepEqual(result.chips, ['수성구', '범어동', '면적 15~26평', '월세+관리비 200만원 이하', '보증금 3,000만원 이하', '층 1층']);
});

test('목록에 없는 지역·층 이름은 버린다', () => {
  const result = toInterpretation({ ...empty, gu: ['강남구', '중구'], dong: ['없는동'], floors: ['roof', 'basement'] }, AREAS, LIMITS);
  assert.deepEqual(result.filters.gu, ['중구']);
  assert.deepEqual(result.filters.dong, []);
  assert.deepEqual(result.filters.floors, ['basement']);
});

test('범위 밖 금액은 제한 없음 안내로, 0·음수·문자는 무시한다', () => {
  const result = toInterpretation({ ...empty, rent_max: 900, deposit_max: -5, area_min_pyeong: 'abc' }, AREAS, LIMITS);
  assert.equal(result.found, false);
  assert.equal(result.filters.rent_max, undefined);
  assert.equal(result.filters.deposit_max, undefined);
  assert.equal(result.filters.area_min, undefined);
  assert.deepEqual(result.notes, ['월세 700만원 이상은 제한 없음으로 봐요.']);
});

test('넓이가 거꾸로 오면 바로잡고, 한쪽만 있어도 문구를 만든다', () => {
  const swapped = toInterpretation({ ...empty, area_min_pyeong: 30, area_max_pyeong: 20 }, AREAS, LIMITS);
  assert.equal(swapped.filters.area_min, 66);
  assert.equal(swapped.filters.area_max, 99);
  const minOnly = toInterpretation({ ...empty, area_min_pyeong: 20 }, AREAS, LIMITS);
  assert.deepEqual(minOnly.chips, ['면적 20평 이상']);
});

test('업종은 조건에 넣지 않고 안내만 한다', () => {
  const result = toInterpretation({ ...empty, gu: ['중구'], industry: '카페' }, AREAS, LIMITS);
  assert.deepEqual(result.notes, ['업종은 아직 미확정이라 조건에 적용되지 않아요.']);
});

test('모양이 틀린 답은 null', () => {
  assert.equal(toInterpretation(null, AREAS, LIMITS), null);
  assert.equal(toInterpretation('문자열', AREAS, LIMITS), null);
  assert.equal(toInterpretation([1, 2], AREAS, LIMITS), null);
});

test('질문 문장에 지역 목록이 들어가고, 같은 목록이면 늘 같은 글이다', () => {
  const system = buildSearchTextSystem(AREAS);
  assert.match(system, /- 수성구: 범어동, 만촌동/);
  assert.equal(system, buildSearchTextSystem(AREAS));
});

test('답 모양: 모든 칸이 필수이고 다른 칸은 받지 않는다', () => {
  assert.equal(SEARCH_TEXT_SCHEMA.additionalProperties, false);
  assert.deepEqual([...SEARCH_TEXT_SCHEMA.required].sort(), Object.keys(SEARCH_TEXT_SCHEMA.properties).sort());
});
