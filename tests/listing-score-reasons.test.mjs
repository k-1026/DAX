import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';

const source = await readFile(new URL('../app/_components/listing-score-reasons.tsx', import.meta.url), 'utf8').catch(error => { if (error.code === 'ENOENT') return ''; throw error; });
const components = {};
const require = createRequire(import.meta.url);
new Function('require', 'exports', ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText)(name => name === '@/lib/listing/score' ? { NOTE_LABELS: { building_missing: '건물 용도 정보 없음' }, EXCLUDED_LABELS: { no_location: '위치 정보가 없어 점수를 매기지 않았어요.' } } : require(name), components);
const labels = { station: '지하철역 거리', floor: '층', age: '건물 연식', building: '건물 용도' };
const category = { category_id: 3, category: '뷰티', total: 84.8, coverage: 90, excluded: null, notes: ['building_missing'], factors: { station: { score: 100, weight: 35 }, floor: { score: 100, weight: 20 }, age: { score: 47, weight: 10 }, building: { score: null, weight: 5 } } };
const score = { labels, version: 'v1', items: [{ ...category, category_id: 4, category: '공연문화', total: 89.1 }, category] };

test('v3 인자를 비용·공간·입지·업종적합 순서로 묶고 누락·추가 항목도 보존한다', () => {
  assert.equal(typeof components.groupScoreFactors, 'function');
  const keys = ['transit', 'value', 'rent_deposit', 'area_fit', 'use_fit', 'demand', 'commerce', 'building', 'age', 'floor', 'future'];
  const item = { ...category, factors: Object.fromEntries(keys.map(key => [key, { score: key === 'building' ? null : 75, weight: 10 }])) };
  const groups = components.groupScoreFactors(item, {});
  assert.deepEqual(groups.map(group => group.title), ['비용', '공간', '입지', '업종적합', '기타 항목']);
  assert.deepEqual(groups.slice(0, 4).map(group => group.keys), [['rent_deposit', 'value'], ['floor', 'area_fit', 'age'], ['transit', 'commerce', 'demand'], ['use_fit', 'building']]);
  assert.equal(new Set(groups.flatMap(group => group.keys)).size, keys.length);
  assert.equal(item.factors.building.score, null);
});

test('서버 그룹 정의를 사용하며 v1 항목도 빠짐없이 표시한다', () => {
  const groups = components.groupScoreFactors(category, { group_factors: { location: ['station', 'floor'] } });
  assert.equal(groups.flatMap(group => group.keys).length, Object.keys(category.factors).length);
  assert.equal(new Set(groups.flatMap(group => group.keys)).size, Object.keys(category.factors).length);
  assert.ok(groups.find(group => group.title === '입지').keys.includes('station'));
  const html = renderToStaticMarkup(createElement(components.ListingScoreReasons, { score, categoryId: 3 }));
  assert.ok(html.includes('data-factor-group="space"'));
  assert.ok(html.includes('35%'));
  assert.ok(html.includes('정보 없음'));
});

test('선택 업종의 실제 점수로 강점과 보완을 요약하고 누락 정보와 구분한다', () => {
  assert.equal(typeof components.scoreHighlights, 'function');
  const result = components.scoreHighlights(category, labels);
  assert.ok(result.sentence.includes('지하철역 거리'));
  assert.ok(result.sentence.includes('만점'));
  assert.ok(result.sentence.includes('건물 연식(47점)'));
  assert.deepEqual(result.weakKeys, ['age']);
  assert.ok(!result.weakKeys.includes('building'));
});

test('선택 업종만 기본으로 펼치고 다른 업종은 닫힌 비교 영역에 넣는다', () => {
  assert.equal(typeof components.ListingScoreReasons, 'function');
  const html = renderToStaticMarkup(createElement(components.ListingScoreReasons, { score, categoryId: 3 }));
  assert.ok(html.includes('점수 한눈에 보기'));
  assert.ok(html.indexOf('data-score-category="3"') < html.indexOf('data-score-category="4"'));
  assert.ok(html.includes('84.8점'));
  assert.ok(html.includes('35%'));
  assert.ok(html.includes('정보 없음'));
  const comparisonStart = html.indexOf('<details data-score-comparison');
  assert.ok(comparisonStart > html.indexOf('data-score-category="3"'));
  assert.ok(comparisonStart < html.indexOf('data-score-category="4"'));
  assert.ok(!html.slice(comparisonStart, html.indexOf('>', comparisonStart)).includes('open=""'));
  assert.ok(html.includes('다른 업종 비교'));
  const missing = renderToStaticMarkup(createElement(components.ListingScoreReasons, { score, categoryId: 999 }));
  assert.ok(missing.indexOf('<details data-score-comparison') < missing.indexOf('data-score-category="3"'));
});

test('선택 업종이 없으면 다른 업종의 점수를 대신 선택하지 않는다', () => {
  assert.equal(typeof components.selectScoreCategory, 'function');
  assert.equal(components.selectScoreCategory(score, 999), null);
  assert.equal(components.selectScoreCategory(score, undefined).category_id, 4);
  assert.equal(components.selectScoreCategory({ ...score, items: score.items.map(item => ({ ...item, total: null, excluded: 'no_location' })) }, undefined), null);
});

test('제외 업종과 동일 점수 항목에서 강점·약점을 만들어내지 않는다', () => {
  assert.equal(typeof components.scoreHighlights, 'function');
  const equal = components.scoreHighlights({ ...category, factors: { floor: { score: 100, weight: 50 }, station: { score: 100, weight: 50 } } }, labels);
  assert.equal(equal.weakKeys.length, 0);
  assert.ok(equal.sentence.includes('모두 100점'));
  const excluded = components.scoreHighlights({ ...category, excluded: 'no_location', total: null }, labels);
  assert.equal(excluded.strongKeys.length, 0);
  assert.equal(excluded.weakKeys.length, 0);
});
