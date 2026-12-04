import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isLive, kstToday, maskEmail, maskName, payerLabel, monthKey, monthlyParts, monthsBetween, monthsParts, orderTail, recordRange, recordView, shiftMonth, statusParts } from '../lib/admin/billing.ts';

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

test('지금 상태: 한 사람은 한 번만 세고, 해지 예약을 먼저 가른 뒤 7일 안 만료·여유 있음으로 나눈다', () => {
  const rows = [
    sub('u1', 'active', NOW - 10 * DAY, NOW + 20 * DAY),
    sub('u2', 'canceled', NOW - 25 * DAY, NOW + 5 * DAY), // 해지 예약 + 7일 안 종료
    sub('u3', 'active', NOW - 70 * DAY, NOW + 3 * DAY + 20 * DAY), // 3개월째(9월→12월)
    sub('u3', 'expired', NOW - 200 * DAY, NOW - 150 * DAY), // 예전 기록은 세지 않음
    sub('u4', 'active', NOW - 40 * DAY, NOW - DAY), // 이미 끝남
  ];
  const s = statusParts(rows, 10, NOW);
  assert.deepEqual(s, { members: 10, subscribers: 3, relaxed: 2, endingSoon: 0, cancelReserved: 1, longTerm: 1 });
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

// ③ 월별 결제·수익 -------------------------------------------------------
const order = (user_id, status, at, extra = {}) => ({
  user_id, amount: 9900, status, fail_code: null,
  approved_at: status === 'paid' || status === 'canceled' ? at : null, created_at: at, updated_at: at, ...extra,
});

test('달 이름은 한국 시간 기준이고, 앞뒤 달로 옮길 수 있다', () => {
  assert.equal(monthKey('2026-11-30T16:00:00Z'), '2026-12'); // 한국 12/1 01:00
  assert.equal(shiftMonth('2026-01', -1), '2025-12');
  assert.equal(shiftMonth('2026-11', 2), '2027-01');
});

test('월별: 신규·복귀·연장, 연장률 분모, 실패·미완료 구분, 환불·순수익', () => {
  const orders = [
    // 10월: a, b 처음 결제(신규) / c 실패(카드 거절) / d 결제창에서 직접 취소(미완료: 세지 않음)
    order('a', 'paid', '2026-10-05T03:00:00Z'),
    order('b', 'paid', '2026-10-10T03:00:00Z'),
    order('c', 'failed', '2026-10-11T03:00:00Z', { fail_code: 'REJECT_CARD_COMPANY' }),
    order('d', 'failed', '2026-10-12T03:00:00Z', { fail_code: 'PAY_PROCESS_CANCELED' }),
    order('e', 'ready', '2026-10-13T03:00:00Z'),
    // 11월: a 연장(2번 결제해도 1명) / e 신규 / b는 안 함
    order('a', 'paid', '2026-11-04T03:00:00Z'),
    order('a', 'paid', '2026-11-20T03:00:00Z'),
    order('e', 'paid', '2026-11-21T03:00:00Z'),
    // 12월: b 복귀(10월엔 했지만 11월엔 안 함) / e 결제 후 환불
    order('b', 'paid', '2026-12-01T00:30:00Z'),
    order('e', 'canceled', '2026-12-01T00:40:00Z', { approved_at: '2026-12-01T00:40:00Z', updated_at: '2026-12-01T01:00:00Z' }),
  ];
  const p = monthlyParts(orders, NOW, 3);
  assert.equal(p.firstKey, '2026-10');
  assert.deepEqual(p.rows.map((row) => row.key), ['2026-12', '2026-11', '2026-10']);
  const [dec, nov, oct] = p.rows;
  assert.deepEqual(
    { ...oct },
    { key: '2026-10', current: false, payments: 2, payers: 2, newcomers: 2, returners: 0, renewals: 0, prevPayers: null, churned: null, failures: 1, amount: 19800, refund: 0, net: 19800 },
  );
  assert.deepEqual(
    { payments: nov.payments, payers: nov.payers, newcomers: nov.newcomers, returners: nov.returners, renewals: nov.renewals, prevPayers: nov.prevPayers, churned: nov.churned },
    { payments: 3, payers: 2, newcomers: 1, returners: 0, renewals: 1, prevPayers: 2, churned: 1 },
  );
  assert.deepEqual(
    { current: dec.current, churned: dec.churned, payers: dec.payers, newcomers: dec.newcomers, returners: dec.returners, renewals: dec.renewals, amount: dec.amount, refund: dec.refund, net: dec.net },
    { current: true, churned: null, payers: 2, newcomers: 0, returners: 1, renewals: 1, amount: 19800, refund: 9900, net: 9900 },
  );
  assert.deepEqual(p.total, { payments: 7, payers: 3, newcomers: 3, returners: 1, renewals: 2, churned: 1, failures: 1, amount: 69300, refund: 9900, net: 59400, deletedPayments: 0 });
});

test('월별: 결제 기록이 시작된 달보다 앞은 표에 넣지 않고, 기록이 없으면 빈 표', () => {
  const orders = [order('a', 'paid', '2026-11-04T03:00:00Z')];
  assert.deepEqual(monthlyParts(orders, NOW, 12).rows.map((row) => row.key), ['2026-12', '2026-11']);
  assert.deepEqual(monthlyParts([], NOW, 3), { rows: [], firstKey: null, total: { payments: 0, payers: 0, newcomers: 0, returners: 0, renewals: 0, churned: 0, failures: 0, amount: 0, refund: 0, net: 0, deletedPayments: 0 } });
});

test('지금 상태: 해지한 사람은 7일 안에 끝나도 해지 예약에만 들어가고, 세 무리를 더하면 구독 중', () => {
  const rows = [
    sub('relaxed', 'active', NOW - 10 * DAY, NOW + 20 * DAY),
    sub('soon', 'active', NOW - 27 * DAY, NOW + 3 * DAY),
    sub('soon2', 'past_due', NOW - 40 * DAY, NOW - DAY, NOW + 3600_000),
    sub('cancelFar', 'canceled', NOW - 15 * DAY, NOW + 15 * DAY),
    sub('cancelSoon', 'canceled', NOW - 28 * DAY, NOW + 2 * DAY),
  ];
  const s = statusParts(rows, 5, NOW);
  assert.equal(s.relaxed, 1);
  assert.equal(s.endingSoon, 2);
  assert.equal(s.cancelReserved, 2);
  assert.equal(s.relaxed + s.endingSoon + s.cancelReserved, s.subscribers);
});

// ④ 결제 기록 -------------------------------------------------------
test('이름 가리기: 가운데를 가리고, 없으면 이름 미등록', () => {
  assert.equal(maskName('김서연'), '김*연');
  assert.equal(maskName('남궁민수'), '남**수');
  assert.equal(maskName('홍길'), '홍*');
  assert.equal(maskName('A'), '*');
  assert.equal(maskName('  '), '');
  assert.equal(maskName(null), '');
  assert.equal(maskEmail('abcdef@example.com'), 'ab***@');
  assert.equal(maskEmail('ab@example.com'), 'a***@');
  assert.equal(maskEmail(null), '');
  const uid = '11111111-2222-3333-4444-55555555a1b2';
  assert.equal(payerLabel({ user_id: uid, profiles: { display_name: '김서연', contact_email: 'abcdef@example.com' } }), '김*연');
  assert.equal(payerLabel({ user_id: uid, profiles: { display_name: null, contact_email: 'abcdef@example.com' } }), 'ab***@');
  assert.equal(payerLabel({ user_id: uid, profiles: { display_name: ' ', contact_email: null } }), '회원 ···a1b2');
  assert.equal(payerLabel({ user_id: uid, profiles: null }), '회원 ···a1b2');
});

test('주문 번호는 끝 4자리만', () => {
  assert.equal(orderTail('DON-20261201-AB4821'), '···4821');
});

test('상태: 실패와 미완료를 가르고, 사유는 상태와 같은 말을 되풀이하지 않는다', () => {
  const at = (minAgo) => new Date(NOW - minAgo * 60_000).toISOString();
  const v = (status, fail_code, fail_message, minAgo) => recordView({ status, fail_code, fail_message, created_at: at(minAgo) }, NOW);
  assert.deepEqual([v('paid', null, null, 5).label, v('paid', null, null, 5).reason], ['성공', '']);
  // 카드사 거절·승인 단계 실패 → 실패, 사유 = 토스 메시지 그대로
  assert.deepEqual([v('failed', 'REJECT_CARD_COMPANY', '잔액이 부족합니다.', 5).label, v('failed', 'REJECT_CARD_COMPANY', '잔액이 부족합니다.', 5).reason], ['실패', '잔액이 부족합니다.']);
  assert.deepEqual([v('failed', 'AMOUNT_MISMATCH', '금액 불일치', 5).label, v('failed', 'AMOUNT_MISMATCH', '금액 불일치', 5).reason], ['실패', '금액 불일치']);
  // 결제 설정 오류
  assert.deepEqual([v('failed', 'PAY_PROCESS_ABORTED', '...', 5).label, v('failed', 'PAY_PROCESS_ABORTED', '...', 5).reason], ['실패', '결제 설정 오류']);
  // 사용자 취소 → 미완료
  assert.deepEqual([v('failed', 'PAY_PROCESS_CANCELED', '사용자가 결제를 취소하였습니다', 5).label, v('failed', 'PAY_PROCESS_CANCELED', 'x', 5).reason], ['미완료', '사용자 취소']);
  // 기록 없이 30분 경과 → 미완료 / 30분 전이면 결제 중
  assert.deepEqual([v('ready', null, null, 45).label, v('ready', null, null, 45).reason], ['미완료', '결제창 이탈 (사유 기록 없음)']);
  assert.deepEqual([v('ready', null, null, 5).label, v('ready', null, null, 5).reason], ['결제 중', '']);
  const refund = v('canceled', null, null, 5);
  assert.deepEqual([refund.label, refund.amountStyle], ['환불', 'negative']);
  // 상태 칸과 사유 칸이 같은 말이 되는 경우가 없다
  for (const row of [v('failed', 'PAY_PROCESS_CANCELED', '', 5), v('ready', null, null, 45), v('failed', 'PAY_PROCESS_ABORTED', '', 5)]) assert.notEqual(row.label, row.reason);
});

test('기간: 기본은 최근 30일(오늘 포함), 틀린 값은 무시, 순서가 뒤집히면 바꾼다', () => {
  assert.equal(kstToday(NOW), '2026-12-01');
  const def = recordRange(undefined, undefined, NOW);
  assert.deepEqual([def.from, def.to], ['2026-11-02', '2026-12-01']);
  assert.equal(def.toMsExclusive - def.fromMs, 30 * DAY);
  assert.deepEqual([recordRange('abc', '2026-11-30', NOW).from, recordRange('abc', '2026-11-30', NOW).to], ['2026-11-02', '2026-11-30']);
  const swapped = recordRange('2026-11-20', '2026-11-10', NOW);
  assert.deepEqual([swapped.from, swapped.to], ['2026-11-10', '2026-11-20']);
  assert.equal(new Date(swapped.fromMs).toISOString(), '2026-11-09T15:00:00.000Z'); // 한국 11/10 0시
});

test('월별 결제 실패: 실패만 세고 미완료(사용자 취소)는 빼며, 결제 설정 오류는 실패로 센다', () => {
  const at = '2026-11-10T03:00:00Z';
  const orders = [
    order('a', 'failed', at, { fail_code: 'REJECT_CARD_COMPANY' }),
    order('b', 'failed', at, { fail_code: 'PAY_PROCESS_ABORTED' }),
    order('c', 'failed', at, { fail_code: 'PAY_PROCESS_CANCELED' }),
    order('d', 'ready', at),
    order('e', 'paid', at),
  ];
  const nov = monthlyParts(orders, NOW, 3).rows.find((row) => row.key === '2026-11');
  assert.equal(nov.failures, 2);
});

test('누적 줄: 같은 사람은 여러 달 결제해도 한 번만 센다', () => {
  // a: 9·10·11·12월 연속(연장 3번) / b: 9월 → 11월 복귀 → 12월 연장
  const orders = [
    order('a', 'paid', '2026-09-05T03:00:00Z'),
    order('a', 'paid', '2026-10-05T03:00:00Z'),
    order('a', 'paid', '2026-11-05T03:00:00Z'),
    order('a', 'paid', '2026-12-01T00:30:00Z'),
    order('b', 'paid', '2026-09-10T03:00:00Z'),
    order('b', 'paid', '2026-11-10T03:00:00Z'),
    order('b', 'paid', '2026-12-01T00:40:00Z'),
  ];
  const t = monthlyParts(orders, NOW, 12).total;
  assert.equal(t.payments, 7);
  assert.equal(t.payers, 2);
  assert.equal(t.newcomers, 2);
  assert.equal(t.returners, 1); // b
  assert.equal(t.renewals, 2); // a, b (a는 3번 연장했어도 1명)
});

test('이탈: 지난달 결제했지만 이번 달 안 한 사람, 누적은 달마다 더하고 나중에 돌아오면 복귀', () => {
  // a: 9·10·11월 / b: 9월 → 10월 이탈 → 11월 복귀 / c: 9·10월 → 11월 이탈
  const orders = [
    order('a', 'paid', '2026-09-05T03:00:00Z'), order('b', 'paid', '2026-09-06T03:00:00Z'), order('c', 'paid', '2026-09-07T03:00:00Z'),
    order('a', 'paid', '2026-10-05T03:00:00Z'), order('c', 'paid', '2026-10-07T03:00:00Z'),
    order('a', 'paid', '2026-11-05T03:00:00Z'), order('b', 'paid', '2026-11-06T03:00:00Z'),
  ];
  const p = monthlyParts(orders, NOW, 12);
  const byKey = Object.fromEntries(p.rows.map((row) => [row.key, row]));
  assert.equal(byKey['2026-09'].churned, null); // 첫 달
  assert.equal(byKey['2026-10'].churned, 1); // b
  assert.equal(byKey['2026-11'].churned, 1); // c
  assert.equal(byKey['2026-11'].returners, 1); // b 복귀
  assert.equal(byKey['2026-11'].churned, byKey['2026-11'].prevPayers - byKey['2026-11'].renewals);
  assert.equal(byKey['2026-12'].churned, null); // 진행 중
  assert.equal(p.total.churned, 2);
});

test('탈퇴한 회원(회원 연결이 빈 결제 기록): 사람 수에서 빼고 결제 건수로 따로, 돈은 그대로 센다', () => {
  const orders = [
    order('a', 'paid', '2026-11-05T03:00:00Z'),
    order(null, 'paid', '2026-11-06T03:00:00Z'),
    order(null, 'paid', '2026-11-07T03:00:00Z'),
    order(null, 'paid', '2026-12-01T00:30:00Z'),
  ];
  const p = monthlyParts(orders, NOW, 3);
  const nov = p.rows.find((row) => row.key === '2026-11');
  assert.equal(nov.payers, 1);
  assert.equal(nov.payments, 3);
  assert.equal(p.total.payers, 1);
  assert.equal(p.total.deletedPayments, 3);
  assert.equal(p.total.amount, 4 * 9900);
});

test('결제 기록: 탈퇴한 회원은 "탈퇴한 회원"으로 보여 준다', () => {
  assert.equal(payerLabel({ user_id: null, profiles: null }), '탈퇴한 회원');
});
