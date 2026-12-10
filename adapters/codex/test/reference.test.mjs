import test from 'node:test'
import assert from 'node:assert/strict'
import {referenceCases,matrixCompleteness} from './ui/matrix.mjs'
test('matrixCompleteness',()=>{
 const rows=referenceCases()
 matrixCompleteness(rows)
 assert.equal(new Set(rows.map(r=>r.key)).size,17)
 assert.deepEqual([...new Set(rows.filter(r=>r.key==='content').map(r=>r.sub))].sort(),['en','ev','pt','pw','rl'])
 assert.equal(new Set(rows.filter(r=>r.key==='list').map(r=>r.sub)).size,3)
 assert.throws(()=>matrixCompleteness(rows.filter(r=>r.id!=='potions-edit')),/potions-edit/)
 assert.throws(()=>matrixCompleteness([...rows,rows.find(r=>r.id==='relics-library')]),/relics-library/)
})
