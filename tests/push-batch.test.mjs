import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildBatchPush, buildTestPush, sendBatchPush } from '../lib/push/batch.ts';

const target = (n, extra = {}) => ({
  user_id: `u${n}`, endpoint: `https://push.example.com/${n}`, p256dh: 'k', auth: 'a',
  new_total: 3, top: { gu: '중구', dong: '동인동', floor: '1층', deposit: 1000, rent: 30 }, ...extra,
});

test('새 매물 알림 문구: 개수, 대표 매물, 나머지 개수', () => {
  const m = buildBatchPush(target(1), 'https://don.example');
  assert.equal(m.title, 'DːON 조건에 맞는 새 매물 3곳');
  assert.equal(m.body, '중구 동인동 1층 · 보증금 1,000만원 / 월세 30만원 외 2곳');
  assert.equal(m.url, 'https://don.example/');
  const one = buildBatchPush({ new_total: 1, top: null }, 'https://don.example');
  assert.equal(one.body, '새 매물 · 보증금 -만원 / 월세 -만원');
});

test('누르면 대표 매물 상세로, 번호가 없거나 이상하면 첫 화면으로', () => {
  const id = '30000000-0000-4000-8000-000000000002';
  assert.equal(buildBatchPush(target(1, { top_id: id }), 'https://don.example').url, `https://don.example/listings/${id}`);
  assert.equal(buildBatchPush(target(1, { top_id: null }), 'https://don.example').url, 'https://don.example/');
  assert.equal(buildBatchPush(target(1, { top_id: '../admin' }), 'https://don.example').url, 'https://don.example/');
});

test('시험 알림은 마이페이지로 연결', () => {
  assert.equal(buildTestPush('https://don.example').url, 'https://don.example/mypage');
});

test('밤에는 대상도 찾지 않고 건너뛴다', async () => {
  let called = false;
  const r = await sendBatchPush(async () => { called = true; return []; }, 'run', {
    send: async () => 'sent', siteUrl: 'x', isQuiet: () => true,
  });
  assert.equal(r.skipped, true);
  assert.equal(called, false);
});

test('보낸 결과를 기록하고, 꺼진 브라우저는 지우고, 실패해도 다음 사람에게 계속 보낸다', async () => {
  const calls = [];
  const call = async (fn, args) => {
    calls.push([fn, args]);
    return fn === 'push_collect_batch' ? [target(1), target(2), target(3)] : null;
  };
  const sent = [];
  const r = await sendBatchPush(call, 'run-1', {
    siteUrl: 'https://don.example',
    isQuiet: () => false,
    send: async (t, m) => {
      if (t.endpoint.endsWith('/2')) return 'gone';
      if (t.endpoint.endsWith('/3')) throw new Error('network');
      sent.push(m.title);
      return 'sent';
    },
  });
  assert.deepEqual(r, { skipped: false, targets: 3, sent: 1, gone: 1, failed: 1 });
  assert.deepEqual(calls[0], ['push_collect_batch', { p_run: 'run-1' }]);
  assert.deepEqual(calls.slice(1), [
    ['push_mark_result', { p_endpoint: 'https://push.example.com/1', p_gone: false }],
    ['push_mark_result', { p_endpoint: 'https://push.example.com/2', p_gone: true }],
  ]);
  assert.equal(sent.length, 1);
});
