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

function render(rent, fee) {
  return renderToStaticMarkup(createElement(components.StudioDetail, {
    view: 'simulator', onBack() {}, guest: true,
    candidates: [{ id: 'example', title: '검증 매물', place: '검증', rent, fee }],
  }));
}

test('시뮬레이터는 AI 대기 없이 계산기를 열고 판정 대신 비율을 보여 준다', () => {
  const html = render(100, 10);
  assert.ok(!html.includes('TEST_AI_WAIT'));
  assert.ok(html.includes('계산기'));
  assert.ok(html.includes('4.4%'));
  for (const word of ['안정적', '위험 신호', '조금 부담', '10% 이하', '15%']) assert.ok(!html.includes(word));
});

test('관리비 미기재는 월세만 계산하고 기존 안내를 유지한다', () => {
  const html = render(100, null);
  assert.ok(html.includes('4.0%'));
  assert.ok(html.includes('관리비 미기재'));
  assert.ok(html.includes('관리비가 적혀 있지 않아 월세만으로 계산했어요'));
});

test('월세 미기재는 계산할 수 없다고 표시한다', () => {
  const html = render(null, 10);
  assert.ok(html.includes('월세가 적혀 있지 않아요'));
  assert.ok(html.includes('—'));
});
