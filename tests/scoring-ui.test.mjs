import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

// 실제 query.ts를 컴파일해 실행한다. 브라우저 FormData 경계만 Node FormData로 대체한다.
const source = await readFile(new URL('../lib/search/query.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
const query = {};
new Function('require', 'exports', compiled)((name) => {
  if (name === './ranges') return { RANGES: { area: { min: 0, max: 400 }, deposit: { max: 10000 }, rent: { max: 700 } } };
  throw new Error(`Unexpected import: ${name}`);
}, query);
const NativeFormData = globalThis.FormData;
const form = (entries) => { const data = new NativeFormData(); for (const [k,v] of entries) data.append(k,v); return data; };

test('선택 업종을 검색 주소에 포함하고 해제·잘못된 값은 제거한다', () => {
  globalThis.FormData = class { constructor(data) { return data; } };
  try {
    assert.equal(query.queryFromForm(form([['category_id','2']])), '/?category_id=2');
    for (const value of ['', '0', '-1', '2x', '1.5', '1000000']) {
      assert.equal(query.queryFromForm(form([['category_id',value]])), '/');
    }
    assert.equal(query.queryFromForm(form([['category_id','7'],['gu','수성구'],['rent_max','100']])), '/?category_id=7&gu=%EC%88%98%EC%84%B1%EA%B5%AC&rent_max=100');
  } finally { globalThis.FormData = NativeFormData; }
});
