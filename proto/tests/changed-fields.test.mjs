import { test } from 'node:test';
import assert from 'node:assert/strict';
import { changedFieldNames } from '../lib/alerts/changed-fields.ts';

test('DB 모양(객체)이면 바뀐 항목 이름을 키에서 꺼낸다', () => {
  assert.deepEqual(changedFieldNames({ rent: { before: 100, after: 90 }, deposit: { before: 1000, after: 900 } }), ['rent', 'deposit']);
});

test('배열·빈 값·이상한 값도 화면이 깨지지 않게 처리한다', () => {
  assert.deepEqual(changedFieldNames(['rent', 3]), ['rent']);
  assert.deepEqual(changedFieldNames(null), []);
  assert.deepEqual(changedFieldNames(undefined), []);
  assert.deepEqual(changedFieldNames('rent'), []);
});
