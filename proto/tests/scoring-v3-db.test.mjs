// 실행: node --test tests/scoring-v3-db.test.mjs
// 스코어링 v3 DB 시험. migration 전부를 연습 DB(PGlite)에 넣고, 엔진 도구가 만든 모양의 점수 묶음을 넣어
// 대기 → 켜기 → 검색·상세 → 갱신 때 건너뛰기 → 되돌리기를 확인한다. 서비스 DB 접속 없음.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const dir = new URL('../supabase/migrations/', import.meta.url);
const sql = (name) => readFile(new URL(name, dir), 'utf8');
const rollback = (name) => readFile(new URL(`../supabase/rollback/${name}`, import.meta.url), 'utf8');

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
    try {
      await db.exec(await sql(name));
    } catch (error) {
      throw new Error(`${name}: ${error.message}`);
    }
  }
}

// 엔진 도구(scripts/scoring-v3/v3_app.py)가 만드는 한 줄: [매물번호, [버스, 건물용도 추정], 업종 8개 × 18칸]
const CATS = ['식음료', '소매', '뷰티', '공연문화', '사무업무', '교육', '의료', '운동시설'];
const per = (total, { excluded = null } = {}) =>
  [total, 50, 60, 70, 80, /* 항목 10개 */ 40, 50, 60, 70, 80, 90, 85, 75, 100, 80, /* 지하철 */ 88, /* 반영률 */ excluded ? 40 : 100, excluded];
const row = (id, base, opts = {}) => [id, [92.4, opts.estimated ? 1 : 0], CATS.map((_, i) => per(opts.excluded ? null : base - i, opts))];

