import { test } from 'node:test';
import assert from 'node:assert/strict';
import { maskPersonalInfo } from '../lib/ai/mask.ts';

test('AI에 보내는 글에서 이메일·전화번호를 가린다', () => {
  assert.equal(maskPersonalInfo('수성구 15평 카페 010-1234-5678 abc@test.com 으로 연락'), '수성구 15평 카페 (전화번호) (이메일) 으로 연락');
  assert.equal(maskPersonalInfo('월세 300 이하 15평'), '월세 300 이하 15평');
  assert.equal(maskPersonalInfo('보증금 20000000원'), '보증금 20000000원');
});

import { isRetryableStatus, retryDelayMs } from '../lib/ai/retry.ts';

test('408·429·5xx와 응답 없음만 다시 묻는다', () => {
  for (const s of [408, 429, 500, 503, undefined]) assert.equal(isRetryableStatus(s), true, String(s));
  for (const s of [400, 401, 403, 404]) assert.equal(isRetryableStatus(s), false, String(s));
});

test('다시 묻는 간격은 1초, 2초, 4초…로 늘고 8초를 넘지 않는다', () => {
  assert.deepEqual([0, 1, 2, 3, 6].map(retryDelayMs), [1000, 2000, 4000, 8000, 8000]);
});
