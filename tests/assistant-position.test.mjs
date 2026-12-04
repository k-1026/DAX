import {test} from 'node:test';
import assert from 'node:assert/strict';
const position=await import('../lib/ai/assistant-position.ts').catch(e=>{if(e.code==='ERR_MODULE_NOT_FOUND')return {};throw e;});
test('캐릭터와 머리 위 말풍선이 PC·모바일 화면 밖으로 나가지 않는다',()=>{
  assert.equal(typeof position.clampAssistantPosition,'function');
  assert.deepEqual(position.clampAssistantPosition({right:900,bottom:900},{width:390,height:844}),{right:222,bottom:616});
  assert.deepEqual(position.clampAssistantPosition({right:-40,bottom:-20},{width:1440,height:900}),{right:8,bottom:8});
  assert.deepEqual(position.clampAssistantPosition({right:16,bottom:16},{width:390,height:844}),{right:16,bottom:16});
});
