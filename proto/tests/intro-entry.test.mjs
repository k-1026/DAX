import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const { NextRequest, NextResponse } = require('next/server');
const source = await readFile(new URL('../proxy.ts', import.meta.url), 'utf8');
const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
const COOKIE = 'don_intro_seen';

function harness({ password = null, response = NextResponse.next() } = {}) {
  const out = {};
  let sessionCalls = 0;
  new Function('require', 'exports', code)(name => {
    if (name === '@/lib/gate') return {
      GATE_COOKIE: 'dax_gate', gatePassword: () => password,
      gateToken: async () => 'gate-token', gateExempt: pathname => pathname === '/gate',
    };
    if (name === '@/lib/supabase/proxy') return { updateSession: async () => { sessionCalls++; return response; } };
    return require(name);
  }, out);
  return { proxy: out.proxy, sessionCalls: () => sessionCalls };
}
const request = (path = '/', options) => new NextRequest(`https://example.test${path}`, options);

test('첫 루트 요청은 임시 이동으로 intro를 열고 갱신된 로그인 쿠키도 보존한다', async () => {
  const session = NextResponse.next();
  session.cookies.set('test-session', 'renewed', { httpOnly: true });
  const response = await harness({ response: session }).proxy(request());
  assert.equal(response.status, 307);
  assert.equal(response.headers.get('location'), 'https://example.test/intro');
  assert.equal(response.cookies.get('test-session')?.value, 'renewed');
  assert.match(response.headers.get('cache-control'), /private.*no-store/);
});

test('intro를 거친 브라우저 세션은 스위치의 / 이동과 새로고침에서 지도를 유지한다', async () => {
  const response = await harness().proxy(request('/', { headers: { cookie: `${COOKIE}=1` } }));
  assert.equal(response.headers.get('location'), null);
});

test('intro GET은 JS 실행 전 세션 쿠키를 남겨 스위치와 업종 카드의 루프를 막는다', async () => {
  const response = await harness().proxy(request('/intro'));
  const cookie = response.cookies.get(COOKIE);
  assert.equal(cookie?.value, '1');
  assert.equal(cookie.path, '/');
  assert.equal(cookie.httpOnly, true);
  assert.equal(cookie.sameSite, 'lax');
  assert.equal(cookie.secure, true);
  assert.equal(cookie.maxAge, undefined);
  assert.equal(cookie.expires, undefined);
});

test('조건이 담긴 검색 링크, 상세·로그인·API·정적 자산은 intro로 보내지 않는다', async () => {
  for (const path of ['/?category_id=3', '/?district=동구', '/listings/example', '/login', '/auth/callback', '/api/cron/mail', '/intro/intro.mp4']) {
    const response = await harness().proxy(request(path));
    assert.equal(response.headers.get('location'), null, path);
    assert.equal(response.cookies.get(COOKIE), undefined, path);
  }
});

test('서버 액션 POST는 루트라도 이동하지 않는다', async () => {
  const response = await harness().proxy(request('/', { method: 'POST' }));
  assert.equal(response.headers.get('location'), null);
});

test('미리 불러오기는 방문으로 기록하지 않고 실제 첫 접속을 소모하지 않는다', async () => {
  for (const headers of [{ 'next-router-prefetch': '1' }, { purpose: 'prefetch' }]) {
    for (const path of ['/', '/intro']) {
      const response = await harness().proxy(request(path, { headers }));
      assert.equal(response.headers.get('location'), null);
      assert.equal(response.cookies.get(COOKIE), undefined);
    }
  }
  const head = await harness().proxy(request('/intro', { method: 'HEAD' }));
  assert.equal(head.cookies.get(COOKIE), undefined);
});

test('기존 시험 입장 및 필수 동의 이동을 덮어쓰지 않는다', async () => {
  const gate = harness({ password: 'test-only' });
  const blocked = await gate.proxy(request());
  assert.equal(new URL(blocked.headers.get('location')).pathname, '/gate');
  assert.equal(gate.sessionCalls(), 0);
  const consent = NextResponse.redirect('https://example.test/consent?next=%2F');
  assert.equal(await harness({ response: consent }).proxy(request()), consent);
});

test('로컬 HTTP에서도 소개 방문을 기록하고 내부 RSC 파라미터는 검색 조건으로 취급하지 않는다', async () => {
  const response = await harness().proxy(new NextRequest('http://localhost:3000/intro'));
  assert.equal(response.cookies.get(COOKIE)?.secure, false);
  const rsc = await harness().proxy(request('/?_rsc=internal'));
  assert.equal(rsc.headers.get('location'), 'https://example.test/intro');
});
