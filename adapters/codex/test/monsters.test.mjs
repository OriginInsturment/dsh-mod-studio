import test from 'node:test'
import assert from 'node:assert/strict'
import {monsterDetail,ruleDetail} from '../src/shell/monsters.mjs'
test('tier damage keeps hits and marks intent mismatch',()=>{
 const d=monsterDetail({design:{rules:['r'],details:{tiers:[{damage:14,hits:2,intent:15},{}]}}})
 assert.equal(d.tiers[0].mismatch,true);assert.equal(d.tiers[1].hp,null);assert.deepEqual(d.ruleIds,['r'])
 assert.deepEqual(ruleDetail({design:{details:{appliesTo:['elite']}}}).appliesTo,['elite'])
})