test('스코어링 v3: 대기 버전에 넣고 켜면 검색·상세가 v3, 되돌리면 v1', async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  await setup(db);
  const one = async (q, p) => (await db.query(q, p)).rows[0];

  const ids = {};
  const data = { gu: '중구', dong: '동인동', lat: 35.87, lng: 128.6, floor: '1층', area_m2: 50, rent: 100, deposit: 1000, recommended_use: '카페' };
  for (const key of ['A', 'B', 'C', 'NOSCORE']) {
    ids[key] = (await one(
      `insert into public.listings(source,source_listing_id,content_hash,listing_data,public_at)
       values ('naver-snapshot-1105',$1,'h',$2::jsonb, now() - interval '2 days') returning id`,
      [`n-${key}`, JSON.stringify(data)])).id;
  }
  // 같은 매물번호의 사라진 매물은 건드리지 않는다.
  await db.query(`insert into public.listings(source,source_listing_id,content_hash,listing_data,status) values ('old','n-A','h','{}','gone')`);
  await one('select public.scoring_recompute()');

  await t.test('migration 뒤: v1이 켜져 있고 v3는 대기', async () => {
    const rows = (await db.query('select version, status from public.scoring_versions order by id')).rows;
    assert.deepEqual(rows, [{ version: 'v1-1201', status: 'active' }, { version: 'v3-1203', status: 'shadow' }]);
    const cfg = (await one("select config from public.scoring_versions where version = 'v3-1203'")).config;
    for (const cat of CATS) {
      const sum = Object.values(cfg.weights[cat]).reduce((a, b) => a + b, 0);
      assert.ok(Math.abs(sum - 100) < 0.01, `${cat} 비중 합 100`);
    }
  });

  await t.test('넣기: 판매 중 매물만 매물번호로 찾고, 다시 넣으면 덮어쓴다', async () => {
    const rows = [row('n-A', 90), row('n-B', 70, { estimated: true }), row('n-C', 0, { excluded: 'low_coverage' }), row('n-없음', 50)];
    const r = (await one('select public.scoring_v3_load($1::jsonb) as r', [JSON.stringify(rows)])).r;
    assert.deepEqual(r, { version: 'v3-1203', rows: 24, listings: 4, not_found: 1 });
    const again = (await one('select public.scoring_v3_load($1::jsonb) as r', [JSON.stringify([row('n-A', 95)])])).r;
    assert.equal(again.rows, 8);
    const fin = (await one('select public.scoring_v3_finish() as r')).r;
    assert.deepEqual(fin.categories['식음료'], { scored: 2, excluded: 1, average: 82.5 });
    assert.equal(fin.active_without_score, 1);
  });

  await t.test('켜기 전에는 화면이 v1 그대로', async () => {
    const d = (await one('select public.listing_score_detail($1) as r', [ids.A])).r;
    assert.equal(d.version, 'v1-1201');
    assert.ok('subway' in d.items[0].factors);
  });

  await t.test('켜면 상세가 v3: 항목 10개·그룹·교통 나눔·추정 표시', async () => {
    await db.exec(`begin;
      update public.scoring_versions set status = 'retired' where version = 'v1-1201' and status = 'active';
      update public.scoring_versions set status = 'active', approved_at = now() where version = 'v3-1203';
      commit;`);
    const d = (await one('select public.listing_score_detail($1) as r', [ids.B])).r;
    assert.equal(d.version, 'v3-1203');
    assert.equal(d.labels.transit, '교통');
    assert.deepEqual(d.group_factors.location, ['transit', 'commerce', 'demand']);
    const food = d.items.find((it) => it.category === '식음료');
    assert.equal(food.total, 70);
    assert.equal(Object.keys(food.factors).length, 10);
    assert.deepEqual(food.factors.transit, { score: 90, weight: 14 });
    assert.deepEqual(food.groups.location, { score: 70, weight: 35 });
    assert.deepEqual(food.transit, { subway: 88, bus: 92.4, subway_share: 0.6 });
    assert.deepEqual(food.notes, ['building_estimated']);
    const ex = (await one('select public.listing_score_detail($1) as r', [ids.C])).r.items[0];
    assert.equal(ex.total, null);
    assert.equal(ex.excluded, 'low_coverage');
  });

  await t.test('검색 추천순이 v3 점수로 정렬된다', async () => {
    const cat = (await one("select id from public.business_categories where name = '식음료'")).id;
    await db.exec('set role service_role');
    const res = (await one(`select public.search_listings($1::jsonb, 'recommended', 0, 'iphash-for-scoring-v3-test') as r`,
      [JSON.stringify({ category_id: cat })])).r;
    await db.exec('reset role');
    assert.ok(res.items, JSON.stringify(res));
    assert.deepEqual(res.items.slice(0, 2).map((it) => [it.id, it.score]), [[ids.A, 95], [ids.B, 70]]);
  });

  await t.test('갱신 때 자동 계산은 v3 점수를 지우지 않고 건너뛴다', async () => {
    const r = (await one('select public.pipeline_score(gen_random_uuid()) as r')).r;
    assert.equal(r.skipped, true);
    const n = (await one("select count(*)::int n from public.listing_scores s join public.scoring_versions v on v.id = s.version_id where v.version = 'v3-1203'")).n;
    assert.equal(n, 24);
  });

  await t.test('넣기·마무리 함수는 손님·회원이 부를 수 없다', async () => {
    for (const role of ['anon', 'authenticated']) {
      assert.equal((await one(`select has_function_privilege('${role}', 'public.scoring_v3_load(jsonb)', 'execute') as a`)).a, false);
      assert.equal((await one(`select has_function_privilege('${role}', 'public.scoring_v3_finish()', 'execute') as a`)).a, false);
    }
  });

  await t.test('되돌리기: v1이 다시 켜지고 자동 계산도 돌아온다', async () => {
    await db.exec(await rollback('20261203050000_scoring_v3_rollback.sql'));
    const rows = (await db.query('select version, status from public.scoring_versions order by id')).rows;
    assert.deepEqual(rows, [{ version: 'v1-1201', status: 'active' }]);
    const d = (await one('select public.listing_score_detail($1) as r', [ids.A])).r;
    assert.equal(d.version, 'v1-1201');
    assert.equal((await one('select public.scoring_recompute() as r')).r.version, 'v1-1201');
    assert.equal((await one("select count(*)::int n from pg_proc where proname like 'scoring\\_v3\\_%'")).n, 0);
  });

  await t.test('되돌린 뒤 다시 적용해도 된다', async () => {
    await db.exec(await sql('20261203050000_scoring_v3.sql'));
    assert.equal((await one("select status from public.scoring_versions where version = 'v3-1203'")).status, 'shadow');
  });
});
