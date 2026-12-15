import test from 'node:test'
import assert from 'node:assert/strict'
import {setTimeout as delay} from 'node:timers/promises'
import {workflowFixture} from './fixtures.mjs'
import {respond} from './recognition-fixture.mjs'
import {createHost} from '../src/host.mjs'
import {designDigest} from '../src/shell/design-model.mjs'
import {recognitionStages} from '../src/recognition-cache.mjs'

test('三种计划互不借用',()=>{
  assert.deepEqual(recognitionStages('quick'),['extract'])
  assert.deepEqual(recognitionStages('deep'),['understand','extract','audit'])
  assert.deepEqual(recognitionStages('team'),['mechanics','cards','other','audit'])
  assert.throws(()=>recognitionStages('unknown'))
})

for(const mode of ['quick','deep'])test('desktop '+mode+' binds the selected set and settings before sending and during reuse',async()=>{
  const f=await workflowFixture()
  const calls=[]
  const gate=Promise.withResolvers()
  const host=await createHost({...f.config,desktopTasks:{receipt:async()=>{}},chatRunner:async({beforeSend,prompt,mode})=>{
    await beforeSend()
    calls.push(mode)
    await gate.promise
    return respond(JSON.parse(prompt.split('\n').at(-1)))
  }},f.load)
  await host.agent({action:'open',project:f.project})
  const call=async(action,args)=>(await host.dispatch(action,{projectRoot:f.project,modId:'ExampleMod',...args})).body
  const ok=async(...args)=>{
    const result=await call(...args)
    assert.equal(result.ok,true,result.error?.message)
    return result
  }
  const docIds=['a','b'],value={version:1,items:[],docs:docIds.map(id=>({id,title:id,content:'设定'+id,category:'设计'}))}
  await ok('project-design-save',{kind:'design',name:'workspace',value})
  const settings={model:'gpt-6.3-astra',effort:'high',instruction:''}
  const args={mode,docIds,designDigest:await designDigest(value,docIds),settings,transport:'chat',textReceipt:true}
  const plan=await ok('review-ai-plan',args)
  const start={...args,planId:plan.planId,confirm:true}
  for(const mode of ['team','unknown',null]){
    assert.equal((await call('review-ai-plan',{...args,mode})).ok,false)
    assert.equal((await call('review-ai-start',{...start,mode})).ok,false)
  }
  for(const change of [{mode:mode==='deep'?'quick':'deep'},{mode:undefined},{settings:{...settings,effort:'low'}},{docIds:['a'],designDigest:await designDigest(value,['a'])}])
    assert.equal((await call('review-ai-start',{...start,...change})).ok,false)
  assert.deepEqual(calls,[])
  let job=await ok('review-ai-start',start)
  const restored=await ok('review-ai-read')
  gate.resolve()
  assert.equal(restored.status,'running')
  assert.deepEqual(restored.changedIds,[])
  for(let i=0;i<150&&job.status==='running';i++){
    await delay(10)
    job=await ok('review-ai-read',{jobId:job.jobId})
  }
  assert.equal(job.status,'ready',job.message)
  for(const snapshot of [plan,restored,job]){
    assert.equal(snapshot.mode,mode)
    assert.deepEqual(snapshot.stages,recognitionStages(mode))
    assert.deepEqual(snapshot.settings,{model:settings.model,effort:settings.effort,instructionHash:''})
  }
  assert.deepEqual(calls,[mode])
  assert.deepEqual((await ok('review-ai-plan',{...args,mode:mode==='deep'?'quick':'deep'})).reuseIds,[])
  assert.deepEqual((await ok('review-ai-plan',args)).reuseIds,docIds)
  assert.deepEqual((await ok('review-ai-plan',{...args,mode:undefined})).reuseIds,[])
  assert.deepEqual((await ok('review-ai-plan',{...args,docIds:['a'],designDigest:await designDigest(value,['a'])})).reuseIds,[])
  value.docs[1].content='新设定'
  const {revision}=await ok('project-record-read',{name:'workspace',kind:'design'})
  await ok('project-design-save',{kind:'design',name:'workspace',value,revision})
  assert.deepEqual((await ok('review-state')).recognitionStates.map(s=>s.status),['changed','changed'])
})
