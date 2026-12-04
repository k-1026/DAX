// 실행: node --test tests/payment-db.test.mjs
// 개발 의존성 @electric-sql/pglite 사용. 서비스 DB 접속 없음.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
const sql = (name) => readFile(new URL(`../supabase/migrations/${name}`, import.meta.url), 'utf8');

test('결제 주문·구독 부여·해지 DB 함수', async (t) => {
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
  for (const name of ['20261118000100_profiles_consents.sql', '20261119000100_account_withdrawal.sql', '20261119000200_membership_tiers.sql', '20261130031109_payment_orders.sql']) {
    await db.exec(await sql(name));
  }
  const user = '00000000-0000-4000-8000-0000000000d1';
  const other = '00000000-0000-4000-8000-0000000000d2';
  await db.query('insert into auth.users(id) values ($1),($2)', [user, other]);

  async function as(role, id = null) {
    await db.exec('reset role');
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id ?? '']);
    await db.exec(`set role ${role}`);
  }
  const call = async (q, args = []) => (await db.query(`select ${q} as r`, args)).rows[0].r;
  const periodEnd = async (id) => {
    await db.exec('reset role');
    return (await db.query("select current_period_end as e, status from public.subscriptions where user_id=$1 order by id desc limit 1", [id])).rows[0];
  };

  await t.test('서버 키도 표를 직접 쓰지 못한다(팀 방식)', async () => {
    await as('service_role');
    await assert.rejects(() => db.query('select * from public.payment_orders'), /permission denied/);
  });

  await t.test('로그인 회원은 주문을 직접 만들 수 없다', async () => {
    await as('authenticated', user);
    await assert.rejects(() => call("public.payment_create_order($1,'don-x1','t')", [user]), /permission denied/);
  });

  await t.test('주문 금액은 설정값(9900)으로 정해진다', async () => {
    await as('service_role');
    assert.equal(await call('public.payment_monthly_price()'), 9900);
    const r = await call("public.payment_create_order($1,'don-order-1','DːON 구독 1개월')", [user]);
    assert.deepEqual(r, { ok: true, amount: 9900 });
    const o = await call("public.payment_get_order('don-order-1')");
    assert.equal(o.user_id, user);
    assert.equal(o.status, 'ready');
  });

  await t.test('승인 완료 → 구독 1개월, 같은 주문을 다시 불러도 한 번만', async () => {
    await as('service_role');
    const first = await call("public.payment_complete('don-order-1','pk_1','카드',now())");
    assert.equal(first.ok, true);
    assert.equal(first.granted, true);
    const again = await call("public.payment_complete('don-order-1','pk_1',null,null)");
    assert.equal(again.granted, false);
    assert.equal(again.period_end, first.period_end);
    await as('authenticated', user);
    assert.equal(await call('public.current_tier()'), 'subscriber');
  });

  await t.test('이용 중에 또 결제하면 끝나는 날부터 1개월 연장', async () => {
    const before = (await periodEnd(user)).e;
    await as('service_role');
    await call("public.payment_create_order($1,'don-order-2','DːON 구독 1개월')", [user]);
    await call("public.payment_complete('don-order-2','pk_2','카드',now())");
    const after = (await periodEnd(user)).e;
    const days = (new Date(after) - new Date(before)) / 86400000;
    assert.ok(days >= 28 && days <= 31, `연장 일수 ${days}`);
  });

  await t.test('실패 기록 뒤에는 완료 처리되지 않는다', async () => {
    await as('service_role');
    await call("public.payment_create_order($1,'don-order-3','DːON 구독 1개월')", [other]);
    await call("public.payment_mark_failed('don-order-3','pk_3','REJECT','거절')");
    const r = await call("public.payment_complete('don-order-3','pk_3','카드',now())");
    assert.equal(r.ok, false);
    await as('authenticated', other);
    assert.equal(await call('public.current_tier()'), 'member');
  });

  await t.test('본인 주문만 조회된다', async () => {
    await as('authenticated', other);
    const rows = (await db.query('select order_id from public.payment_orders')).rows.map((x) => x.order_id);
    assert.deepEqual(rows, ['don-order-3']);
  });

  await t.test('해지해도 기간이 끝날 때까지 구독 회원', async () => {
    await as('anon');
    await assert.rejects(() => call('public.subscription_cancel()'), /permission denied/);
    await as('authenticated', user);
    assert.deepEqual(await call('public.subscription_cancel()'), { ok: true, canceled: true });
    assert.equal(await call('public.current_tier()'), 'subscriber');
    assert.equal((await periodEnd(user)).status, 'canceled');
  });

  await t.test('해지 후 다시 결제하면 이용 중으로 돌아온다', async () => {
    await as('service_role');
    await call("public.payment_create_order($1,'don-order-4','DːON 구독 1개월')", [user]);
    await call("public.payment_complete('don-order-4','pk_4','카드',now())");
    assert.equal((await periodEnd(user)).status, 'active');
  });
});
