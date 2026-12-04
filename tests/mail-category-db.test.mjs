// 실행: node --test tests/mail-category-db.test.mjs
// 메일 조건에 업종 추가: 선호 조건에 업종을 저장하면 첫 추천 메일·미리보기가 그 업종 점수순으로 5곳을 고르는지 확인한다.
// migration 전부를 연습 DB(PGlite)에 넣어 시험한다. 서비스 DB 접속 없음.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const dir = new URL('../supabase/migrations/', import.meta.url);
const sql = (name) => readFile(new URL(name, dir), 'utf8');

async function setup(db) {
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth;
    create table auth.users(id uuid primary key, raw_user_meta_data jsonb default '{}');
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema auth, public to anon, authenticated, service_role;
    grant execute on function auth.uid() to anon, authenticated, service_role;
    create schema storage;
    create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects(id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner uuid);
    create function storage.foldername(name text) returns text[] language sql immutable as $$ select string_to_array(name, '/') $$;
    alter table storage.objects enable row level security;
  `);
  for (const name of (await readdir(dir)).filter((n) => n.endsWith('.sql')).sort()) {
    try { await db.exec(await sql(name)); } catch (error) { throw new Error(`${name}: ${error.message}`); }
  }
}

const CATS = ['식음료', '소매', '뷰티', '공연문화', '사무업무', '교육', '의료', '운동시설'];
// 엔진 도구가 만드는 한 줄(업종 8개 × 18칸). totals = 업종 순서대로 총점
const row = (id, totals) => [id, [90, 0], totals.map((t) => [t, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 100, null])];

test('메일 조건 업종: 저장 → 첫 추천 메일·미리보기가 업종 점수순', async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  await setup(db);
  const one = async (q, p) => (await db.query(q, p)).rows[0];
  const user = '00000000-0000-4000-8000-00000000000a';
  await db.query('insert into auth.users(id) values ($1)', [user]);
  await db.query("update public.profiles set contact_email = 'b-test@example.com' where id = $1", [user]);
  await db.query("insert into public.user_consents(user_id, consent_type, document_version) values ($1, 'email', 'v1')", [user]);

  // 매물 7곳: 중구 6곳 + 수성구 1곳. 확인일은 n-1이 가장 최근.
  const ids = {};
  for (let i = 1; i <= 7; i += 1) {
    const data = { gu: i === 7 ? '수성구' : '중구', dong: '동인동', floor: '1층', area_m2: 50, rent: 100, deposit: 1000, confirmed_at: `2026-12-0${8 - i}` };
    ids[i] = (await one(
      `insert into public.listings(source,source_listing_id,content_hash,listing_data,public_at)
       values ('naver-snapshot-1105',$1,'h',$2::jsonb, now() - interval '2 days') returning id`, [`n-${i}`, JSON.stringify(data)])).id;
  }
  // 식음료 점수는 번호가 클수록 높고, 소매 점수는 번호가 작을수록 높다.
  const rows = [1, 2, 3, 4, 5, 6, 7].map((i) => row(`n-${i}`, CATS.map((_, c) => (c === 0 ? 40 + i * 5 : c === 1 ? 90 - i * 5 : 60))));
  await one('select public.scoring_v3_load($1::jsonb)', [JSON.stringify(rows)]);
  await one('select public.scoring_v3_finish()');
  await db.exec(`update public.scoring_versions set status = 'retired' where version = 'v1-1201';
                 update public.scoring_versions set status = 'active' where version = 'v3-1203';`);

  const as = async (role, id) => {
    await db.exec('reset role');
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id ?? '']);
    await db.exec(`set role ${role}`);
  };
  const save = async (filters) => { await as('authenticated', user); const r = (await one('select public.set_my_preferences($1::jsonb) as r', [JSON.stringify(filters)])).r; return r; };
  const preview = async () => { await as('authenticated', user); return (await one('select public.my_first_mail_preview() as r')).r; };
  const collect = async () => { await as('service_role'); return (await one('select public.mail_first_collect() as r')).r; };
  const order = (items) => items.map((it) => Object.keys(ids).find((k) => ids[k] === it.listing_id));

  await t.test('업종 없이 저장하면 전과 같다: 최근 확인순, 점수 없음', async () => {
    const r = await save({ gu: ['중구'] });
    assert.deepEqual(r.filters, { gu: ['중구'] });
    const p = await preview();
    assert.equal(p.total, 6);
    assert.equal(p.category_id, null);
    assert.deepEqual(order(p.items), ['1', '2', '3', '4', '5']);
    assert.equal(p.items[0].score, null);
  });

  await t.test('없는 업종 이름은 버린다', async () => {
    const r = await save({ gu: ['중구'], category: '없는업종' });
    assert.deepEqual(r.filters, { gu: ['중구'] });
  });

  await t.test('업종 + 지역: 그 업종 점수 높은 순 5곳, 점수와 업종 번호가 함께 온다', async () => {
    const r = await save({ gu: ['중구'], category: '식음료' });
    assert.deepEqual(r.filters, { gu: ['중구'], category: '식음료' });
    const p = await preview();
    assert.equal(p.total, 6, '맞는 매물 수는 그대로');
    assert.deepEqual(order(p.items), ['6', '5', '4', '3', '2']);
    assert.equal(p.items[0].score, 70);
    await db.exec('reset role');
    const cat = (await one("select id from public.business_categories where name = '식음료'")).id;
    assert.equal(Number(p.category_id), Number(cat));
    const c = await collect();
    assert.equal(c.length, 1);
    assert.deepEqual(order(c[0].items), ['6', '5', '4', '3', '2']);
    assert.equal(Number(c[0].category_id), Number(cat));
  });

  await t.test('다른 업종으로 바꾸면 순서가 바뀐다', async () => {
    await save({ gu: ['중구'], category: '소매' });
    assert.deepEqual(order((await preview()).items), ['1', '2', '3', '4', '5']);
    assert.equal((await preview()).items[0].score, 85);
  });

  await t.test('업종만 저장해도 조건으로 인정한다(모든 지역에서 점수순)', async () => {
    await save({ category: '식음료' });
    const p = await preview();
    assert.equal(p.total, 7);
    assert.deepEqual(order(p.items), ['7', '6', '5', '4', '3']);
  });

  await t.test('되돌리기 뒤에는 최근 확인순으로 돌아가고, 다시 적용해도 된다', async () => {
    await db.exec('reset role');
    await db.exec(await readFile(new URL('../supabase/rollback/20261203090000_mail_category_rollback.sql', import.meta.url), 'utf8'));
    const p = await preview();
    assert.deepEqual(order(p.items), ['1', '2', '3', '4', '5']);
    await db.exec('reset role');
    await db.exec(await sql('20261203090000_mail_category.sql'));
    assert.deepEqual(order((await preview()).items), ['7', '6', '5', '4', '3']);
  });
});
