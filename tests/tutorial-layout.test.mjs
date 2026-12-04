import {test} from 'node:test';
import assert from 'node:assert/strict';
const layout = await import('../lib/search/tutorial-layout.ts').catch(e=>{if(e.code==='ERR_MODULE_NOT_FOUND')return {};throw e;});

test('PC·모바일의 세 단계에서 안내창이 강조 영역과 겹치지 않는다',()=>{
  assert.equal(typeof layout.placeTutorial,'function');
  const cases = [
    [1280,720,{left:20,top:115,width:450,height:145}],
    [1280,720,{left:770,top:55,width:180,height:50}],
    [1280,720,{left:20,top:220,width:930,height:488}],
    [390,844,{left:20,top:110,width:350,height:190}],
    [390,844,{left:20,top:760,width:270,height:55}],
    [390,844,{left:20,top:0,width:350,height:844}],
  ];
  for(const [width,height,hole] of cases) {
    for(const cardHeight of [150,205,300]) {
      const result=layout.placeTutorial(hole,{width,height},{width:320,height:cardHeight});
      const card={...result.card,width:320,height:cardHeight};
      const spot=result.spotlight;
      const overlaps = card.left < spot.left+spot.width && card.left+card.width > spot.left && card.top < spot.top+spot.height && card.top+card.height > spot.top;
      assert.equal(overlaps,false,JSON.stringify({width,height,hole,cardHeight,result}));
      assert.ok(card.top>=12 && card.top+card.height<=height-12);
      assert.ok(spot.height>0 && spot.width>0);
    }
  }
});
