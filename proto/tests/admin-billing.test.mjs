import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isLive, monthsBetween, monthsParts, statusParts } from '../lib/admin/billing.ts';

const NOW = Date.parse('2026-12-01T02:00:00Z'); // 한국 시간 12/1 11:00
const DAY = 86_400_000;
const iso = (ms) => new Date(ms).toISOString();
const sub = (user_id, status, startMs, endMs, grace = null) => ({
  user_id, status, current_period_start: iso(startMs), current_period_end: iso(endMs), grace_until: grace === null ? null : iso(grace),
});

test('지금 구독 중인지: 이용 중·해지 예약은 끝나는 날 전까지, 결제 실패는 유예 시간 안까지', () => {
  assert.equal(isLive(sub('a', 'active', NOW - DAY, NOW + DAY), NOW), true);
  assert.equal(isLive(sub('a', 'canceled', NOW - DAY, NOW + DAY), NOW), true);
  assert.equal(isLive(sub('a', 'active', NOW - 40 * DAY, NOW - DAY), NOW), false);
  assert.equal(isLive(sub('a', 'past_due', NOW - 40 * DAY, NOW - DAY, NOW + 3600_000), NOW), true);
  assert.equal(isLive(sub('a', 'past_due', NOW - 40 * DAY, NOW - DAY), NOW), false);
  assert.equal(isLive(sub('a', 'expired', NOW - DAY, NOW + DAY), NOW), false);
});

test('몇 개월째: 이어서 결제하면 끝나는 날만 1개월씩 늘어난다', () => {
  assert.equal(monthsBetween('2026-11-20T01:00:00Z', '2026-12-20T01:00:00Z'), 1);
  assert.equal(monthsBetween('2026-09-20T01:00:00Z', '2026-12-20T01:00:00Z'), 3);
  // 1/31 시작 → 말일 규칙으로 2/28, 3/28 … 로 끝나는 날이 바뀌어도 개월 수는 맞다
  assert.equal(monthsBetween('2027-01-31T01:00:00Z', '2027-03-28T01:00:00Z'), 2);
  // 한국 시간 기준(UTC 11/30 16:00 = 한국 12/1 01:00)
  assert.equal(monthsBetween('2026-11-30T16:00:00Z', '2027-01-01T16:00:00Z'), 1);
});

test('지금 상태: 한 사람은 한 번만 세고, 해지 예약·7일 안 종료·장기 고객을 나눈다', () => {
  const rows = [
    sub('u1', 'active', NOW - 10 * DAY, NOW + 20 * DAY),
    sub('u2', 'canceled', NOW - 25 * DAY, NOW + 5 * DAY), // 해지 예약 + 7일 안 종료
    sub('u3', 'active', NOW - 70 * DAY, NOW + 3 * DAY + 20 * DAY), // 3개월째(9월→12월)
    sub('u3', 'expired', NOW - 200 * DAY, NOW - 150 * DAY), // 예전 기록은 세지 않음
    sub('u4', 'active', NOW - 40 * DAY, NOW - DAY), // 이미 끝남
  ];
  const s = statusParts(rows, 10, NOW);
  assert.deepEqual(s, { members: 10, subscribers: 3, active: 2, cancelReserved: 1, endingSoon: 1, longTerm: 1 });
});

test('몇 개월째: 구간별로 나누고, 1개월째는 처음 구독(신규)과 돌아온 사람(복귀)을 가른다', () => {
  const rows = [
    sub('new1', 'active', NOW - 5 * DAY, NOW + 25 * DAY), // 1개월째 · 신규
    sub('back', 'active', NOW - 3 * DAY, NOW + 27 * DAY), // 1개월째 · 복귀
    sub('back', 'active', NOW - 120 * DAY, NOW - 90 * DAY), // 예전에 구독했다가 끊김
    sub('two', 'canceled', NOW - 40 * DAY, NOW + 20 * DAY), // 2개월째(해지 예약도 셈)
    sub('four', 'active', NOW - 100 * DAY, NOW + 20 * DAY), // 4개월째 → 3~5개월
    sub('seven', 'active', NOW - 200 * DAY, NOW + 15 * DAY), // 7개월째 → 6개월 이상
    sub('gone', 'active', NOW - 60 * DAY, NOW - 30 * DAY), // 끝남: 세지 않음
  ];
  assert.deepEqual(monthsParts(rows, NOW), { total: 5, first: 2, second: 1, threeToFive: 1, sixPlus: 1, newcomers: 1, returners: 1 });
});

test('몇 개월째: 네 구간을 더하면 ① 구독 중과 같다', () => {
  const rows = [
    sub('a', 'active', NOW - 5 * DAY, NOW + 25 * DAY),
    sub('b', 'canceled', NOW - 70 * DAY, NOW + 3 * DAY),
    sub('c', 'past_due', NOW - 40 * DAY, NOW - DAY, NOW + 3600_000),
  ];
  const m = monthsParts(rows, NOW);
  assert.equal(m.first + m.second + m.threeToFive + m.sixPlus, statusParts(rows, 3, NOW).subscribers);
});
