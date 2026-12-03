import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const source = await readFile(new URL('../app/_components/studio-views.tsx', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText;
const components = {};
new Function('require', 'exports', compiled)(name => {
  if (name === './ai-working') return { AiWorking: () => createElement('p', null, 'TEST_AI_WAIT') };
  if (name === './mail-status-actions') return {};
  return require(name);
}, components);

test('현장 체크리스트는 AI 대기 없이 고정 7개 항목과 기기 저장 안내를 표시한다', () => {
  const html = renderToStaticMarkup(createElement(components.StudioDetail, {
    view: 'checklist', onBack() {}, candidates: [], guest: true,
  }));
  assert.ok(!html.includes('TEST_AI_WAIT'));
  assert.equal((html.match(/type="checkbox"/g) ?? []).length, 7);
  assert.ok(html.includes('등기부등본으로 소유자·근저당 확인'));
  assert.ok(html.includes('평일/주말 유동 인구 직접 확인'));
  assert.ok(html.includes('체크는 이 기기에만 저장돼요'));
  assert.ok(html.includes('모두 해제'));
});
