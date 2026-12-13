import test from 'node:test'
import assert from 'node:assert/strict'
import {workflowFixture} from './fixtures.mjs'
import {createEditSession} from '../src/shell/edit-buffer.mjs'
import {withDeckOwner} from '../src/shell/card-revision-id.mjs'
import {mkdtemp} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import path from 'node:path'
test('independent writers use the same disk lock and never replace another card',async()=>{
  const home=await mkdtemp(path.join(tmpdir(),'revision-test-'))
  const stores=await Promise.all([1,2,3].map(async n=>{
    const mod=await import('../src/edit-buffer-store.mjs?independent='+n)
    return mod.createEditBufferStore(home,async()=>{},true)
  }))
  const put=(store,n)=>{
    const uid='source-card:'+n
    return store.put(home,{id:JSON.stringify(['cards',uid]),kind:'cards',rev:1,title:uid,value:{uid,sourceCard:true}})
  }
  await Promise.all(stores.map(put))
  assert.equal((await stores[0].read(home)).length,3)
})
test('conflict recovery forgets only the local edit, not the newer saved revision',async()=>{
  const {host,project}=await workflowFixture()
  const ctx={state:{root:project},api:async(action,payload)=>{
    const {body}=await host.dispatch(action,payload)
    if(!body.ok)throw Error(body.error?.message)
    return body
  }}
  const a=createEditSession(ctx),b=createEditSession(ctx)
  await Promise.all([a.ready,b.ready])
  const uid='source-card:Example',id=JSON.stringify(['cards',uid])
  const ctl={id,kind:'cards'}
  const draft=amount=>({uid,sourceCard:true,values:{Damage:amount}})
  b.register(ctl).change(draft(10));await b.flush()
  a.register(ctl).change(draft(11))
  await assert.rejects(a.flush())
  await a.reloadSource(id,true)
  await a.flush()
  assert.deepEqual(a.list()[0].value,draft(10))
})
test('only a unique starting deck may supply a missing character and copy count',()=>{
  const card={className:'Hit'},hero={className:'A',startingCardCounts:[{name:'Hit',count:3}]}
  assert.deepEqual(withDeckOwner(card,{characters:[hero]}),{...card,starter:true,starterFor:'A',starterCount:3})
  assert.equal(withDeckOwner(card,{characters:[hero,{...hero,className:'B'}]}),card)
})

test('original card edits never become presets or legacy buffers; stale removal is rejected',async()=>{
  const {host,project}=await workflowFixture()
  const send=async(action,p={})=>(await host.dispatch('edit-buffer-'+action,{projectRoot:project,...p})).body
  const uid='source-card:'+JSON.stringify(['ExampleMod','Scripts/Hero.cs','','Hero'])
  const id=JSON.stringify(['cards',uid])
  const record={id,kind:'cards',title:'原卡修改 · Hero',rev:3,value:{uid,sourceCard:true,values:{Hits:2}}}
  const before=(await host.dispatch('state',{})).body.drafts
  assert.equal((await send('put',{record})).ok,true)
  assert.deepEqual((await send('read')).records,[])
  assert.deepEqual((await send('read',{includeSourceCards:true})).records,[record])
  assert.equal((await send('put',{record:{...record,rev:9},previousRev:1})).ok,false)
  assert.deepEqual((await send('read',{includeSourceCards:true})).records,[record])
  assert.equal((await send('remove',{id,rev:2})).ok,false)
  assert.equal((await send('remove',{id,rev:3})).ok,true)
  assert.deepEqual((await send('read',{includeSourceCards:true})).records,[])
  assert.deepEqual((await host.dispatch('state',{})).body.drafts,before)
})
