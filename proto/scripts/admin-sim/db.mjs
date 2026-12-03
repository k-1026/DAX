// 연습 DB(PGlite): 내 컴퓨터 메모리 안에 만드는 가짜 Postgres. 팀 시험 DB·실서비스 DB에는 접속하지 않는다.
// DB 변경 파일(supabase/migrations)을 이름 순서대로 전부 적용해서 실제와 같은 표·함수·권한을 만든다.
import { readFile, readdir } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const MIGRATIONS = new URL('../../supabase/migrations/', import.meta.url);

// Supabase가 원래 갖고 있는 부분(auth·storage·역할)을 흉내 낸다. 로그인한 사람은 request.jwt.claim.sub 값으로 정한다.
const SUPABASE_SHIM = `
  create role anon; create role authenticated; create role service_role;
  create schema auth;
  create table auth.users(id uuid primary key, email text, raw_user_meta_data jsonb default '{}', created_at timestamptz default now());
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create function auth.jwt() returns jsonb language sql stable as
    $$ select jsonb_build_object('sub', current_setting('request.jwt.claim.sub', true)) $$;
  create function auth.role() returns text language sql stable as $$ select current_user::text $$;
  create schema storage;
  create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects(id uuid default gen_random_uuid(), bucket_id text, name text, owner uuid);
  create function storage.foldername(text) returns text[] language sql as $$ select string_to_array($1, '/') $$;
  grant usage on schema auth, public, storage to anon, authenticated, service_role;
`;

export async function createPracticeDb() {
  const db = new PGlite();
  await db.exec(SUPABASE_SHIM);
  const files = (await readdir(MIGRATIONS)).filter((f) => f.endsWith('.sql')).sort();
  for (const file of files) {
    try {
      await db.exec(await readFile(new URL(file, MIGRATIONS), 'utf8'));
    } catch (error) {
      throw new Error(`DB 변경 파일 적용 실패: ${file} — ${error.message}`);
    }
  }
  return { db, migrations: files.length };
}

/** 누구로 DB를 쓸지 바꾼다. role: anon(비회원) | authenticated(회원) | service_role(서버) | postgres(준비용) */
export async function actAs(db, role, userId = null) {
  await db.exec('reset role');
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [userId ?? '']);
  if (role !== 'postgres') await db.exec(`set role ${role}`);
}
