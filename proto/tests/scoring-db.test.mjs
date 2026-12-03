// 실행: node --test tests/scoring-db.test.mjs
// 스코어링 v1(팀답 기준) DB 시험. migration 전부를 연습 DB(PGlite)에 넣고 점수 계산·검색 정렬·되돌리기를 확인한다. 서비스 DB 접속 없음.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const dir = new URL('../supabase/migrations/', import.meta.url);
const sql = (name) => readFile(new URL(name, dir), 'utf8');
const rollback = (name) => readFile(new URL(`../supabase/rollback/${name}`, import.meta.url), 'utf8');
const SCORING = '20261201040000_scoring_v1.sql';
const SPEED = '20261201050000_scoring_v1_speed.sql';

async function setup(db) {
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth;
    create table auth.users(id uuid primary key, raw_user_meta_data jsonb default '{}');
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema auth, public to anon, authenticated, service_role;
    grant execute on function auth.uid() to anon, authenticated, service_role;
    -- Supabase가 미리 만들어 두는 것 (프로필 사진 저장소)
    create schema storage;
    create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects(id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner uuid);
    create function storage.foldername(name text) returns text[] language sql immutable as $$ select string_to_array(name, '/') $$;
    alter table storage.objects enable row level security;
  `);
  const names = (await readdir(dir)).filter((n) => n.endsWith('.sql')).sort();
  for (const name of names) {
    try {
      await db.exec(await sql(name));
    } catch (error) {
      throw new Error(`${name}: ${error.message}`);
    }
  }
  return names;
}

// 매물 시험 자료. 날짜는 오늘 기준으로 만든다.
const yearsAgo = (y) => {
  const d = new Date();
  d.setFullYear(d.getFullYear() - y);
  return d.toISOString().slice(0, 10);
};
const BASE = { gu: '중구', dong: '동인동', lat: 35.87, lng: 128.6, total_floors: '5층', current_use: '' };
const LISTINGS = {
  cafe: { ...BASE, floor: '1층', area_m2: 50, rent: 100, deposit: 1000, station_distance_m: 163, approval_date: yearsAgo(2), recommended_use: '카페, 음식점' },
  academy: { ...BASE, floor: '3층', area_m2: 180, rent: 150, deposit: 2000, station_distance_m: 400, approval_date: yearsAgo(20), recommended_use: '학원, 병의원 등' },
  far: { ...BASE, floor: '2층', area_m2: 60, rent: 60, deposit: 500, approval_date: yearsAgo(10), recommended_use: '다용도' },
  nocoord: { gu: '중구', dong: '동인동', floor: '1층', area_m2: 50, rent: 100, deposit: 1000, approval_date: yearsAgo(5), recommended_use: '카페' },
  whole: { ...BASE, floor: '전체층', area_m2: null, rent: 300, deposit: 3000, station_distance_m: 500, recommended_use: '스터디카페' },
  // 용도 일치도 칸: 추천 용도 + 특징(12/1 팀답 수정). 현재 용도는 보지 않는다.
  featureOnly: { ...BASE, floor: '2층', area_m2: 80, rent: 90, deposit: 1000, station_distance_m: 300, recommended_use: '', features: '필라테스, 요가 하기 좋은 넓은 공간' },
  location: { ...BASE, floor: '1층', area_m2: 40, rent: 70, deposit: 1000, station_distance_m: 200, recommended_use: '', features: '대형병원 앞, 학원가 인근, 카페 하던 자리', current_use: '음식점' },
  recEntry: { ...BASE, floor: '3층', area_m2: 200, rent: 200, deposit: 3000, station_distance_m: 250, recommended_use: '병원 입점 가능', features: '' },
};

test('스코어링 v1: 업종·규칙·점수 계산·검색 정렬·되돌리기', async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  const names = await setup(db);
  assert.ok(names.includes(SCORING), 'scoring migration 포함');

  const ids = {};
  let i = 0;
  for (const [key, data] of Object.entries(LISTINGS)) {
    i += 1;
    ids[key] = (await db.query(
      `insert into public.listings(source,source_listing_id,content_hash,listing_data,public_at)
       values ('naver-test',$1,'h',$2::jsonb, now() - interval '2 days') returning id`,
      [String(i), JSON.stringify(data)])).rows[0].id;
  }
  // 거래 끝난 매물은 점수를 매기지 않는다.
  await db.query(`insert into public.listings(source,source_listing_id,content_hash,listing_data,status)
    values ('naver-test','99','h',$1::jsonb,'gone')`, [JSON.stringify(LISTINGS.cafe)]);

  const one = async (q, args = []) => (await db.query(q, args)).rows[0];
  const score = (key, cat) => one(
    `select s.total_score::float as total, s.rank_in_category as rank, s.score_detail as detail
     from public.listing_scores s join public.business_categories c on c.id = s.category_id
     where s.listing_id = $1 and c.name = $2`, [ids[key], cat]);

  await t.test('업종 8개(화면 순서)와 쓰는 규칙 v1 하나', async () => {
    const cats = (await db.query('select name from public.business_categories where is_active order by display_order')).rows.map((r) => r.name);
    assert.deepEqual(cats, ['식음료', '소매', '뷰티', '공연문화', '사무업무', '교육', '의료', '운동시설']);
    const ver = (await db.query("select version from public.scoring_versions where status = 'active'")).rows;
    assert.deepEqual(ver.map((r) => r.version), ['v1-1201']);
  });

  await t.test('업종 목록 함수: 앱 서버·회원은 읽을 수 있고, 비로그인 직접 호출은 막힘', async () => {
    await db.exec('set role service_role');
    const list = (await one('select public.scoring_categories() as r')).r;
    assert.deepEqual(list.map((c) => c.name), ['식음료', '소매', '뷰티', '공연문화', '사무업무', '교육', '의료', '운동시설']);
    assert.ok(list.every((c) => Number.isInteger(c.id)));
    await db.exec('reset role; set role anon');
    await assert.rejects(() => db.query('select public.scoring_categories()'), /permission denied/);
    await db.exec('reset role');
  });

  await t.test('업종마다 가중치 합계 100', async () => {
    const rows = (await db.query(`select key as cat, (select sum(value::numeric) from jsonb_each_text(value)) as total
      from public.scoring_versions, jsonb_each(config -> 'weights') where version = 'v1-1201'`)).rows;
    assert.equal(rows.length, 8);
    for (const r of rows) assert.equal(Number(r.total), 100, r.cat);
  });

  await t.test('회원·비로그인은 점수 계산을 실행할 수 없다', async () => {
    await db.exec('set role authenticated');
    await assert.rejects(() => db.query('select public.scoring_recompute()'), /permission denied/);
    await db.exec('reset role');
  });

  let result;
  await t.test('점수 채우기: 활성 매물 8건 × 8업종', async () => {
    result = (await one('select public.scoring_recompute() as r')).r;
    assert.equal(result.version, 'v1-1201');
    assert.equal(result.rows, 64);
    assert.equal(result.categories['식음료'].scored + result.categories['식음료'].excluded, 8);
  });

  await t.test('한꺼번에 계산(속도 개선)과 매물 1건씩 계산의 결과가 같다', async () => {
    const diff = (await db.query(`
      select s.listing_id, c.name
      from public.listing_scores s
      join public.business_categories c on c.id = s.category_id
      join public.listings l on l.id = s.listing_id
      cross join (select config from public.scoring_versions where status = 'active') v
      where s.score_detail is distinct from (public.scoring_score(l.listing_data, c.name, v.config, public.scoring_use_signal(l.listing_data, v.config)) -> 'detail')
         or s.total_score is distinct from (public.scoring_score(l.listing_data, c.name, v.config, public.scoring_use_signal(l.listing_data, v.config)) ->> 'total')::numeric`)).rows;
    assert.deepEqual(diff, []);
  });

  await t.test('업종 말 찾는 순서는 classify_use.py와 같다', async () => {
    const order = (await db.query(`select public.scoring_keyword_order(config) as c from public.scoring_versions where status = 'active'`)).rows.map((r) => r.c);
    assert.deepEqual(order, ['식음료', '소매', '뷰티', '의료', '운동시설', '교육', '사무업무', '공연문화']);
  });

  await t.test('용도 일치도: 특징 칸도 보고, 특징 칸의 위치 표현은 지운다', async () => {
    assert.equal((await score('featureOnly', '운동시설')).detail.factors.use_fit.score, 100);  // 특징의 '필라테스, 요가'
    // '대형병원 앞', '학원가 인근', '카페 하던 자리'는 위치 설명이라 업종 신호가 아님. 현재 용도 '음식점'도 안 봄
    for (const cat of ['의료', '교육', '식음료']) {
      assert.equal((await score('location', cat)).detail.factors.use_fit.score, 25, cat);
    }
    // 위치 표현 지우기는 특징 칸에만: 추천 용도의 '병원 입점 가능'은 의료 신호로 남는다
    assert.equal((await score('recEntry', '의료')).detail.factors.use_fit.score, 100);
  });

  await t.test('손으로 계산한 값과 같음: 1층 50㎡ 카페 매물의 식음료 점수', async () => {
    // 층 100(13) · 면적 43.3~56.1㎡ 100(3) · 역 163m 100(35) · 환산 110만 → 72(12.2)
    // 가성비 110/50/1.93 = 1.14배 → 43.0(12.8) · 연식 2년 100(4) · 용도 '카페' 100(11.6) · 건물 용도 없음 → 뺌(8.4)
    const expected = Math.round(((13 * 100 + 3 * 100 + 35 * 100 + 12.2 * 72 + 12.8 * 43 + 4 * 100 + 11.6 * 100) / 91.6) * 10) / 10;
    const s = await score('cafe', '식음료');
    assert.equal(s.total, expected);
    assert.equal(s.detail.factors.rent.score, 72);
    assert.equal(s.detail.factors.value.score, 43);
    assert.equal(s.detail.factors.building.score, null);
    assert.equal(s.detail.coverage, 91.6);
    assert.ok(s.detail.notes.includes('building_missing'));
    assert.equal(s.rank, 1);
  });

  await t.test('업종을 바꾸면 점수가 달라진다: 3층 학원 매물은 교육 > 식음료', async () => {
    const edu = await score('academy', '교육');
    const food = await score('academy', '식음료');
    assert.ok(edu.total > food.total, `${edu.total} > ${food.total}`);
    assert.equal(edu.detail.factors.floor.score, 100);
    assert.equal(edu.detail.factors.use_fit.score, 100);   // '학원'
    assert.equal(food.detail.factors.use_fit.score, 25);   // 다른 업종만
    assert.equal((await score('academy', '의료')).detail.factors.use_fit.score, 100); // '병의원'
  });

  await t.test('역 거리 빈칸 + 좌표 있음: 1km 넘음 → 73점, 의료만 30점', async () => {
    const food = await score('far', '식음료');
    assert.equal(food.detail.factors.subway.score, 73);
    assert.ok(food.detail.notes.includes('subway_over_1km'));
    assert.equal((await score('far', '의료')).detail.factors.subway.score, 30);
    assert.equal(food.detail.factors.use_fit.score, 50);   // '다용도'
  });

  await t.test('좌표도 역 거리도 없으면 추천에서 제외(점수 없음)', async () => {
    const s = await score('nocoord', '식음료');
    assert.equal(s.total, null);
    assert.equal(s.rank, null);
    assert.equal(s.detail.excluded, 'no_location');
  });

  await t.test('전체층: 층·가성비만 빼고 계산, 반영 가중치 60 미만이면 제외', async () => {
    const edu = await score('whole', '교육');
    assert.ok(edu.detail.notes.includes('floor_unknown'));
    assert.equal(edu.detail.factors.floor.score, null);
    assert.equal(edu.detail.factors.use_fit.score, 100);   // '스터디카페'는 교육
    assert.equal((await score('whole', '식음료')).detail.factors.use_fit.score, 25);
    // 의료: 층 4 + 면적 9 + 가성비 10.2 + 연식 7 + 건물 용도 16.4 = 46.6 빠짐 → 53.4 < 60
    const med = await score('whole', '의료');
    assert.equal(med.total, null);
    assert.equal(med.detail.excluded, 'low_coverage');
  });

  await t.test('건물 용도가 있으면 표대로 점수(나중에 정보가 생길 때 대비)', async () => {
    const cfg = (await one("select config from public.scoring_versions where version = 'v1-1201'")).config;
    const r = (await one(`select public.scoring_score($1::jsonb, '사무업무', $2::jsonb, public.scoring_use_signal($1::jsonb, $2::jsonb)) as r`,
      [JSON.stringify({ ...LISTINGS.cafe, building_use_class: '업무시설' }), JSON.stringify(cfg)])).r;
    assert.equal(r.detail.factors.building.score, 100);
    assert.equal(r.detail.coverage, 100);
  });

  await t.test('검색: 업종을 고르면 점수 높은 순, 점수 없는 매물은 뒤로', async () => {
    const cat = (await one("select id from public.business_categories where name = '식음료'")).id;
    await db.exec('set role service_role');
    const res = (await one(`select public.search_listings($1::jsonb, 'recommended', 0, 'iphash-for-scoring-test') as r`,
      [JSON.stringify({ category_id: cat })])).r;
    await db.exec('reset role');
    assert.equal(res.has_scores, true);
    const scores = res.items.map((item) => item.score);
    assert.ok(scores.length > 0);
    const numbers = scores.filter((s) => s !== null);
    assert.deepEqual(numbers, [...numbers].sort((a, b) => b - a));
    assert.equal(res.items[0].id, ids.cafe);
  });

  await t.test('3일 갱신의 점수 단계도 같은 계산을 한다', async () => {
    const r = (await one('select public.pipeline_score(gen_random_uuid()) as r')).r;
    assert.equal(r.rows, 64);
  });

  await t.test('되돌리기: 점수·규칙 내림, 업종 숨김, 점수 단계는 다시 건너뜀', async () => {
    // 나중에 넣은 파일부터 되돌린다: v3 → 용도 칸 → 업종 함수 → 속도 개선 → v1
    await db.exec(await rollback('20261203050000_scoring_v3_rollback.sql'));
    assert.equal(Number((await one("select count(*) from public.scoring_versions where version = 'v3-1203'")).count), 0);
    await db.exec(await rollback('20261201070000_scoring_v1_use_fields_rollback.sql'));
    await db.exec(await rollback('20261201060000_scoring_categories_rollback.sql'));
    await db.exec(await rollback('20261201050000_scoring_v1_speed_rollback.sql'));
    assert.equal((await one('select public.scoring_recompute() as r')).r.rows, 64);   // 이전 방식으로도 계산됨
    await db.exec(await rollback('20261201040000_scoring_v1_rollback.sql'));
    assert.equal(Number((await one("select count(*) from pg_proc where proname like 'scoring\\_%'")).count), 0);
    assert.equal(Number((await one('select count(*) from public.listing_scores')).count), 0);
    assert.equal(Number((await one("select count(*) from public.scoring_versions where status = 'active'")).count), 0);
    assert.equal(Number((await one('select count(*) from public.business_categories where is_active')).count), 0);
    assert.equal((await one('select public.pipeline_score(gen_random_uuid()) as r')).r.skipped, true);
  });

  await t.test('되돌린 뒤 다시 적용해도 된다', async () => {
    await db.exec(await sql(SCORING));
    await db.exec(await sql(SPEED));
    await db.exec(await sql('20261201060000_scoring_categories.sql'));
    await db.exec(await sql('20261201070000_scoring_v1_use_fields.sql'));
    assert.equal(Number((await one('select count(*) from public.business_categories where is_active')).count), 8);
    assert.equal((await one('select public.scoring_recompute() as r')).r.rows, 64);
  });
});
