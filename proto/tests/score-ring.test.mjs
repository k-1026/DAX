import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';

const source = await readFile(new URL('../app/_components/score-ring.tsx', import.meta.url), 'utf8').catch(error => { if (error.code === 'ENOENT') return ''; throw error; });
const components = {};
new Function('require', 'exports', ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText)(createRequire(import.meta.url), components);
function render(score, showDecimal = false) {
  assert.equal(typeof components.ScoreRing, 'function');
  return renderToStaticMarkup(createElement(components.ScoreRing, { score, showDecimal }));
}

test('85점은 타원형 배지에 숫자와 점을 나란히 표시한다', () => {
  const html = render(85);
  assert.ok(html.includes('85점 (100점 만점)'));
  assert.ok(!html.includes('<svg'));
  assert.ok(html.includes('w-[78px]'));
  assert.ok(html.includes('h-[52px]'));
  assert.ok(html.includes('rounded-full'));
  assert.ok(html.includes('>85<'));
});

test('0점과 미확정을 구분하고 100점도 그대로 표시한다', () => {
  assert.ok(render(0).includes('0점 (100점 만점)'));
  assert.ok(render(null).includes('점수 미확정'));
  assert.ok(render(null).includes('미확정'));
  assert.ok(render(100).includes('100점 (100점 만점)'));
});

test('정수 표시가 같은 점수만 소수 첫째 자리로 구분하고 원본은 변경하지 않는다', () => {
  const scores = [91.2, 90.8, 89.1, null, 0, 0];
  const tied = components.tiedRoundedScores(scores);
  assert.deepEqual([...tied], [91, 0]);
  assert.ok(render(91.2, true).includes('91.2점 (100점 만점)'));
  assert.ok(render(90.8, true).includes('90.8점 (100점 만점)'));
  assert.ok(render(91, true).includes('91.0점 (100점 만점)'));
  assert.equal(scores[0], 91.2);
});
