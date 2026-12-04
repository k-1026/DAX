// 대량 시험: 고객이 1천·5천·1만 명으로 늘었을 때 관리자 화면이 쓰는 DB 읽기가 얼마나 걸리는지,
// 그리고 Supabase의 "한 번에 최대 1,000줄" 제한 때문에 숫자가 잘리는 곳이 있는지 본다.
// 실행(proto 폴더에서): node scripts/admin-sim/scale.mjs [고객 수들=1000,5000,10000] [--index]
//   --index : 고치면 좋을 색인(index)을 연습 DB에만 추가하고 다시 재 본다(파일·팀 DB는 바꾸지 않음).
// 연습 DB(PGlite, 내 컴퓨터 메모리)만 쓴다. 팀 시험 DB·실서비스 DB에는 접속하지 않는다.
// 주의: PGlite는 실제 서버보다 느리다. 절대 시간보다 "고객이 늘 때 얼마나 같이 늘어나는지"를 본다.
import { createPracticeDb, actAs } from './db.mjs';
import { makeRandom } from './customers.mjs';

const SIZES = (process.argv.slice(2).find((a) => /^\d/.test(a)) ?? '1000,5000,10000').split(',').map(Number);
const WITH_INDEX = process.argv.includes('--index');
const MAX_ROWS = 1000; // Supabase 기본값(대시보드 Settings → API → Max rows)
const ADMIN = '00000000-0000-4000-8000-00000000ad01';

// 화면이 실제로 보내는 읽기(supabase-js 코드와 같은 조건)를 SQL로 옮긴 것. limit = 코드에 적힌 최대 줄 수.
const SCREEN_QUERIES = [
  { screen: '사용자 현황', what: '가입 시각(회원 전체)', limit: 20000,
    sql: "select created_at, role from public.profiles where deleted_at is null order by created_at desc limit 20000" },
  { screen: '사용자 현황', what: '지금 구독 중인 회원', limit: 5000,
    sql: "select user_id from public.subscriptions where (status in ('active','canceled') and current_period_end > now()) or (status = 'past_due' and grace_until > now()) limit 5000" },
  { screen: '사용자 현황', what: '탈퇴 사유', limit: 5000,
    sql: 'select reason_code, withdrawn_at from public.account_withdrawals order by withdrawn_at desc limit 5000' },
  { screen: '구독·결제', what: '구독 기록(끝난 것 포함)', limit: 5000,
    sql: 'select user_id, status, current_period_start, current_period_end, grace_until from public.subscriptions order by current_period_start desc limit 5000' },
  { screen: '구독·결제', what: '월별 결제(전체 주문)', limit: 20000,
    sql: 'select user_id, amount, status, fail_code, approved_at, created_at, updated_at from public.payment_orders order by created_at desc limit 20000' },
  { screen: '구독·결제', what: '결제 기록 1쪽(최근 30일)', limit: 20, count: true,
    sql: "select o.order_id, o.amount, o.status, o.created_at, p.display_name from public.payment_orders o left join public.profiles p on p.id = o.user_id where o.created_at >= now() - interval '30 days' order by o.created_at desc limit 20" },
  { screen: '메일', what: '최근 메일 발송(그래프용)', limit: 5000,
    sql: "select kind, status, created_at from public.email_sends where created_at >= now() - interval '14 days' order by created_at desc limit 5000" },
  { screen: '보정안', what: '나쁜 평가 사유', limit: 5000,
    sql: "select bad_reasons from public.listing_feedback where rating = 'bad' limit 5000" },
];

// 시험 결과를 보고 고치면 좋을 후보 색인. --index 일 때만 연습 DB에 추가한다.
const CANDIDATE_INDEXES = [
  'create index on public.ai_usage (used_on) where counted',
  'create index on public.payment_orders (created_at desc)',
  'create index on public.profiles (created_at desc) where deleted_at is null',
  'create index on public.email_sends (created_at desc)',
  'create index on public.account_withdrawals (withdrawn_at desc)',
];

