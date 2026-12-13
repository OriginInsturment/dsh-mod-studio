import test from 'node:test'
import assert from 'node:assert/strict'
import {projectThread} from '../src/background-recognition.mjs'
import {hash} from '../src/review-store.mjs'

// Read the same receipt format as persisted records, including pre-t16 ones.
const receipt=(requestId,threadId,replacedThreads,modId='A')=>({
  requestId,threadId,modId,source:'model',transport:'chat',
  ...(replacedThreads?{replaceBusy:true,replacedThreads}:{}),
  threadKey:hash(['root',modId,requestId,threadId,...(replacedThreads?[replacedThreads]:[])])
})
const active=(...requests)=>projectThread({root:'root',requests},'A')
const old=receipt('one','original'),next=receipt('two','replacement',['original'])
test('replacement persists across jobs, ignores other projects and preserves pre-t16 receipts',()=>{
  const other=receipt('other','unrelated',undefined,'B')
  assert.equal(active(other),undefined)
  assert.equal(active(old,other),'original')
  assert.equal(active(old,other,next,receipt('three','replacement')),'replacement')
  assert.equal(active(old,next,receipt('four','latest',['replacement','intermediate'])),'latest')
})
test('unconfirmed, broken, cyclic or altered project thread transitions fail closed',()=>{
  for(const bad of [receipt('two','unexpected'),{...next,replaceBusy:false},{...next,threadId:'changed'},
    {...next,replacedThreads:['unrelated']},receipt('two','new',['unrelated']),
    receipt('two','original',['original']),receipt('two','new',['original','original'])])
    assert.throws(()=>active(old,bad),/无法核实/)
  assert.throws(()=>active(old,next,receipt('three','original',['replacement'])),/无法核实/)
})
