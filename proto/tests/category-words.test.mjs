import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectCategory } from '../lib/search/category-words.ts';

test('문장 속 업종 말을 스코어링 업종으로 맞춘다', () => {
  assert.equal(detectCategory('수성구 15평 카페 월세 300 이하'), '식음료');
  assert.equal(detectCategory('중구 학원 자리'), '교육');
  assert.equal(detectCategory('필라테스 할 2층'), '운동시설');
  assert.equal(detectCategory('네일샵 10평'), '뷰티');
  assert.equal(detectCategory('치과 개원'), '의료');
  assert.equal(detectCategory('작은 사무실'), '사무업무');
  assert.equal(detectCategory('달서구 20평 월세 100'), null);
});

test('여러 업종 말이 있으면 먼저 나온 것을 고른다', () => {
  assert.equal(detectCategory('카페 겸 사무실'), '식음료');
  assert.equal(detectCategory('사무실 겸 카페'), '사무업무');
});