async function fill(db, people, rand) {
  // 고객 구성(비율): 구독 15%(그중 1/3은 몇 달째 연장), 탈퇴 5%, 메일 동의 60%, AI는 하루에 회원 20%가 평균 2.5번
  const q = (sql, params) => db.query(sql, params);
  await actAs(db, 'postgres');
  await q("insert into auth.users(id, email) values ($1, 'admin@sim.test')", [ADMIN]);
  await q("update public.profiles set role = 'admin' where id = $1", [ADMIN]);
  await q(`insert into auth.users(id, email, raw_user_meta_data, created_at)
    select ('00000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid, 'u' || g || '@sim.test',
           jsonb_build_object('name', '고객' || g), now() - (random() * interval '180 days')
    from generate_series(1, $1) g`, [people]);
  await q("update public.profiles p set created_at = u.created_at, contact_email = u.email from auth.users u where u.id = p.id and p.id <> $1", [ADMIN]);

  // 매물·평가(나쁜 평가 사유 집계용)
  await q(`insert into public.listings(source, source_listing_id, listing_data, content_hash)
    select 'sim', 'sim-' || g, jsonb_build_object('gu','중구','dong','동' || g), 'h' || g from generate_series(1, 200) g`);

  // 구독과 결제: 구독자마다 1~6개월 결제(매달 1건), 일부는 실패·환불
  await q(`create temp table sim_subs as
    select p.id as user_id, 1 + floor(random() * 6)::int as months, random() as r
    from public.profiles p where p.id <> $1 and random() < 0.15`, [ADMIN]);
  await q(`insert into public.subscriptions(user_id, status, current_period_start, current_period_end, canceled_at)
    select user_id,
           case when r < 0.10 then 'expired' when r < 0.20 then 'canceled' else 'active' end,
           now() - (months * interval '30 days') + interval '1 day',
           case when r < 0.10 then now() - interval '2 days' else now() + interval '1 day' + (random() * interval '28 days') end,
           case when r >= 0.10 and r < 0.20 then now() end
    from sim_subs`);
  await q(`insert into public.payment_orders(order_id, user_id, amount, order_name, status, payment_key, approved_at, created_at, updated_at, fail_code)
    select 'sim-' || s.user_id || '-' || m, s.user_id, 9900, 'D:ON 구독 1개월',
           case when random() < 0.05 then 'failed' when random() < 0.02 then 'canceled' else 'paid' end,
           'pk-' || s.user_id || '-' || m,
           now() - (m * interval '30 days'), now() - (m * interval '30 days'), now() - (m * interval '30 days'), null
    from sim_subs s, generate_series(0, s.months - 1) m`);
  await q("update public.payment_orders set payment_key = null, approved_at = null, fail_code = 'REJECT_CARD_COMPANY' where status = 'failed'");

  // AI 사용: 최근 60일, 하루에 회원 20%가 1~4번(구독자 포함). 비회원도 하루 회원 수의 10%만큼.
  await q(`insert into public.ai_usage(user_id, feature, used_on, created_at)
    select p.id, case when random() < 0.5 then 'ai1_search_text' else 'ai4_assistant' end, d.day, d.day
    from public.profiles p
    cross join (select ((now() at time zone 'Asia/Seoul')::date - g) as day from generate_series(0, 59) g) d
    cross join lateral generate_series(1, 1 + floor(random() * 4)::int) k
    where p.id <> $1 and random() < 0.2`, [ADMIN]);
  await q(`insert into public.ai_usage(guest_hash, feature, used_on, created_at)
    select 'guest-' || lpad(g::text, 14, '0'), 'ai1_search_text', ((now() at time zone 'Asia/Seoul')::date - (g % 60)), now()
    from generate_series(1, $1 * 6) g`, [Math.ceil(people / 10)]);

  // 메일: 동의한 60%에게 8주 동안 주 1회
  await q(`insert into public.user_consents(user_id, consent_type, document_version)
    select id, 'email', 'sim' from public.profiles where id <> $1 and random() < 0.6`, [ADMIN]);
  await q(`insert into public.email_sends(user_id, kind, subject, status, created_at)
    select c.user_id, 'subscriber_batch', '이번 주 추천 매물', case when random() < 0.97 then 'sent' else 'failed' end, now() - (w * interval '7 days') - (random() * interval '1 day')
    from public.user_consents c, generate_series(0, 7) w where c.consent_type = 'email'`).catch((e) => console.log(`  (메일 기록은 건너뜀: ${e.message.slice(0, 80)})`));

  // 평가: 회원 30%가 매물 1곳에 평가
  await q(`insert into public.listing_feedback(user_id, listing_id, rating, bad_reasons)
    select x.id, (array_agg(l.id))[1 + floor(random() * 200)::int], x.rating,
           case when x.rating = 'bad' then '{rent_terms}'::text[] else '{}'::text[] end
    from (select id, case when random() < 0.6 then 'bad' else 'good' end as rating
          from public.profiles where id <> $1 and random() < 0.3) x
    cross join public.listings l group by x.id, x.rating`, [ADMIN]).catch((e) => console.log(`  (평가 기록은 건너뜀: ${e.message.slice(0, 80)})`));

  // 탈퇴 5%: 기록만 남기고 회원 정보는 지운 상태(실제 탈퇴 함수와 같은 결과)
  await q(`insert into public.account_withdrawals(reason_code, withdrawn_at)
    select (array['no_listing','poor_recommendation','hard_to_use','price','plan_changed','privacy','other'])[1 + floor(random()*7)::int],
           now() - random() * interval '90 days'
    from generate_series(1, $1) g`, [Math.ceil(people * 0.05)]);
  await q("update public.profiles set deleted_at = now() where id <> $1 and id in (select id from public.profiles where id <> $1 and random() < 0.05)", [ADMIN]);
  await q('analyze');

  const counts = (await q(`select
      (select count(*) from public.profiles where deleted_at is null and role <> 'admin')::int as members,
      (select count(*) from public.subscriptions)::int as subs,
      (select count(*) from public.payment_orders)::int as orders,
      (select count(*) from public.ai_usage)::int as ai,
      (select count(*) from public.email_sends)::int as mails,
      (select count(*) from public.listing_feedback)::int as feedback`)).rows[0];
  return counts;
}

