import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import ts from 'typescript';

const source = await readFile(new URL('../app/_components/recommend-loading.tsx',import.meta.url),'utf8');
const compiled = ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText;
const components = {};
new Function('require','exports',compiled)(createRequire(import.meta.url),components);

test('첫 진입 로딩에는 조건 적용용 AI 진행 화면을 표시하지 않는다',()=>{
  const html=renderToStaticMarkup(createElement(components.RecommendLoading));
  assert.ok(!html.includes('AI 에이전트가 일하고 있어요'));
  assert.ok(!html.includes('AI 검색 중'));
  assert.ok(html.includes('매물을 불러오고 있어요'));
  assert.ok(!html.includes('/characters/jjiks-searching-transparent.webp'));
});

test('조건 적용 로딩에는 추천 진행 안내를 표시한다',()=>{
  assert.equal(typeof components.RecommendProgress,'function');
  const html=renderToStaticMarkup(createElement(components.RecommendProgress));
  assert.ok(!html.includes('AI 에이전트가 일하고 있어요'));
  assert.ok(!html.includes('추천 준비 작업'));
  assert.ok(html.includes('role="status"'));
  assert.ok(html.includes('role="progressbar"'));
  assert.ok(!html.includes('aria-valuenow'), '서버가 제공하지 않는 처리율을 표시하지 않는다');
  assert.ok(html.includes('/characters/jjiks-searching-transparent.webp'));
});
