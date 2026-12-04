import { test } from 'node:test';
import assert from 'node:assert/strict';
const summary = await import('../lib/ai/summary-bar.ts').catch(e => { if(e.code==='ERR_MODULE_NOT_FOUND') return {}; throw e; });
const base = {total:3414,by_gu:[{name:'달서구',count:949},{name:'수성구',count:714}],by_dong:[],monthly_p25:72.4,monthly_p75:250.1,monthly_median:140,new_count:0};

test('검색 집계를 한 문장과 세 개의 요약 값으로 만든다', () => {
  assert.equal(typeof summary.summaryBarContent, 'function');
  assert.deepEqual(summary.summaryBarContent(base), {
    sentence:'달서구에 조건에 맞는 매물이 가장 많이 모여 있어요.',
    total:'3,414',area:'달서구',monthly:'72~250만원',
  });
});

test('단일 지역과 정보가 없는 집계를 구분한다', () => {
  assert.equal(typeof summary.summaryBarContent, 'function');
  const one = summary.summaryBarContent({...base,by_gu:[{name:'중구',count:3}]});
  assert.equal(one.sentence,'중구에서 조건에 맞는 매물을 찾았어요.');
  const missing = summary.summaryBarContent({...base,by_gu:[],monthly_p25:null});
  assert.equal(missing.area,'정보 없음');
  assert.equal(missing.monthly,'정보 없음');
});

test('0원은 정보 없음으로 바꾸지 않는다', () => {
  assert.equal(typeof summary.summaryBarContent, 'function');
  assert.equal(summary.summaryBarContent({...base,monthly_p25:0,monthly_p75:0}).monthly,'0~0만원');
});

test('결과가 없으면 남아 있는 지역·금액을 요약하지 않는다', () => {
  assert.equal(typeof summary.summaryBarContent, 'function');
  assert.deepEqual(summary.summaryBarContent({...base,total:0}), {
    sentence:'조건에 맞는 매물이 없어 지역이나 금액 조건을 조금 넓혀보세요.',
    total:'0',area:'해당 없음',monthly:'해당 없음',
  });
});
