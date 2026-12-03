import { test } from 'node:test';
import assert from 'node:assert/strict';
import { previewHtml } from '../lib/mail/preview.ts';

test('메일 미리보기의 링크는 새 탭으로 열린다', () => {
  const html = previewHtml('<p><a href="https://example.com/?gu=중구">조건으로 검색하기</a></p>');
  assert.ok(html.startsWith('<base target="_blank">'));
  assert.ok(html.includes('조건으로 검색하기'));
});
