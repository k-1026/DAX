import {test} from 'node:test';
import assert from 'node:assert/strict';
const tour = await import('../lib/search/tutorial.ts').catch(e=>{if(e.code==='ERR_MODULE_NOT_FOUND')return {};throw e;});

test('실제 업종 선택과 검색 완료를 순서대로 거쳐야 결과 안내로 간다',()=>{
  assert.equal(typeof tour.tutorialStep,'function');
  let step=tour.tutorialStep('hidden',{type:'start'});
  assert.equal(step,'category');
  step=tour.tutorialStep(step,{type:'selected',valid:true});
  assert.equal(step,'recommend');
  step=tour.tutorialStep(step,{type:'apply',valid:true});
  assert.equal(step,'waiting');
  assert.equal(tour.tutorialStep(step,{type:'finished',success:false}),'recommend');
  step=tour.tutorialStep(step,{type:'finished',success:true});
  assert.equal(step,'results');
  assert.equal(tour.tutorialStep(step,{type:'complete'}),'hidden');
});

test('업종을 해제하면 선택 단계로 돌아가고 건너뛰기·재시작이 가능하다',()=>{
  assert.equal(typeof tour.tutorialStep,'function');
  assert.equal(tour.tutorialStep('recommend',{type:'selected',valid:false}),'category');
  assert.equal(tour.tutorialStep('category',{type:'apply',valid:false}),'category');
  assert.equal(tour.tutorialStep('category',{type:'finished',success:true}),'category');
  assert.equal(tour.tutorialStep('waiting',{type:'later'}),'hidden');
  assert.equal(tour.tutorialStep('hidden',{type:'start'}),'category');
  assert.equal(tour.tutorialStep('hidden',{type:'selected',valid:true}),'hidden');
});
