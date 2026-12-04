// 관리자 화면 시뮬레이션: 고객 유형별 더미를 연습 DB에 넣고, 관리자 화면이 쓰는 DB 함수·계산이 "정답"과 맞는지 여러 번 확인한다.
// 실행(proto 폴더에서): node scripts/admin-sim/simulate.mjs [돌릴 횟수=5] [고객 수=60]
// 팀 시험 DB·실서비스 DB에는 접속하지 않는다. 돌릴 때마다 새 연습 DB를 만들고 끝나면 버린다.
import { createPracticeDb, actAs } from './db.mjs';
import { CUSTOMER_TYPES, makeRandom, pickTypes } from './customers.mjs';
import { isLive, monthlyParts, statusParts, maskName, maskEmail } from '../../lib/admin/billing.ts';

const ROUNDS = Number(process.argv[2] ?? 5);
const PEOPLE = Number(process.argv[3] ?? 60);
const PRICE = 9900;
const LIMIT = { guestTotal: 3, member: 5, subscriber: 20, memberSaved: 3 };

async function runRound(seed) {
  const rand = makeRandom(seed);
  const { db } = await createPracticeDb();
  const truth = { refunds: 0, cancelReserved: 0, members: 0, withdrawn: 0, liveSubs: 0, paid: 0, failed: 0, aiToday: { guest: 0, member: 0, subscriber: 0, withdrawn: 0 }, aiPeople: { guest: new Set(), member: new Set(), subscriber: new Set() }, masked: 0, rejectedLong: 0, savedOverLimit: 0, optOut: 0 };
  const problems = [];
  const check = (ok, what) => { if (!ok) problems.push(what); };
  const q = async (sql, params = []) => (await db.query(sql, params)).rows;
  const tryCall = async (sql, params = []) => { try { return { ok: true, rows: await q(sql, params) }; } catch (e) { return { ok: false, error: e.message }; } };

  // 준비: 관리자 1명, 매물 12곳, 업종 1개
  await actAs(db, 'postgres');
  const admin = '00000000-0000-4000-8000-00000000ad01';
  await q("insert into auth.users(id, email) values ($1, 'admin@sim.test')", [admin]);
  await q("update public.profiles set role = 'admin' where id = $1", [admin]);
  const listings = [];
  for (let i = 0; i < 12; i += 1) {
    const row = await q(`insert into public.listings(source, source_listing_id, listing_data, content_hash)
      values ('sim', $1, $2, $1) returning id`, [`sim-${i}`, JSON.stringify({ gu: '중구', dong: `동${i}`, rent: 50 + i, deposit: 1000 })]);
    listings.push(row[0].id);
  }

  const people = pickTypes(rand, PEOPLE);
  let n = 0;
  for (const type of people) {
    n += 1;
    const id = `00000000-0000-4000-8000-${String(seed).padStart(4, '0')}${String(n).padStart(8, '0')}`;
    const t = CUSTOMER_TYPES[type];
    const guestHash = `guest-${seed}-${n}`.padEnd(20, 'x');

    if (t.guest) {
      // 비회원: AI를 1~6번 시도. 전체 3번까지만 되어야 한다.
      const tries = 1 + Math.floor(rand() * 6);
      let ok = 0;
      await actAs(db, 'service_role');
      for (let k = 0; k < tries; k += 1) {
        const r = await q("select public.ai_use('ai1_search_text', $1) as r", [guestHash]);
        if (r[0].r?.ok) ok += 1;
      }
      check(ok === Math.min(tries, LIMIT.guestTotal), `${type}: 비회원 AI ${tries}번 시도 → ${ok}번 성공(기대 ${Math.min(tries, LIMIT.guestTotal)})`);
      truth.aiToday.guest += ok;
      if (ok > 0) truth.aiPeople.guest.add(guestHash);
      continue;
    }

    // 회원 만들기(이상 데이터 유형은 이름·이메일이 없거나 아주 긺)
    await actAs(db, 'postgres');
    const meta = t.oddProfile ? { name: rand() < 0.5 ? '' : '🐭'.repeat(40) + '가'.repeat(200) } : { name: `고객${n}` };
    await q('insert into auth.users(id, email, raw_user_meta_data) values ($1, $2, $3)', [id, t.oddProfile && rand() < 0.5 ? null : `u${n}@sim.test`, JSON.stringify(meta)]);

    // 결제 유형
    let subscriber = false;
    if (t.pay) {
      await actAs(db, 'service_role');
      const orders = t.pay === 'renew' ? 2 : 1;
      for (let k = 0; k < orders; k += 1) {
        const orderId = `sim${seed}-${n}-${k}`;
        await q("select public.payment_create_order($1, $2, 'D:ON 구독 1개월')", [id, orderId]);
        if (t.pay === 'fail') {
          await q("select public.payment_mark_failed($1, null, 'REJECT_CARD_COMPANY', '카드 거절')", [orderId]);
          truth.failed += 1;
        } else {
          await q("select public.payment_complete($1, $2, '카드', now())", [orderId, `pk-${orderId}`]);
          truth.paid += 1;
        }
      }
      if (t.pay === 'expired') {
        // 지난달에 결제했고 이미 끝난 구독
        await actAs(db, 'postgres');
        await q("update public.subscriptions set current_period_start = now() - interval '40 days', current_period_end = now() - interval '10 days', status = 'expired' where user_id = $1", [id]);
      }
      if (t.pay === 'refund') {
        // 관리자가 환불 처리: 결제 기록은 canceled(승인 시각은 남음), 구독은 바로 끝남
        await actAs(db, 'postgres');
        await q("update public.payment_orders set status = 'canceled' where user_id = $1", [id]);
        await q("update public.subscriptions set status = 'expired', current_period_end = now() - interval '1 minute', current_period_start = now() - interval '1 day' where user_id = $1", [id]);
        truth.refunds += 1;
      }
      if (t.pay === 'canceled') {
        truth.cancelReserved += 1;
        // 해지 예약: 끝나는 날까지는 구독 회원
        await actAs(db, 'postgres');
        await q("update public.subscriptions set status = 'canceled', canceled_at = now() where user_id = $1", [id]);
      }
      subscriber = ['success', 'renew', 'canceled'].includes(t.pay);
      if (t.pay === 'renew') {
        await actAs(db, 'postgres');
        const len = (await q("select (current_period_end - current_period_start) >= interval '59 days' as two from public.subscriptions where user_id = $1", [id]))[0];
        check(len?.two === true, `${type}: 두 번 결제했는데 이용 기간이 2개월로 늘지 않음`);
      }
    }
    if (subscriber) truth.liveSubs += 1;
    const tier = subscriber ? 'subscriber' : 'member';

    // 행동: AI 사용
    const aiTries = t.aiHeavy ? (subscriber ? 25 : 8) : Math.floor(rand() * 3);
    let aiOk = 0;
    await actAs(db, 'authenticated', id);
    for (let k = 0; k < aiTries; k += 1) {
      const r = await tryCall("select public.ai_use('ai4_assistant') as r");
      if (r.ok && r.rows[0].r?.ok) aiOk += 1;
    }
    const cap = subscriber ? LIMIT.subscriber : LIMIT.member;
    check(aiOk === Math.min(aiTries, cap), `${type}: ${tier} AI ${aiTries}번 시도 → ${aiOk}번 성공(기대 ${Math.min(aiTries, cap)})`);

    // 행동: 담기
    if (t.saver) {
      let saved = 0;
      for (const listing of listings.slice(0, 6)) {
        const r = await tryCall('select public.saved_set($1, true) as r', [listing]);
        if (r.ok && r.rows[0].r?.ok !== false) saved += 1;
      }
      const expect = subscriber ? 6 : LIMIT.memberSaved;
      const real = (await q('select count(*)::int as c from public.saved_listings s join public.saved_lists l on l.id = s.list_id where l.user_id = $1', [id]))[0].c;
      check(real === expect, `${type}: ${tier} 담기 6번 → 실제 ${real}곳(기대 ${expect})`);
      if (!subscriber) truth.savedOverLimit += 1;
    }

    // 행동: 리뷰(개인정보 섞인 글, 600자 넘는 글 포함)
    if (t.reviewer || t.oddReview) {
      const text = t.oddReview
        ? (rand() < 0.5 ? '연락은 010-1234-5678 이나 me@test.com 으로 주세요 😀' : '긴글'.repeat(400))
        : (rand() < 0.5 ? '위치가 좋아요' : '임대료가 비싸요');
      const r = await tryCall("insert into public.listing_feedback(listing_id, rating, bad_reasons, review) values ($1, 'bad', '{rent_terms}', $2) returning review, masked_count", [listings[n % listings.length], text]);
      if (text.length > 600) {
        check(!r.ok, `${type}: 600자 넘는 리뷰가 저장됨`);
        if (!r.ok) truth.rejectedLong += 1;
      } else {
        check(r.ok, `${type}: 리뷰 저장 실패(${r.error})`);
        if (r.ok && /010-|@/.test(text)) {
          check(!/010-1234-5678|me@test\.com/.test(r.rows[0].review), `${type}: 리뷰에 개인정보가 그대로 남음`);
          truth.masked += 1;
        }
      }
    }

    // 메일 수신 거부
    if (t.mailOptOut) {
      await actAs(db, 'postgres');
      await q("insert into public.user_consents(user_id, consent_type, document_version) values ($1, 'email', 'sim')", [id]);
      await actAs(db, 'service_role');
      await tryCall('select public.mail_unsubscribe($1)', [id]);
      await actAs(db, 'postgres');
      const left = (await q("select count(*)::int as c from public.user_consents where user_id = $1 and consent_type = 'email' and withdrawn_at is null", [id]))[0].c;
      check(left === 0, `${type}: 수신 거부했는데 메일 동의가 남아 있음`);
      truth.optOut += 1;
    }

    // 탈퇴: AI 사용 기록은 "탈퇴" 묶음으로 남아야 한다
    if (t.withdraw) {
      await actAs(db, 'authenticated', id);
      const r = await tryCall("select public.withdraw_account('other') as r");
      check(r.ok, `${type}: 탈퇴 실패(${r.error})`);
      truth.withdrawn += 1;
      truth.aiToday.withdrawn += aiOk;
      if (subscriber) truth.liveSubs -= 1; // 탈퇴하면 구독 집계에서 빠지는지 아래에서 확인
    } else {
      truth.members += 1;
      truth.aiToday[tier] += aiOk;
      if (aiOk > 0) truth.aiPeople[tier].add(id);
    }
  }

  // ── 관리자 화면 검증 ─────────────────────────────────────────────
  // 1) 권한: 일반 회원·비회원은 관리자 정보를 못 봐야 한다
  const someMember = (await (async () => { await actAs(db, 'postgres'); return q("select id from public.profiles where role <> 'admin' and deleted_at is null limit 1"); })())[0]?.id;
  if (someMember) {
    await actAs(db, 'authenticated', someMember);
    check(!(await tryCall('select public.admin_ai_usage(14)')).ok, '권한: 일반 회원이 AI 사용량 화면 데이터를 봄');
    const others = await tryCall('select count(*)::int as c from public.payment_orders where user_id <> $1', [someMember]);
    check(!others.ok || others.rows[0].c === 0, '권한: 일반 회원이 남의 결제 기록을 봄');
  }
  await actAs(db, 'anon');
  check(!(await tryCall('select public.admin_ai_usage(14)')).ok, '권한: 비회원이 AI 사용량 화면 데이터를 봄');

  // 2) AI 사용량 화면
  await actAs(db, 'authenticated', admin);
  const ai = (await q('select public.admin_ai_usage(14) as r'))[0].r;
  const aiTotal = Object.values(truth.aiToday).reduce((a, b) => a + b, 0);
  check(ai.today === aiTotal, `AI 사용량: 오늘 합계 ${ai.today} (정답 ${aiTotal})`);
  for (const tier of ['guest', 'member', 'subscriber', 'withdrawn']) {
    const got = ai.tiers_today?.[tier]?.uses ?? 0;
    check(got === truth.aiToday[tier], `AI 사용량: ${tier} ${got}회 (정답 ${truth.aiToday[tier]})`);
  }
  for (const tier of ['guest', 'member', 'subscriber']) {
    const got = ai.tiers_today?.[tier]?.people ?? 0;
    check(got === truth.aiPeople[tier].size, `AI 사용량: ${tier} 사용자 ${got}명 (정답 ${truth.aiPeople[tier].size})`);
  }

  // 3) 구독·결제 화면(관리자 권한으로 화면과 같은 표를 읽고 화면 계산 코드를 그대로 씀)
  const subs = await q('select user_id, status, current_period_start::text, current_period_end::text, grace_until::text from public.subscriptions');
  const membersCount = (await q("select count(*)::int as c from public.profiles where deleted_at is null and role <> 'admin'"))[0].c;
  check(membersCount === truth.members, `사용자 현황: 회원 ${membersCount}명 (정답 ${truth.members})`);
  const now = Date.now();
  const iso = (v) => (v ? new Date(v).toISOString() : null);
  const rows = subs.map((s) => ({ ...s, current_period_start: iso(s.current_period_start), current_period_end: iso(s.current_period_end), grace_until: iso(s.grace_until) }));
  const liveRows = rows.filter((r) => isLive(r, now));
  check(liveRows.length === truth.liveSubs, `구독 현황: 지금 구독 중 ${liveRows.length}명 (정답 ${truth.liveSubs})`);
  const status = statusParts(rows, membersCount, now);
  check(status.subscribers === truth.liveSubs, `구독 현황: 화면의 구독 중 ${status.subscribers}명 (정답 ${truth.liveSubs})`);
  check(status.relaxed + status.endingSoon + status.cancelReserved === status.subscribers, '구독 현황: 여유+7일 안 만료+해지 예약 합이 구독 중과 다름');
  check(status.cancelReserved === truth.cancelReserved, `구독 현황: 해지 예약 ${status.cancelReserved}명 (정답 ${truth.cancelReserved})`);
  const orders = await q('select user_id, amount, status, fail_code, created_at::text, approved_at::text, updated_at::text from public.payment_orders');
  const monthly = monthlyParts(orders.map((o) => ({ ...o, created_at: iso(o.created_at), approved_at: iso(o.approved_at), updated_at: iso(o.updated_at) })), now, 3);
  check(monthly.total.payments === truth.paid, `결제 현황: 결제 ${monthly.total.payments}건 (정답 ${truth.paid}건)`);
  check(monthly.total.amount === truth.paid * PRICE, `결제 현황: 결제 금액 ${monthly.total.amount}원 (정답 ${truth.paid * PRICE}원)`);
  check(monthly.total.refund === truth.refunds * PRICE, `결제 현황: 환불 ${monthly.total.refund}원 (정답 ${truth.refunds * PRICE}원)`);
  check(monthly.total.net === (truth.paid - truth.refunds) * PRICE, `결제 현황: 순매출 ${monthly.total.net}원 (정답 ${(truth.paid - truth.refunds) * PRICE}원)`);
  check(monthly.total.failures === truth.failed, `결제 현황: 결제 실패 ${monthly.total.failures}건 (정답 ${truth.failed}건)`);
  for (const name of [null, '', '🐭'.repeat(40), '가'.repeat(300)]) {
    try { maskName(name); maskEmail(name); } catch (e) { problems.push(`결제 기록: 이름 가리기에서 오류(${String(name).slice(0, 10)}…)`); }
  }

  // 4) 리뷰 → 개선 후보 → 관리자 버튼
  await actAs(db, 'postgres');
  const cand = (await q("insert into public.improvement_candidates(source, group_key, title) values ('review', 'sim', '임대료가 비싸요') returning id"))[0].id;
  await actAs(db, 'authenticated', someMember);
  const denied = await tryCall("select public.improvement_review($1, 'adopted', null) as r", [cand]);
  check(!denied.ok || denied.rows[0].r?.ok === false, '관리자 버튼: 일반 회원이 개선 후보를 처리함');
  await actAs(db, 'authenticated', admin);
  const first = (await q("select public.improvement_review($1, 'adopted', null) as r", [cand]))[0].r;
  const second = (await q("select public.improvement_review($1, 'rejected', '중복') as r", [cand]))[0].r;
  const after = (await q('select status from public.improvement_candidates where id = $1', [cand]))[0].status;
  check(first.ok && after === 'adopted', `관리자 버튼: 채택 후 상태 ${after}`);
  check(!second.ok || after === 'adopted', '관리자 버튼: 이미 채택한 후보가 다시 반려됨(두 번 누르기)');

  await db.close();
  return { seed, people: people.length, truth, problems };
}

const summary = [];
for (let round = 1; round <= ROUNDS; round += 1) {
  const result = await runRound(round);
  summary.push(result);
  const { truth } = result;
  console.log(`\n[${round}회차] 고객 ${result.people}명 · 회원 ${truth.members} · 탈퇴 ${truth.withdrawn} · 구독 중 ${truth.liveSubs} · 결제 성공 ${truth.paid}/실패 ${truth.failed} · AI(비회원 ${truth.aiToday.guest}, 회원 ${truth.aiToday.member}, 구독 ${truth.aiToday.subscriber}, 탈퇴 ${truth.aiToday.withdrawn})`);
  console.log(result.problems.length === 0 ? '  ✅ 모든 확인 통과' : result.problems.map((p) => `  ❌ ${p}`).join('\n'));
}
const failed = summary.filter((r) => r.problems.length > 0).length;
console.log(`\n== ${ROUNDS}회 중 ${ROUNDS - failed}회 통과 ==`);
process.exitCode = failed ? 1 : 0;
