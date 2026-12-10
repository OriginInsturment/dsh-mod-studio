import test from 'node:test'
import assert from 'node:assert/strict'
import {overviewCounts} from '../src/shell/model.mjs'
test('count matched class once, count its two sources independently',()=>{
 const [character,card]=overviewCounts({project:{cards:[{className:'A'},{className:'B'}]}},{cards:[{className:'B'},{className:'C'}],characters:[{uid:'a',className:'Hero'}],character:{uid:'a',className:'Hero'}})
 assert.deepEqual([card.code,card.preset,card.total],[2,2,3])
 assert.equal(character.total,1)
})
