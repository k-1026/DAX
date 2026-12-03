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
function render(score) {
  assert.equal(typeof components.ScoreRing, 'function');
  return renderToStaticMarkup(createElement(components.ScoreRing, { score }));
}

test('85점은 100점 만점의 원형 그래프와 읽을 수 있는 숫자로 표시한다', () => {
  const html = render(85);
  assert.ok(html.includes('85점 (100점 만점)'));
  assert.ok(html.includes('stroke-dashoffset="15"'));
  assert.ok(html.includes('>85<'));
});

test('0점과 미확정을 구분하고 100점도 그대로 표시한다', () => {
  assert.ok(render(0).includes('0점 (100점 만점)'));
  assert.ok(render(null).includes('점수 미확정'));
  assert.ok(render(null).includes('미확정'));
  assert.ok(render(100).includes('stroke-dashoffset="0"'));
});
