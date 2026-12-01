// 실행: node --test tests/browser-alerts-db.test.mjs
// 개발 의존성 @electric-sql/pglite 사용. 서비스 DB 접속 없음.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
const sql = (name) => readFile(new URL(`../supabase/migrations/${name}`, import.meta.url), 'utf8');
const rollback = (name) => readFile(new URL(`../supabase/rollback/${name}`, import.meta.url), 'utf8');

test('브라우저 알림: 켜기·끄기, 구독 회원 새 매물 알림 대상', async (t) => {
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
    '20261119000300_agent_pipeline.sql', '20261119000400_mail.sql', '20261201120000_browser_alerts.sql',
    '20261201143000_browser_alerts_listing.sql',
  ]) {
    await db.exec(await sql(name));
  }

  const sub = '00000000-0000-4000-8000-0000000000b1';    // 구독 + 중구 조건 + 알림 켬
  const free = '00000000-0000-4000-8000-0000000000b2';   // 무료 + 중구 조건 + 알림 켬
  const other = '00000000-0000-4000-8000-0000000000b3';  // 구독 + 수성구 조건 + 알림 켬
  const quiet = '00000000-0000-4000-8000-0000000000b4';  // 구독 + 중구 조건 + 알림 안 켬
  const E = (n) => `https://push.example.com/send/${n}`;
  const L = (n) => `30000000-0000-4000-8000-00000000000${n}`;
  await db.query('insert into auth.users(id) values ($1),($2),($3),($4)', [sub, free, other, quiet]);
  for (const id of [sub, other, quiet]) {
    await db.query(`insert into public.subscriptions(user_id,status,current_period_start,current_period_end)
      values ($1,'active',now()-interval '1 day',now()+interval '1 day')`, [id]);
  }
  await db.query(`insert into public.user_preferences(user_id,filters) values
    ($1,'{"gu":["중구"]}'),($2,'{"gu":["중구"]}'),($3,'{"gu":["수성구"]}'),($4,'{"gu":["중구"]}')`,
    [sub, free, other, quiet]);

  const batch = (await db.query(`insert into public.ingest_batches(source,row_count) values ('test',3) returning id`)).rows[0].id;
  const run = (await db.query(`insert into public.agent_runs(run_type,batch_id) values ('refresh',$1) returning id`, [batch])).rows[0].id;
  const listing = (id, i, gu, rent, status = 'active') =>
    db.query(`insert into public.listings(id,source,source_listing_id,content_hash,listing_data,status)
      values ($1,'naver-test',$2,'h',$3::jsonb,$4)`,
      [id, String(i), JSON.stringify({ gu, dong: '동인동', floor: '1층', rent, deposit: 1000 }), status]);
  await listing(L(1), 1, '중구', 50);
  await listing(L(2), 2, '중구', 30);
  await listing(L(3), 3, '중구', 20, 'sold_out');   // 거래 완료라 제외
  for (const id of [L(1), L(2), L(3)]) {
    await db.query(`insert into public.listing_versions(listing_id,batch_id,change_type) values ($1,$2,'new')`, [id, batch]);
  }

  async function as(role, id = null) {
    await db.exec('reset role');
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id ?? '']);
    await db.exec(`set role ${role}`);
  }
  const call = async (q, args = []) => (await db.query(`select ${q} as r`, args)).rows[0].r;
  const subscribe = (id, n) => as('authenticated', id).then(() =>
    call('public.push_subscribe($1,$2,$3)', [E(n), 'key-' + n, 'auth-' + n]));

  await t.test('비로그인은 켤 수 없고, 회원은 표를 직접 읽거나 쓸 수 없다', async () => {
    await as('anon');
    await assert.rejects(() => call('public.push_subscribe($1,$2,$3)', [E(0), 'k', 'a']), /permission denied/);
    await as('authenticated', free);
    await assert.rejects(() => db.query('select * from public.push_subscriptions'), /permission denied/);
    await assert.rejects(() => call('public.push_collect_batch($1)', [run]), /permission denied/);
    await assert.rejects(() => call('public.push_mark_result($1)', [E(1)]), /permission denied/);
  });

  await t.test('알림 켜기: 로그인 회원 누구나, 잘못된 주소는 거절', async () => {
    assert.equal((await subscribe(sub, 1)).ok, true);
    assert.equal((await subscribe(free, 2)).ok, true);
    assert.equal((await subscribe(other, 3)).ok, true);
    await as('authenticated', sub);
    assert.equal((await call('public.push_subscribe($1,$2,$3)', ['http://x', 'k', 'a'])).error, 'invalid');
    assert.equal((await call('public.push_subscribe($1,$2,$3)', [E(9), '', 'a'])).error, 'invalid');
  });

  await t.test('같은 브라우저를 다시 켜도 한 줄, 내 목록에는 내 것만', async () => {
    assert.equal((await subscribe(sub, 1)).ok, true);
    await as('authenticated', sub);
    const mine = await call('public.my_push_targets()');
    assert.deepEqual(mine.map((x) => x.endpoint), [E(1)]);
    await as('authenticated', quiet);
    assert.deepEqual(await call('public.my_push_targets()'), []);
  });

  await t.test('새 매물 알림 대상: 구독 + 조건 맞는 새 매물 + 알림 켬', async () => {
    await as('service_role');
    const list = await call('public.push_collect_batch($1)', [run]);
    assert.equal(list.length, 1);                  // 무료·다른 구·알림 안 켬은 제외
    assert.equal(list[0].user_id, sub);
    assert.equal(list[0].endpoint, E(1));
    assert.equal(list[0].new_total, 2);            // 거래 완료 제외
    assert.equal(list[0].top.rent, 30);            // 월세 낮은 매물 대표
    assert.equal(list[0].top_id, L(2));            // 누르면 갈 대표 매물 번호
  });

  await t.test('회원은 새 버전 함수도 직접 부를 수 없다(권한 유지)', async () => {
    await as('authenticated', sub);
    await assert.rejects(() => call('public.push_collect_batch($1)', [run]), /permission denied/);
  });

  await t.test('보낸 결과: 성공은 시각 기록, 브라우저가 끈 주소는 지움', async () => {
    await as('service_role');
    await call('public.push_mark_result($1)', [E(1)]);
    await call('public.push_mark_result($1,true)', [E(3)]);
    await db.exec('reset role');
    const rows = (await db.query('select endpoint, last_sent_at from public.push_subscriptions order by endpoint')).rows;
    assert.deepEqual(rows.map((r) => r.endpoint), [E(1), E(2)]);
    assert.ok(rows[0].last_sent_at);
  });

  await t.test('알림 끄기: 다른 회원 것은 못 지우고, 본인은 지울 수 있다', async () => {
    await as('authenticated', free);
    assert.equal((await call('public.push_unsubscribe($1)', [E(1)])).removed, 0);
    assert.equal((await call('public.push_unsubscribe()')).removed, 1);
    await as('authenticated', sub);
    assert.equal((await call('public.push_unsubscribe($1)', [E(1)])).removed, 1);
  });

  await t.test('되돌리기 파일이 깨끗하게 실행된다', async () => {
    await subscribe(sub, 1);
    await db.exec('reset role');
    await db.exec(await rollback('20261201143000_browser_alerts_listing_rollback.sql'));
    await as('service_role');
    const old = await call('public.push_collect_batch($1)', [run]);
    assert.equal(old[0].top_id, undefined);        // 예전 버전: 매물 번호 없음
    assert.equal(old[0].top.rent, 30);
    await db.exec('reset role');
    await db.exec(await rollback('20261201120000_browser_alerts_rollback.sql'));
    assert.equal((await db.query("select to_regclass('public.push_subscriptions') as t")).rows[0].t, null);
  });
});
