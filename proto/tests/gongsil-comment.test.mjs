// 실행: node --test tests/gongsil-comment.test.mjs
// 공실이(찍스) 추천 한마디: Gemini에 보내는 내용과, 받은 답을 검사하는 규칙을 확인한다. 외부 연결 없음.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildGongsilCommentUser, GONGSIL_COMMENT_MAX, GONGSIL_COMMENT_SCHEMA, GONGSIL_COMMENT_SYSTEM, toGongsilComment } from '../lib/ai/gongsil-comment.ts';

const item = (rank) => ({ rank, place: `달서구 이곡동 ${rank}층`, deposit: 400, rent: 35, maintenance_fee: null, area_pyeong: 15, recommended_use: '카페', score: 94.1 });

test('보내는 내용: 조건·매물 수·상위 3곳만 담고, 개인정보 칸은 없다', () => {
  const sent = JSON.parse(buildGongsilCommentUser({ category: '식음료', conditions: ['달서구', '월세+관리비 100만원 이하'], total: 12, items: [1, 2, 3, 4, 5].map(item) }));
  assert.deepEqual(Object.keys(sent), ['category', 'conditions', 'total', 'items']);
  assert.equal(sent.items.length, 3);
  assert.deepEqual(Object.keys(sent.items[0]), ['rank', 'place', 'deposit', 'rent', 'maintenance_fee', 'area_pyeong', 'recommended_use', 'score']);
});

test('지시문: 없는 정보를 지어내지 말고 장담하지 말라고 적혀 있다', () => {
  assert.match(GONGSIL_COMMENT_SYSTEM, /지어내지 않는다/);
  assert.match(GONGSIL_COMMENT_SYSTEM, /장담하지 않는다/);
  assert.deepEqual(GONGSIL_COMMENT_SCHEMA.required, ['comment']);
});

test('받은 답 검사: 정상 문장은 공백을 정리해 그대로 쓴다', () => {
  assert.equal(toGongsilComment({ comment: '  1번은 월세가 가장 낮고\n점수도 높아예.  현장은 꼭 확인해 보이소. ' }), '1번은 월세가 가장 낮고 점수도 높아예. 현장은 꼭 확인해 보이소.');
});

test('받은 답 검사: 모양이 다르거나 너무 짧거나 링크·연락처가 있으면 쓰지 않는다', () => {
  for (const bad of [null, 'text', {}, { comment: 3 }, { comment: '좋아예' }, { comment: '자세한 건 https://example.com 에서 보이소 꼭이예' }, { comment: '문의는 a@example.com 으로 주이소 꼭이예' }]) {
    assert.equal(toGongsilComment(bad), null);
  }
});

test('받은 답 검사: 너무 길면 끝난 문장까지만 쓰고, 자를 곳이 없으면 쓰지 않는다', () => {
  const long = `${'1번은 월세가 낮아예. '.repeat(30)}`;
  const cut = toGongsilComment({ comment: long });
  assert.ok(cut && cut.length <= GONGSIL_COMMENT_MAX && cut.endsWith('.'));
  assert.equal(toGongsilComment({ comment: '가'.repeat(400) }), null);
});
