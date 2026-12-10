import test from 'node:test'
import assert from 'node:assert/strict'
import {ancientDetail} from '../src/shell/ancients.mjs'
test('show numbered acts in Chinese without altering unknown conditions',()=>{
 const act=acts=>ancientDetail({design:{details:{acts}}}).acts
 assert.deepEqual(act([1,2,'3','特殊条件']),['第一幕','第二幕','第三幕','特殊条件'])
 assert.equal(act(2),'第二幕')
 assert.equal(act(undefined),null)
})
test('two pools and unknown dialogue remain separate',()=>{
 const d=ancientDetail({design:{details:{pools:[{weight:3,relics:['New']},{weight:1,relics:['Seal'],drawRule:'每池抽一个'}],dialogues:[{lines:4},{lines:0},{}]}}},[{className:'Seal'}])
 assert.deepEqual(d.pools.map(x=>x.weight),[3,1]);assert.equal(d.pools[0].drawRule,null)
 assert.equal(d.pools[0].relics[0].status,'未定位')
 assert.equal(d.pools[1].relics[0].status,'已定位')
 assert.deepEqual(d.dialogues.map(x=>x.lines),[4,0,null])
})
