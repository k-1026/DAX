import { test } from 'node:test';
import assert from 'node:assert/strict';
const context = await import('../lib/scoring/context.ts').catch(e => { if(e.code==='ERR_MODULE_NOT_FOUND') return {}; throw e; });

test('상세 링크가 업종과 비회원 열람 토큰을 함께 보존한다', () => {
  assert.equal(typeof context.listingHref, 'function');
  assert.equal(context.listingHref('abc',2,'token'), '/listings/abc?category_id=2&t=token');
  assert.equal(context.listingHref('abc'), '/listings/abc');
  assert.equal(context.categoryFromParam('7'),7);
  for (const bad of [undefined,['2','7'],'-1','0','x','1.2','1000000']) assert.equal(context.categoryFromParam(bad),undefined);
});
