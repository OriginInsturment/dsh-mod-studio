import test from 'node:test'
import assert from 'node:assert/strict'
import {makeNavigation} from '../src/shell/navigation.mjs'
test('same page focus, preview return and project epoch',async()=>{
 const n=makeNavigation('A','cards')
 n.view.filters={pool:'PoolA'}
 n.navigate('cards',{id:'u'})
 n.navigate('preview',{file:'a.cs'})
 n.back()
 assert.equal(n.focus.id,'u')
 assert.equal(n.view.filters.pool,'PoolA')
 n.publishSave('a','error')
 n.publishSave('b','saved')
 assert.equal(n.status,'error')
 const off=n.beforeProjectChange('saving',async()=>{throw Error('write failed')})
 await assert.rejects(n.flush(),/write failed/)
 off();await n.flush()
 const b=makeNavigation('B','overview')
 assert.equal(b.status,'idle')
 assert.deepEqual(b.focus,{})
})
