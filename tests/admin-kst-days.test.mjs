import { test } from 'node:test';
import assert from 'node:assert/strict';
import { kstDaysSince, kstMonthDay } from '../lib/admin/kst-days.ts';

test('마지막 갱신 "오늘/며칠 전"은 24시간이 아니라 한국 날짜로 센다', () => {
  const last = new Date('2026-12-03T09:01:00Z'); // 한국 시간 12/3 18:01
  assert.equal(kstDaysSince(last, Date.parse('2026-12-03T14:59:00Z')), 0); // 12/3 23:59 → 오늘
  assert.equal(kstDaysSince(last, Date.parse('2026-12-03T15:00:00Z')), 1); // 12/4 00:00 → 1일 전
  assert.equal(kstDaysSince(last, Date.parse('2026-12-04T01:00:00Z')), 1); // 12/4 10:00 (16시간 뒤) → 1일 전
  assert.equal(kstDaysSince(last, Date.parse('2026-12-07T00:00:00Z')), 4);
  assert.equal(kstDaysSince(last, Date.parse('2026-12-01T00:00:00Z')), 0); // 미래 시각은 0
});

test('날짜 글자는 한국 날짜로 쓴다', () => {
  assert.equal(kstMonthDay(new Date('2026-12-03T09:01:00Z')), '12/3');
  assert.equal(kstMonthDay(new Date('2026-12-03T16:30:00Z')), '12/4'); // 한국 시간 12/4 01:30
});
