// 실행: node --test tests/admin-review-db.test.mjs
// 관리자 버튼(개선 후보 채택·보류·반려, 보정안 승인·반려) DB 함수 시험. 서비스 DB 접속 없음.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
const sql = (name) => readFile(new URL(`../supabase/migrations/${name}`, import.meta.url), 'utf8');

const BASE = [
  '20261118000100_profiles_consents.sql',
  '20261119000100_account_withdrawal.sql',
  '20261119000200_membership_tiers.sql',
  '20261119000300_agent_pipeline.sql',
  '20261119000400_mail.sql',
  '20261119000500_monitoring.sql',
  '20261119000600_listing_feedback.sql',
  '20261119000700_feedback_analysis.sql',
  '20261119000800_quality_reports.sql',
  '20261119000900_improvements.sql',
];

test('관리자 버튼: 개선 후보 처리, 보정안 승인', async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth;
    create table auth.users(id uuid primary key, raw_user_meta_data jsonb default '{}');
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema auth, public to anon, authenticated, service_role;
    grant execute on function auth.uid() to anon, authenticated, service_role;
  `);
  for (const name of [...BASE, '20261130071744_admin_review_actions.sql']) {
    await db.exec(await sql(name));
  }

  const admin = '00000000-0000-4000-8000-0000000000a1';
  const user = '00000000-0000-4000-8000-0000000000a2';
  await db.query('insert into auth.users(id) values ($1),($2)', [admin, user]);
  await db.query("update public.profiles set role = 'admin' where id = $1", [admin]);

  // 같은 문제는 열린 후보 1개만 허용되므로 group_key를 제목으로 다르게 준다.
  const cand = async (title) => {
    await db.exec('reset role');
    return (await db.query(
      "insert into public.improvement_candidates (source, group_key, title) values ('review', $1, $1) returning id", [title])).rows[0].id;
  };
  const c1 = await cand('필터 저장이 안 돼요');
  const c2 = await cand('지도가 느려요');
  const c3 = await cand('사진이 적어요');
  const cat = (await db.query("insert into public.business_categories (name) values ('카페') returning id")).rows[0].id;
  const p1 = (await db.query(
    "insert into public.weight_proposals (category_id, target_group, evidence) values ($1, 'cost', '{\"samples\":20}') returning id", [cat])).rows[0].id;

  async function as(role, id = null) {
    await db.exec('reset role');
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id ?? '']);
    await db.exec(`set role ${role}`);
  }
  const call = async (q, args = []) => (await db.query(`select ${q} as r`, args)).rows[0].r;
  const row = async (table, id) => {
    await db.exec('reset role');
    return (await db.query(`select * from public.${table} where id = $1`, [id])).rows[0];
  };

  await t.test('비로그인은 실행 불가', async () => {
    await as('anon');
    await assert.rejects(() => call("public.improvement_review($1,'adopted',null)", [c1]), /permission denied/);
    await assert.rejects(() => call("public.weight_proposal_review($1,'approved',null)", [p1]), /permission denied/);
  });

  await t.test('일반 회원은 바꿀 수 없다', async () => {
    await as('authenticated', user);
    assert.deepEqual(await call("public.improvement_review($1,'adopted',null)", [c1]), { ok: false, error: 'admin_only' });
    assert.deepEqual(await call("public.weight_proposal_review($1,'approved',null)", [p1]), { ok: false, error: 'admin_only' });
    assert.equal((await row('improvement_candidates', c1)).status, 'candidate');
  });

  await t.test('관리자가 채택하면 상태·처리자·시각이 남는다', async () => {
    await as('authenticated', admin);
    assert.deepEqual(await call("public.improvement_review($1,'adopted','이번 주에 고침')", [c1]), { ok: true, status: 'adopted' });
    const r = await row('improvement_candidates', c1);
    assert.equal(r.status, 'adopted');
    assert.equal(r.reason, '이번 주에 고침');
    assert.equal(r.reviewed_by, admin);
    assert.ok(r.reviewed_at);
  });

  await t.test('이미 채택·반려된 후보는 다시 바꿀 수 없다', async () => {
    await as('authenticated', admin);
    assert.deepEqual(await call("public.improvement_review($1,'rejected','실수')", [c1]), { ok: false, error: 'not_open' });
  });

  await t.test('반려는 이유가 꼭 있어야 한다', async () => {
    await as('authenticated', admin);
    assert.deepEqual(await call("public.improvement_review($1,'rejected','  ')", [c2]), { ok: false, error: 'reason_required' });
    assert.deepEqual(await call("public.improvement_review($1,'rejected','이미 빠름')", [c2]), { ok: true, status: 'rejected' });
  });

  await t.test('보류한 후보는 나중에 채택할 수 있다', async () => {
    await as('authenticated', admin);
    assert.deepEqual(await call("public.improvement_review($1,'held',null)", [c3]), { ok: true, status: 'held' });
    assert.deepEqual(await call("public.improvement_review($1,'adopted',null)", [c3]), { ok: true, status: 'adopted' });
  });

  await t.test('없는 상태 값은 막는다', async () => {
    await as('authenticated', admin);
    const c4 = await cand('기타');
    await as('authenticated', admin);
    assert.deepEqual(await call("public.improvement_review($1,'candidate',null)", [c4]), { ok: false, error: 'bad_status' });
  });

  await t.test('보정안 승인·반려는 대기 중일 때만, 반려는 이유 필수', async () => {
    await as('authenticated', admin);
    assert.deepEqual(await call("public.weight_proposal_review($1,'rejected','')", [p1]), { ok: false, error: 'reason_required' });
    assert.deepEqual(await call("public.weight_proposal_review($1,'approved','팀 답 반영')", [p1]), { ok: true, status: 'approved' });
    const r = await row('weight_proposals', p1);
    assert.equal(r.reviewed_by, admin);
    assert.equal(r.review_reason, '팀 답 반영');
    await as('authenticated', admin);
    assert.deepEqual(await call("public.weight_proposal_review($1,'rejected','바꿈')", [p1]), { ok: false, error: 'not_pending' });
  });

  await t.test('이유는 300자까지만 저장', async () => {
    const c5 = await cand('긴 이유');
    await as('authenticated', admin);
    await call("public.improvement_review($1,'held',$2)", [c5, 'ㄱ'.repeat(500)]);
    assert.equal((await row('improvement_candidates', c5)).reason.length, 300);
  });
});
