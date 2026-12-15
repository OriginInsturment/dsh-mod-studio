import test from 'node:test'
import assert from 'node:assert/strict'
import {workflowFixture} from './fixtures.mjs'
import {createHost} from '../src/host.mjs'
import {createLocalData} from '../src/local-data.mjs'
test('only the current project can release a specific waiting task',async()=>{
  const f=await workflowFixture(),calls=[]
  const host=await createHost({...f.config,desktopTasks:{release:async args=>{calls.push(args);return {released:true}}}},f.load)
  await host.agent({action:'open',project:f.project})
  const body={projectRoot:f.project,modId:'ExampleMod',jobId:'job',id:'task',settings:{model:'gpt-6.2-astra',effort:'high'},confirm:true}
  for(const change of [{confirm:false},{modId:'other'},{projectRoot:'other'},{id:''}]){
    const result=await host.dispatch('desktop-ai-release',{...body,...change})
    assert.ok(result.status>=400)
  }
  assert.equal(calls.length,0)
  assert.equal((await host.dispatch('desktop-ai-release',body)).body.released,true)
  assert.equal(calls[0].root,f.project)
})

test('desktop preferences are scoped to root and Mod ID, never store per-turn text',async()=>{
  const f=await workflowFixture(),host=await createHost(f.config,f.load)
  await host.agent({action:'open',project:f.project})
  const read=(action,args)=>host.dispatch('desktop-ai-settings-'+action,{projectRoot:f.project,modId:'ExampleMod',...args})
  const settings={model:'gpt-6.2-astra',effort:'high'}
  assert.equal((await read('save',{settings:{...settings,instruction:'private'}})).status,200)
  const local=createLocalData(f.config.data,async()=>{})
  assert.equal(await local.aiSettings.get(f.project,'Other'),null)
  assert.deepEqual((await local.aiSettings.get(f.project,'ExampleMod')).settings,settings)
  await local.aiSettings.save(f.project,{modId:'Other',settings:{...settings,effort:'low'}})
  assert.deepEqual((await read('read',{})).body.settings,settings)
  assert.equal((await read('save',{modId:'Other',settings})).status,409)
  assert.equal((await read('save',{settings:{model:settings.model}})).status,400)
})
