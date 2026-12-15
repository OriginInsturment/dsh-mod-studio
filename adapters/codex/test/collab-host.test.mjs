import test from 'node:test'
import assert from 'node:assert/strict'
import {readWorkspace} from '../src/review-store.mjs'
import {workflowFixture} from './fixtures.mjs'
import {createHost} from '../src/host.mjs'
test('协作服务离线时原创作台保留，不能按错误 Mod 或未保存内容派发',async()=>{
  const f=await workflowFixture()
  const host=await createHost({...f.config,collabHome:f.home},f.load)
  const call=async(action,args={})=>(await host.dispatch('collab-'+action,{projectRoot:f.project,modId:'ExampleMod',...args})).body
  assert.equal((await call('status')).online,false)
  assert.equal((await call('status',{modId:'Other'})).ok,false)
  assert.equal((await call('plan',{dirty:true})).ok,false)
  assert.equal(await readWorkspace(f.project),null)
  assert.equal((await host.dispatch('state')).body.ok,true)
})
