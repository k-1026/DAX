// 실행: node --test tests/payment-records-db.test.mjs
// 결제 기록 보존(탈퇴해도 남김), 카드 정보 저장, 구독 혜택(AI 횟수) 읽기. 서비스 DB 접속 없음.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
const sql = (name) => readFile(new URL(`../supabase/migrations/${name}`, import.meta.url), 'utf8');

test('결제 기록 보존·카드 정보·구독 혜택', async (t) => {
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
    '20261118000100_profiles_consents.sql',
    '20261119000100_account_withdrawal.sql',
    '20261119000200_membership_tiers.sql',
    '20261126000100_ai_limits_update.sql',
    '20261130031109_payment_orders.sql',
    '20261201030405_payment_records.sql',
  ]) {
    await db.exec(await sql(name));
  }
  const user = '00000000-0000-4000-8000-0000000000e1';
  await db.query('insert into auth.users(id) values ($1)', [user]);

  async function as(role, id = null) {
    await db.exec('reset role');
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id ?? '']);
    await db.exec(`set role ${role}`);
  }
  const call = async (q, args = []) => (await db.query(`select ${q} as r`, args)).rows[0].r;
  const order = async (id) => {
    await db.exec('reset role');
    return (await db.query('select * from public.payment_orders where order_id = $1', [id])).rows[0];
  };

  await t.test('구독 혜택: 로그인 회원은 AI 하루 횟수(20)를 읽을 수 있다', async () => {
    await as('anon');
    await assert.rejects(() => call('public.subscription_benefits()'), /permission denied/);
    await as('authenticated', user);
    assert.deepEqual(await call('public.subscription_benefits()'), { ai_daily_limit: 20 });
  });

  await t.test('승인 뒤 카드사 코드·가려진 번호·간편결제 이름을 저장한다', async () => {
    await as('service_role');
    await call("public.payment_create_order($1,'don-rec-1','DːON 구독 1개월')", [user]);
    await call("public.payment_complete('don-rec-1','pk_r1','간편결제',now())");
    await call("public.payment_save_details('don-rec-1','41','43301234****123*','토스페이')");
    const o = await order('don-rec-1');
    assert.equal(o.card_issuer_code, '41');
    assert.equal(o.card_number_masked, '43301234****123*');
    assert.equal(o.easy_pay_provider, '토스페이');
  });

  await t.test('결제 완료 전 주문에는 카드 정보를 넣지 않는다', async () => {
    await as('service_role');
    await call("public.payment_create_order($1,'don-rec-2','DːON 구독 1개월')", [user]);
    await call("public.payment_save_details('don-rec-2','41','1111****','토스페이')");
    assert.equal((await order('don-rec-2')).card_issuer_code, null);
  });

  await t.test('가려지지 않은 카드번호(숫자만 긴 것)는 저장하지 않는다', async () => {
    await as('service_role');
    await call("public.payment_create_order($1,'don-rec-3','DːON 구독 1개월')", [user]);
    await call("public.payment_complete('don-rec-3','pk_r3','카드',now())");
    await call("public.payment_save_details('don-rec-3','41','4330123412341234',null)");
    const o = await order('don-rec-3');
    assert.equal(o.card_number_masked, null);
    assert.equal(o.card_issuer_code, '41');
  });

  await t.test('로그인 회원은 카드 정보 저장 함수를 부를 수 없다', async () => {
    await as('authenticated', user);
    await assert.rejects(() => call("public.payment_save_details('don-rec-1','41','x',null)"), /permission denied/);
  });

  await t.test('탈퇴해도 결제 기록은 남고 회원 연결만 비워진다', async () => {
    await as('authenticated', user);
    await call("public.withdraw_account('other')");
    const o = await order('don-rec-1');
    assert.ok(o, '결제 기록이 남아 있어야 함');
    assert.equal(o.user_id, null);
    assert.equal(o.status, 'paid');
    assert.equal(o.amount, 9900);
  });

  await t.test('회원 연결이 비워진 주문은 본인 확인용 조회에서 user_id가 비어 있다', async () => {
    await as('service_role');
    const o = await call("public.payment_get_order('don-rec-1')");
    assert.equal(o.user_id, null);
  });

  await t.test('되돌리기 파일은 칸·함수만 지우고 결제 기록은 남긴다', async () => {
    await db.exec('reset role');
    await db.exec(await readFile(new URL('../supabase/rollback/20261201030405_payment_records_rollback.sql', import.meta.url), 'utf8'));
    const cols = (await db.query("select column_name from information_schema.columns where table_name='payment_orders' and column_name like 'card%'")).rows;
    assert.equal(cols.length, 0);
    assert.equal((await db.query("select count(*)::int as n from public.payment_orders")).rows[0].n, 3);
  });
});
