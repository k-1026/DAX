// 실행: node --test tests/alerts-db.test.mjs
// 개발 의존성 @electric-sql/pglite 사용. 서비스 DB 접속 없음.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
const sql = (name) => readFile(new URL(`../supabase/migrations/${name}`, import.meta.url), 'utf8');
const rollback = (name) => readFile(new URL(`../supabase/rollback/${name}`, import.meta.url), 'utf8');

test('알림함: 주간 알림 만들기·내 알림·읽음 표시', async (t) => {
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
  for (const name of [
    '20261118000100_profiles_consents.sql', '20261119000200_membership_tiers.sql',
    '20261119000300_agent_pipeline.sql', '20261119000400_mail.sql', '20261130160000_alerts.sql',
  ]) {
    await db.exec(await sql(name));
  }

  const member = '00000000-0000-4000-8000-0000000000a1';   // 조건 저장 + 담기
  const plain = '00000000-0000-4000-8000-0000000000a2';    // 아무것도 안 함
  const other = '00000000-0000-4000-8000-0000000000a3';    // 다른 구 조건
  const L = (n) => `20000000-0000-4000-8000-00000000000${n}`;
  await db.query('insert into auth.users(id) values ($1),($2),($3)', [member, plain, other]);

  const listing = (id, i, gu, rent, status = 'active', publicAt = '-2 days') =>
    db.query(`insert into public.listings(id,source,source_listing_id,content_hash,listing_data,status,public_at)
      values ($1,'naver-test',$2,'h',$3::jsonb,$4,now() + $5::interval)`,
      [id, String(i), JSON.stringify({ gu, dong: '동인동', floor: '1층', rent, deposit: 1000, area_m2: 40 }), status, publicAt]);
  await listing(L(1), 1, '중구', 50);                       // 이번 주 새 매물 (조건 맞음)
  await listing(L(2), 2, '중구', 40);                       // 이번 주 새 매물 (조건 맞음, 더 저렴)
  await listing(L(3), 3, '중구', 60, 'active', '+1 day');   // 선공개 중(아직 일반 공개 전)
  await listing(L(4), 4, '중구', 70);                       // 담은 매물, 가격 변경
  await listing(L(5), 5, '중구', 80, 'sold_out');           // 담은 매물, 거래 완료
  await listing(L(6), 6, '중구', 90);                       // 지난주 새 매물 (기간 밖)
  const version = (id, type, ago, fields = null) =>
    db.query(`insert into public.listing_versions(listing_id,change_type,changed_fields,created_at)
      values ($1,$2,$3::jsonb,now() - $4::interval)`, [id, type, fields && JSON.stringify(fields), ago]);
  await version(L(1), 'new', '1 day');
  await version(L(2), 'new', '2 days');
  await version(L(3), 'new', '1 hour');
  await version(L(4), 'changed', '3 days', ['rent']);
  await version(L(5), 'changed', '1 day', ['status']);
  await version(L(6), 'new', '10 days');

  await db.query(`insert into public.user_preferences(user_id,filters) values ($1,'{"gu":["중구"]}'),($2,'{"gu":["수성구"]}')`, [member, other]);
  const list = (await db.query(`insert into public.saved_lists(user_id) values ($1) returning id`, [member])).rows[0].id;
  await db.query(`insert into public.saved_listings(list_id,listing_id) values ($1,$2),($1,$3)`, [list, L(4), L(5)]);

  async function as(role, id = null) {
    await db.exec('reset role');
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id ?? '']);
    await db.exec(`set role ${role}`);
  }
  const call = async (q, args = []) => (await db.query(`select ${q} as r`, args)).rows[0].r;

  await t.test('회원·비로그인은 주간 알림을 직접 만들 수 없다', async () => {
    await as('authenticated', member);
    await assert.rejects(() => call('public.notifications_build_weekly()'), /permission denied/);
    await as('anon');
    await assert.rejects(() => call('public.my_notifications()'), /permission denied/);
  });

  await t.test('서버가 주간 알림을 만들면 소식이 있는 회원에게만 한 건씩', async () => {
    await as('service_role');
    const r = await call('public.notifications_build_weekly()');
    assert.equal(r.created, 1);
  });

  await t.test('알림 내용: 조건 맞는 새 매물(선공개·지난주 제외), 담은 매물 변경·거래 완료', async () => {
    await as('authenticated', member);
    const mine = await call('public.my_notifications()');
    assert.equal(mine.ok, true);
    assert.equal(mine.unread, 1);
    assert.equal(mine.items.length, 1);
    const p = mine.items[0].payload;
    assert.equal(p.new_total, 2);
    assert.deepEqual(p.new.map((x) => x.listing_id), [L(2), L(1)]);  // 월세 낮은 순
    assert.deepEqual(p.changed.map((x) => x.listing_id), [L(4)]);
    assert.deepEqual(p.changed[0].fields, ['rent']);
    assert.deepEqual(p.sold.map((x) => x.listing_id), [L(5)]);
    assert.equal(await call('public.my_unread_notifications()'), 1);
  });

  await t.test('소식이 없는 회원은 알림이 없고, 다른 회원 알림은 볼 수 없다', async () => {
    for (const id of [plain, other]) {
      await as('authenticated', id);
      const mine = await call('public.my_notifications()');
      assert.equal(mine.items.length, 0);
      assert.equal(mine.unread, 0);
      assert.equal((await db.query('select count(*)::int as n from public.notifications')).rows[0].n, 0);
    }
  });

  await t.test('같은 주에 다시 실행해도 중복으로 만들지 않는다', async () => {
    await as('service_role');
    assert.equal((await call('public.notifications_build_weekly()')).created, 0);
  });

  await t.test('읽음 표시: 다른 회원은 못 바꾸고, 본인은 모두 읽음', async () => {
    await as('authenticated', member);
    const id = (await call('public.my_notifications()')).items[0].id;
    await as('authenticated', plain);
    assert.equal((await call('public.notification_mark_read($1)', [id])).updated, 0);
    await as('authenticated', member);
    assert.equal(await call('public.my_unread_notifications()'), 1);
    assert.equal((await call('public.notification_mark_read()')).updated, 1);
    assert.equal(await call('public.my_unread_notifications()'), 0);
  });

  await t.test('주간 실행 첫 단계가 알림 만들기', async () => {
    await db.exec('reset role');
    const run = await call('public.weekly_start_run()');
    const steps = (await db.query('select step_key from public.agent_steps where run_id=$1 order by step_order', [run])).rows;
    assert.equal(steps[0].step_key, 'alerts_weekly');
    assert.equal(steps.length, 7);
  });

  await t.test('되돌리기 파일이 깨끗하게 실행된다', async () => {
    await db.exec('reset role');
    await db.exec(await rollback('20261130160000_alerts_rollback.sql'));
    assert.equal((await db.query("select to_regclass('public.notifications') as t")).rows[0].t, null);
    await db.exec('delete from public.agent_runs');  // 주간 실행은 동시에 하나만 가능
    const run = await call('public.weekly_start_run()');
    const first = (await db.query('select step_key from public.agent_steps where run_id=$1 order by step_order limit 1', [run])).rows[0];
    assert.equal(first.step_key, 'feedback_classify');
  });
});
