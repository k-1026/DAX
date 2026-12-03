import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tokenCounts } from '../lib/ai/token-usage.ts';

test('Gemini 사용량에서 입력·출력·생각 토큰을 꺼낸다', () => {
  assert.deepEqual(tokenCounts({ total_input_tokens: 120, total_output_tokens: 30, total_thought_tokens: 8, total_tokens: 158 }), { input: 120, output: 30, thought: 8 });
});

test('사용량이 없거나 이상한 값이면 0으로 본다', () => {
  assert.deepEqual(tokenCounts(undefined), { input: 0, output: 0, thought: 0 });
  assert.deepEqual(tokenCounts({ total_input_tokens: -3, total_output_tokens: 'x', total_thought_tokens: Number.NaN }), { input: 0, output: 0, thought: 0 });
  assert.deepEqual(tokenCounts({ total_input_tokens: 10.7 }), { input: 10, output: 0, thought: 0 });
});
