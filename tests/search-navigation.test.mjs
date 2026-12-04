import { test } from 'node:test';
import assert from 'node:assert/strict';
const navigation = await import('../lib/search/navigation.ts').catch(e => { if(e.code==='ERR_MODULE_NOT_FOUND') return {}; throw e; });

test('같은 조건으로 검색해도 결과를 새로 조회한다', () => {
  assert.equal(typeof navigation.navigateSearch, 'function');
  const calls = [];
  const router = { refresh: () => calls.push('refresh'), replace: (...args) => calls.push(args) };
  navigation.navigateSearch(router, '/?category_id=2', '/?category_id=2');
  assert.deepEqual(calls, ['refresh']);
});

test('변경한 업종·가격 조건은 스크롤 위치를 유지하며 검색한다', () => {
  assert.equal(typeof navigation.navigateSearch, 'function');
  const calls = [];
  const router = { refresh: () => calls.push('refresh'), replace: (...args) => calls.push(args) };
  navigation.navigateSearch(router, '/?category_id=2&rent_max=200', '/?category_id=2');
  assert.deepEqual(calls, [['/?category_id=2&rent_max=200', {scroll:false}]]);
});
