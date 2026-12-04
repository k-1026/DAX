import { test } from 'node:test';
import assert from 'node:assert/strict';
import { REASON_GUIDE } from '../lib/feedback/gemini-classify-parts.ts';
import {
  buildGroupInput,
  buildGroupSystem,
  GROUP_GUIDE,
  GROUP_LABELS,
  GROUP_SCHEMA,
  parseGroupAnswer,
  splitForGrouping,
} from '../lib/improvement/gemini-group-parts.ts';

const ITEMS = [
  { id: 'r1', text: '사진이랑 실제가 달라요' },
  { id: 'r2', text: '천장에 누수가 있어요' },
];

test('묶음 6개와 설명이 리뷰 분류의 사유와 같다', () => {
  assert.deepEqual(GROUP_GUIDE, REASON_GUIDE);
  assert.deepEqual(Object.keys(GROUP_LABELS).sort(), Object.keys(GROUP_GUIDE).sort());
  assert.deepEqual([...GROUP_SCHEMA.properties.results.items.properties.group.enum].sort(), Object.keys(GROUP_GUIDE).sort());
});

test('정상 답은 고정 제목을 붙여 받는다', () => {
  const raw = { results: [{ id: 'r1', group: 'info_error' }, { id: 'r2', group: 'space' }] };
  assert.deepEqual(parseGroupAnswer(raw, ITEMS), [
    { id: 'r1', group: 'info_error', label: '정보 오류' },
    { id: 'r2', group: 'space', label: '공간 상태' },
  ]);
});

test('보낸 적 없는 번호, 6가지 밖 묶음, 같은 번호 두 번째 답은 버린다', () => {
  const raw = {
    results: [
      { id: 'r1', group: 'info_error' },
      { id: 'r1', group: 'space' },
      { id: 'r9', group: 'space' },
      { id: 'r2', group: 'map' },
      null,
    ],
  };
  assert.deepEqual(parseGroupAnswer(raw, ITEMS), [{ id: 'r1', group: 'info_error', label: '정보 오류' }]);
});

test('모양이 틀린 답은 빈 결과', () => {
  assert.deepEqual(parseGroupAnswer(null, ITEMS), []);
  assert.deepEqual(parseGroupAnswer({ results: {} }, ITEMS), []);
});

test('좋아요·긴급 3종은 Gemini에 보내지 않고, 평가 정보가 없는 리뷰는 아무것도 하지 않는다', () => {
  const items = [
    { id: 'bad', text: '사진이 달라요' },
    { id: 'good', text: '좋아요' },
    { id: 'urgent', text: '결제가 안 돼요' },
    { id: 'missing', text: '???' },
  ];
  const meta = [
    { id: 'bad', rating: 'bad', urgent_kind: null },
    { id: 'good', rating: 'good', urgent_kind: null },
    { id: 'urgent', rating: 'bad', urgent_kind: 'payment' },
  ];
  const { send, skip, unknown } = splitForGrouping(items, meta);
  assert.deepEqual(send.map((item) => item.id), ['bad']);
  assert.deepEqual(skip, ['good', 'urgent']);
  assert.deepEqual(unknown, ['missing']);
});

test('보내는 글에는 번호와 리뷰 글만, 안내문은 늘 같은 글', () => {
  assert.deepEqual(JSON.parse(buildGroupInput([{ id: 'r1', text: '글', extra: 'x' }])), [{ id: 'r1', text: '글' }]);
  const system = buildGroupSystem();
  for (const key of Object.keys(GROUP_GUIDE)) assert.match(system, new RegExp(`- ${key} \\(`));
  assert.equal(system, buildGroupSystem());
});