async function timeIt(fn, times = 3) {
  const ms = [];
  let result;
  for (let i = 0; i < times; i += 1) {
    const t = performance.now();
    result = await fn();
    ms.push(performance.now() - t);
  }
  ms.sort((a, b) => a - b);
  return { ms: Math.round(ms[Math.floor(times / 2)]), result };
}

const report = [];
for (const people of SIZES) {
  const started = performance.now();
  const { db } = await createPracticeDb();
  const counts = await fill(db, people, makeRandom(people));
  if (WITH_INDEX) { await actAs(db, 'postgres'); for (const sql of CANDIDATE_INDEXES) await db.exec(sql); await db.exec('analyze'); }
  console.log(`\n=== 고객 ${people.toLocaleString()}명 ${WITH_INDEX ? '(색인 추가)' : ''} — 준비 ${Math.round((performance.now() - started) / 1000)}초 ===`);
  console.log(`  회원 ${counts.members.toLocaleString()} · 구독 기록 ${counts.subs.toLocaleString()} · 결제 ${counts.orders.toLocaleString()} · AI 사용 ${counts.ai.toLocaleString()} · 메일 ${counts.mails.toLocaleString()} · 평가 ${counts.feedback.toLocaleString()}`);

  // 관리자로 로그인한 상태(보안 규칙 RLS가 켜진 상태)로 잰다.
  await actAs(db, 'authenticated', ADMIN);
  const rows = [];
  for (const days of [14, 30, 90]) {
    const { ms } = await timeIt(() => db.query('select public.admin_ai_usage($1) as r', [days]));
    rows.push({ screen: 'AI 사용량', what: `집계 함수(${days}일)`, ms, got: '-', need: '-', cut: '' });
  }
  for (const item of SCREEN_QUERIES) {
    const { ms, result } = await timeIt(() => db.query(item.sql));
    const need = item.count
      ? '-'
      : (await db.query(`select count(*)::int as c from (${item.sql.replace(/ limit \d+$/, '')}) x`)).rows[0].c;
    const onSupabase = Math.min(result.rows.length, MAX_ROWS);
    const cut = need !== '-' && need > onSupabase ? `⚠️ ${need.toLocaleString()}줄 중 ${onSupabase.toLocaleString()}줄만 옴` : '';
    rows.push({ screen: item.screen, what: item.what, ms, got: result.rows.length, need, cut });
  }
  for (const r of rows) {
    console.log(`  ${r.ms.toString().padStart(6)}ms  [${r.screen}] ${r.what}${r.need !== '-' ? ` · 필요한 줄 ${r.need.toLocaleString()}` : ''} ${r.cut}`);
  }
  report.push({ people, counts, rows });
  await db.close();
}

console.log('\n== 요약: 고객 수별 시간(ms) ==');
const names = report[0].rows.map((r) => `[${r.screen}] ${r.what}`);
console.log(['항목'.padEnd(34), ...report.map((r) => `${r.people.toLocaleString()}명`.padStart(9))].join(''));
names.forEach((name, i) => console.log([name.padEnd(34), ...report.map((r) => String(r.rows[i].ms).padStart(9))].join('')));
const cuts = report.flatMap((r) => r.rows.filter((x) => x.cut).map((x) => `${r.people.toLocaleString()}명: [${x.screen}] ${x.what} ${x.cut}`));
console.log(cuts.length ? `\n== Supabase 1,000줄 제한에 걸리는 곳 ==\n${cuts.join('\n')}` : '\n1,000줄 제한에 걸리는 곳 없음');
