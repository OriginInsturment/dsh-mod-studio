import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile,rm,writeFile} from 'node:fs/promises'
import path from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {workflowFixture} from './fixtures.mjs'
import {createHost} from '../src/host.mjs'
import {createLocalData} from '../src/local-data.mjs'
import {designDigest} from '../src/shell/design-model.mjs'

test('模拟识别→复核→补全→生成：只可对照同一 Mod 的唯一正式绑定，执行和返回前重验',async t=>{
  const f=await workflowFixture()
  t.after(()=>rm(f.home,{recursive:true,force:true}))
  const issued=[],gate=Promise.withResolvers()
  const aiRunner=async({prompt})=>{
    issued.push(prompt)
    if(issued.length===1)return {items:[{kind:'cards',name:'墨羽',line:1,end:2,
      fields:[{key:'cost',value:'1',line:2}],parts:[]}]}
    return gate.promise
  }
  const host=await createHost({...f.config,aiRunner},f.load)
  const call=async(action,args)=>(await host.dispatch(action,{projectRoot:f.project,modId:'ExampleMod',...args})).body
  const ok=async(...args)=>{
    const result=await call(...args)
    assert.ok(result.ok,result.error?.message)
    return result
  }
  async function settle(action,args){
    for(let n=0;n<200;n++){
      const result=await ok(action,args)
      if(result.status!=='running')return result
      await delay(10)
    }
    assert.fail('任务超时')
  }
  const excerpt='墨羽\n1费 技能'
  const value={version:1,items:[],docs:[{id:'d',category:'设计',title:'原稿',content:excerpt+'\n未选片段'}]}
  await ok('project-design-save',{kind:'design',name:'workspace',value})
  const selection={docIds:['d'],designDigest:await designDigest(value,['d']),confirm:true}
  const plan=await ok('review-ai-plan',selection)
  const task=await ok('review-ai-start',{...selection,planId:plan.planId})
  const {batchId}=await settle('review-ai-read',{jobId:task.jobId})
  const {token,rows}=await ok('review-inspect',{batchId})
  const {pending:[entry],workspace}=await ok('review-apply',{token,confirm:true,decisions:[{id:rows[0].id}]})
  assert.ok(!workspace.items[0].files&&!workspace.items[0].candidate)
  const className='InkWing'
  await ok('review-complete',{pendingId:entry.id,revision:entry.revision,confirm:true,patch:{className,type:'Skill'}})
  await host.agent({action:'sync',write:true})
  const {scan}=await ok('scan')
  const {file}=scan.items.find(i=>i.className===className)
  const ref={kind:'cards',uid:entry.id,file,className,name:'不同的展示名'}
  const args={ref,primary:file}
  const preview=()=>ok('entry-ai-plan',args)
  const local=createLocalData(f.config.data,async()=>{})
  const ledger=await local.review.get(f.project)
  const save=data=>local.review.save(f.project,data)
  const first=await preview()
  assert.equal(first.materials[1]?.text,excerpt)
  const designId=first.materials[1].id
  assert.equal((await ok('entry-ai-plan',{...args,designId:''})).materials.length,1)
  assert.equal((await ok('entry-ai-plan',{...args,ref:{...ref,uid:'wrong'}})).materials.length,1)
  assert.equal((await call('entry-ai-plan',{...args,designId:'made-up',materials:first.materials})).ok,false)
  const start=planId=>({ref,planId,confirm:true})
  const planned=await preview()
  const foreign=structuredClone(ledger)
  foreign.requests[0].modId='Other'
  await save(foreign)
  assert.equal((await call('entry-ai-start',start(planned.planId))).ok,false)
  assert.equal((await call('entry-ai-plan',{...args,designId,ledger})).ok,false)
  const [binding]=ledger.bindings
  for(const bindings of [[{...binding,docId:'other'}],[{...binding,designId:'other'}],
    [{...binding,uid:'fake'}],[{...binding,className:'Fake'}],
    [binding,{...binding,designId:'other'}],[binding,{...binding,designId:'other',className:'Other'}]]){
    await save({...ledger,bindings})
    assert.equal((await preview()).materials.length,1)
  }
  await save({...ledger,pending:[entry]})
  assert.equal((await preview()).materials.length,1)
  await save(ledger)
  const target=path.join(f.project,file)
  const source=await readFile(target,'utf8')
  await writeFile(target,source+'\n// hand edited')
  assert.equal((await preview()).materials.length,1)
  await writeFile(target,source)
  assert.equal(issued.length,1)
  const {jobId}=await ok('entry-ai-start',start((await preview()).planId))
  for(let i=0;i<100&&issued.length<2;i++)await delay(10)
  assert.equal(issued.length,2)
  assert.doesNotMatch(issued[1],/未选片段/)
  assert.equal(JSON.parse(issued[1].split('\n').at(-1)).materials.at(-1).text,excerpt)
  await save(foreign)
  gate.resolve({effects:[],comparison:[],related:[]})
  assert.equal((await settle('entry-ai-read',{ref,jobId})).status,'stale')
  assert.equal(await local.entryAI.get(f.project),null)
})
