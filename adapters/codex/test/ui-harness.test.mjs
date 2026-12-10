import test from 'node:test'
import assert from 'node:assert/strict'
import {freshFixture} from './ui/fixtures.mjs'
test('freshFixture isolates projects, saved data and design sources',async()=>{
 const a=await freshFixture('design'),b=await freshFixture('code')
 assert.notEqual(a.root,b.root)
 assert.notEqual(a.data,b.data)
 assert.equal(b.docs.length,0)
 assert.ok(a.docs.length)
 await assert.rejects(freshFixture('../user'))
})
