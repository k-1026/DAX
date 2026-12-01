import { test } from 'node:test';
import assert from 'node:assert/strict';
import { REASONS } from '../lib/feedback/analysis.ts';
import { buildClassifyInput, buildClassifySystem, CLASSIFY_SCHEMA, parseClassifyAnswer, REASON_GUIDE } from '../lib/feedback/gemini-classify-parts.ts';

const ITEMS = [
  { id: 'r1', text: '주변보다 월세가 너무 비싸요' },
  { id: 'r2', text: '사진이랑 실제가 완전 달라요' },
];

test('사유 6가지가 DB·분석 코드의 사유와 같다', () => {
  assert.deepEqual(Object.keys(REASON_GUIDE).sort(), [...REASONS].sort());
  assert.deepEqual([...CLASSIFY_SCHEMA.properties.results.items.properties.reason.enum].sort(), [...REASONS].sort());
});

test('정상 답은 그대로 받는다', () => {
  const raw = { results: [{ id: 'r1', reason: 'rent_terms' }, { id: 'r2', reason: 'info_error' }] };
  assert.deepEqual(parseClassifyAnswer(raw, ITEMS), raw.results);
});

test('보낸 적 없는 번호, 6가지 밖 사유, 같은 번호 두 번째 답은 버린다', () => {
  const raw = {
    results: [
      { id: 'r1', reason: 'rent_terms' },
      { id: 'r1', reason: 'space' },
      { id: 'r9', reason: 'space' },
      { id: 'r2', reason: 'price' },
      { id: 3, reason: 'other' },
      null,
    ],
  };
  assert.deepEqual(parseClassifyAnswer(raw, ITEMS), [{ id: 'r1', reason: 'rent_terms' }]);
});

test('모양이 틀린 답은 빈 결과', () => {
  assert.deepEqual(parseClassifyAnswer(null, ITEMS), []);
  assert.deepEqual(parseClassifyAnswer({ results: 'x' }, ITEMS), []);
  assert.deepEqual(parseClassifyAnswer([], ITEMS), []);
});

test('보내는 글에는 번호와 리뷰 글만 들어간다', () => {
  const sent = JSON.parse(buildClassifyInput([{ id: 'r1', text: '글', extra: '보내면 안 됨' }]));
  assert.deepEqual(sent, [{ id: 'r1', text: '글' }]);
});

test('안내문에 사유 6가지 설명이 모두 들어가고, 늘 같은 글이다', () => {
  const system = buildClassifySystem();
  for (const key of REASONS) assert.match(system, new RegExp(`- ${key} \\(`));
  assert.equal(system, buildClassifySystem());
});
