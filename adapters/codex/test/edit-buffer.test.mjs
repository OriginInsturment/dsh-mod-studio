import test from 'node:test'
import assert from 'node:assert/strict'
import {createEditSession} from '../src/shell/edit-buffer.mjs'
const ctx={state:{root:'test'},api:async()=>({ok:true,records:[]})}
const ctl=(id,extra)=>({kind:'cards',id:JSON.stringify(['cards',id]),dirty:()=>true,...extra})
test('只询问当前项，保存成功后预览一次',async()=>{
  const calls=[],s=createEditSession({...ctx,navigate:(tab,focus)=>calls.push([tab,focus])})
  await s.ready
  s.register(ctl('B')).change({uid:'B'})
  let choice='save',ok=true
  const a=s.register(ctl('A',{choose:async()=>choice,commit:async()=>{calls.push('commit:A');return ok}}))
  a.change({uid:'A'})
  const focus={file:'a.cs'}
  await Promise.all([s.requestPreview(focus),s.requestPreview(focus)])
  assert.deepEqual(calls.splice(0),['commit:A',['preview',focus]])
  assert.equal(s.list().length,2)
  choice='saved';await s.requestPreview();assert.deepEqual(calls.splice(0),[['preview',undefined]])
  choice='back';await s.requestPreview();assert.deepEqual(calls,[])
  choice='save';ok=false;await s.requestPreview();assert.deepEqual(calls.splice(0),['commit:A'])
  a.release();await s.requestPreview();assert.deepEqual(calls,[['preview',undefined]])
})
test('保存失败重试、旧版清除与离页恢复',async()=>{
  let failed=true,records=[]
  const c={...ctx,api:async(op,p)=>{
    if(op.endsWith('read'))return {ok:true,records}
    if(failed)throw Error('offline')
    if(p.record)records=[p.record]
    return {ok:true}
  }}
  const s=createEditSession(c);await s.ready
  const a=s.register(ctl('A')),rev=a.change({uid:'A'})
  await assert.rejects(s.flush())
  failed=false;await a.retry()
  a.change({uid:'A',title:'末字'})
  await a.clear(rev)
  a.release();await s.flush()
  const next=createEditSession(c);await next.ready
  assert.equal(next.list()[0].value.title,'末字')
})
test('过期读不恢复，读失败时禁止覆盖',async()=>{
  let active=true
  const s=createEditSession({...ctx,isCurrentProject:()=>active,api:async()=>({ok:true,records:[{id:'old'}]})})
  active=false;await s.ready;assert.deepEqual(s.list(),[])
  const bad=createEditSession({...ctx,api:async()=>{throw Error('failed')}})
  await bad.ready
  assert.throws(()=>bad.register(ctl('A')).change({uid:'A'}))
})

test('取消补写失败的新版本，删除失败重试成功后清理内存',async()=>{
  let saved,offline=false,removeFailed=true
  const s=createEditSession({...ctx,api:async(op,{record,rev})=>{
    if(op.endsWith('read'))return {ok:true,records:[]}
    if(op.endsWith('put')){
      if(offline)throw Error('offline')
      saved=record
    }else{
      if(removeFailed||saved.rev!==rev)throw Error('remove failed')
      saved=null
    }
    return {ok:true}
  }})
  await s.ready
  const a=s.register(ctl('A'))
  a.change({uid:'A'},'old')
  await s.flush()
  offline=true
  const version=a.change({uid:'A',title:'latest'},'old')
  await assert.rejects(s.flush())
  offline=false
  assert.equal(await a.clear(version),false)
  assert.equal(saved.rev,version)
  assert.equal(saved.baseline,'old')
  removeFailed=false
  assert.equal(await a.retry(),true)
  assert.equal(saved,null)
  assert.deepEqual(s.list(),[])
})
