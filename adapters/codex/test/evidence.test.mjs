import test from 'node:test'
import assert from 'node:assert/strict'
import {pairEvidence} from './ui/evidence.mjs'
test('evidence rejects missing, mismatched or unstable frames',()=>{
 const side={viewport:{width:440,height:620},stable:true}
 const pair=pairEvidence(side,side)
 assert.equal(pair.left.viewport.width,pair.right.viewport.width)
 for(const bad of [null,{...side,stable:false},{...side,text:''},{...side,failed:['frame']},{...side,errors:['error']},{...side,viewport:{width:441,height:620}}])assert.throws(()=>pairEvidence(side,bad))
})
