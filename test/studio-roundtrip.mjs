import {test} from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {readFile,mkdir} from 'node:fs/promises'
import {setTimeout as delay} from 'node:timers/promises'
import {startDaemon} from '../daemon.mjs'
import {connectWorker} from '../worker.mjs'
import {workflowFixture} from '../../studio/adapters/codex/test/fixtures.mjs'
import {createHost} from '../../studio/adapters/codex/src/host.mjs'
import {withWorkspaceLock} from '../../studio/adapters/codex/src/review-store.mjs'

async function setup(t,{full=false,partial=false,reviewCheckpoint,nativeCtx,codeAnswer}={}){
  const f=await workflowFixture()
  const root=join(f.home,'service')
  const calls=[]
  let service,worker
  async function start(){
    service=await startDaemon({root,overrides:{
      inspect:async()=>({codex:{available:true,models:['mock']}}),
      run:async(host,{prompt})=>{calls.push({host,prompt});return '交叉审查通过'}
    }})
    worker=connectWorker(nativeCtx||{},{root,interval:25,overrides:nativeCtx?{}:{
      inspect:async()=>({models:['test/model'],available:true,background:true}),
      run:async({prompt})=>{
        calls.push({host:'dsh',prompt})
        if(codeAnswer)return JSON.stringify({replacements:[{before:'Draw();',after:'Draw(); Gain();'}],explanation:'增加特殊效果',notes:[]})
        if(prompt.includes('assignments'))return JSON.stringify({assignments:[]})
        if(!prompt.includes('selection'))return JSON.stringify({description:'获得格挡。'})
        if(full)return JSON.stringify({items:[{name:'雾灯',kind:'cards',line:partial?1:2,excerpt:doc.split('\n').slice(1).join('\n')}]})
        return JSON.stringify({items:['雾灯','石壁','回流'].map((name,n)=>({name,kind:'cards',line:n*2+1,excerpt:'### '+name+'\n获得5点格挡。'}))})
      }
    }})
    for(let i=0;i<100&&!service.adapters.dshModel();i++)await delay(25)
    assert.ok(service.adapters.dshModel())
  }
  async function end(){await worker.close();await service.close()}
  await start()
  t.after(end)
  const client=async dsh=>{
    const other=join(f.workspace,'other')
    await mkdir(other,{recursive:true})
    const host=await createHost({...f.config,...(dsh?{setDataRoot:dir=>{process.env.DSH_HOME=dir},data:other,reviewCheckpoint}:{}),collabHome:root},f.load)
    if(dsh){
      const config=await host.dispatch('source-configure',{path:f.source})
      assert.ok(config.body.ok,JSON.stringify(config.body.error))
    }
    await host.agent({action:'open',project:f.project})
    return async(action,args={})=>{
      const reply=await host.dispatch(action,{projectRoot:f.project,modId:'ExampleMod',...args})
      if(!reply.body.ok)throw Error(reply.body.error?.message||'unexpected response')
      return reply.body
    }
  }
  const a=await client(false)
  const doc=full?'## 卡牌\n### 雾灯\n类名：FogLamp\n类型：技能\n费用：1\n效果：获得5点格挡。':'## 卡牌\n'+['前界','雾灯','石壁','回流','右界'].map(x=>'### '+x+'\n获得5点格挡。').join('\n')
  const state={version:1,items:[],docs:[{id:'source',title:'灯',content:doc,category:'设计',status:'定稿'}]}
  const key={kind:'design',name:'workspace'}
  const {revision}=await a('project-record-read',key)
  await a('project-design-save',{...key,revision,value:state})
  await a('collab-bind',{confirm:true})
  const args={kind:'selection',purpose:'recognize',docId:'source',content:doc,start:doc.indexOf('### 雾'),end:doc.indexOf('### 右'),to:'dsh',display:'background',reviewer:'codex'}
  if(full)Object.assign(args,{start:partial?doc.indexOf('###'):0,end:doc.length,reviewer:null})
  return {a,client,f,root,state,args,key,calls,restart:async()=>{await end();await start()}}
}

test('actual Studio hosts and independent service: approve three of five, audit, restart, apply from DSH only once, undo',async t=>{
  const {a,client,f,args,key,calls,restart}=await setup(t)
  const plan=await a('collab-plan',args)
  assert.equal(plan.requests,2)
  assert.doesNotMatch(plan.materials,/前界|右界/)
  assert.equal(calls.length,0)
  const accepted=await a('collab-submit',{planId:plan.planId,confirm:true})
  await assert.rejects(a('collab-submit',{planId:plan.planId,confirm:true}))
  const id=accepted.tasks[0].id
  let list
  for(let n=0;n<100;n++){
    list=await a('collab-list')
    if(list.tasks.every(t=>t.status==='review'))break
    await delay(35)
  }
  assert.deepEqual(list.tasks.map(t=>t.status),['review','review'])
  assert.equal(calls.length,2)
  for(const {prompt} of calls)assert.doesNotMatch(prompt,/前界|右界/)
  assert.equal(calls[1].host,'codex')
  const previous=await a('collab-review',{id})
  assert.ok(previous.canApply,previous.preview)
  await restart()
  const d=await client(true)
  await assert.rejects(d('collab-list'))
  await d('collab-bind',{confirm:true})
  const r=await d('collab-review',{id})
  assert.ok(r.canApply,r.preview)
  await assert.rejects(d('collab-apply',{id,revision:r.revision,dirty:true,confirm:true}))
  await d('collab-apply',{id,revision:r.revision,confirm:true})
  const disk=()=>readFile(join(f.project,'.modstudio/design/workspace.json'),'utf8').then(JSON.parse)
  assert.deepEqual((await disk()).items.map(i=>i.name),['雾灯','石壁','回流'])
  const batchId='bridge-'+id
  const summary=(await d('review-state')).batches.find(b=>b.id===batchId)
  assert.equal(summary?.count,3)
  const page=await d('review-inspect',{batchId})
  assert.equal(page.rows.length,3)
  assert.deepEqual(page.rows.map(row=>row.name).sort(),['雾灯','石壁','回流'].sort())
  assert.ok(page.rows.some(row=>row.status!=='blocked'),JSON.stringify(page.rows.map(row=>row.reason)))
  await assert.rejects(d('collab-apply',{id,revision:r.revision,confirm:true}))
  const undo=await d('collab-review',{id})
  assert.ok(undo.canUndo,undo.preview)
  await d('collab-undo',{id,revision:undo.revision,confirm:true})
  assert.deepEqual((await disk()).items,[])
  assert.ok(!(await d('review-state')).batches.some(b=>b.id===batchId))
  assert.equal(calls.length,2)
})
test('content review of the same accepted entry has only one owner across both hosts',async t=>{
  const {a,client,args}=await setup(t)
  const d=await client(true)
  await d('collab-bind',{confirm:true})
  const plan=await a('collab-plan',{...args,reviewer:null})
  const {tasks:[{id}]}=await a('collab-submit',{planId:plan.planId,confirm:true})
  for(let n=0;n<100&&(await d('collab-list')).tasks[0].status!=='review';n++)await delay(35)
  const r=await d('collab-review',{id})
  await d('collab-apply',{id,revision:r.revision,confirm:true})
  const batchId='bridge-'+id
  const first=await a('review-inspect',{batchId}), second=await d('review-inspect',{batchId})
  const row=first.rows.find(r=>r.status!=='blocked')
  const decisions=[{id:row.id}]
  await d('review-apply',{token:second.token,decisions,confirm:true})
  await assert.rejects(a('review-apply',{token:first.token,decisions,confirm:true}))
  const fresh=await a('review-inspect',{batchId})
  assert.equal(fresh.rows.find(x=>x.id===row.id).status,'finished')
  assert.ok(!(await a('collab-review',{id})).canUndo)
})
test('interrupted private preset save cannot give two hosts the same entry',async t=>{
  let stop=true
  const {a,client,args}=await setup(t,{full:true,partial:true,reviewCheckpoint:stage=>{
    if(stop&&stage==='drafts'){stop=false;throw Error('fixture interrupted')}
  }})
  const d=await client(true)
  await d('collab-bind',{confirm:true})
  const plan=await a('collab-plan',args)
  const {tasks:[{id}]}=await a('collab-submit',{planId:plan.planId,confirm:true})
  for(let n=0;n<100&&(await d('collab-list')).tasks[0].status!=='review';n++)await delay(35)
  const r=await d('collab-review',{id})
  await d('collab-apply',{id,revision:r.revision,confirm:true})
  const batchId='bridge-'+id
  const first=await a('review-inspect',{batchId}), second=await d('review-inspect',{batchId})
  const decisions=[{id:first.rows[0].id}]
  assert.equal(first.rows[0].status,'new',first.rows[0].reason)
  await assert.rejects(d('review-apply',{token:second.token,decisions,confirm:true}))
  assert.equal(stop,false)
  await assert.rejects(a('review-apply',{token:first.token,decisions,confirm:true}))
  const recovered=await d('review-recover',{confirm:true})
  assert.equal(recovered.report.results[0].action,'create')
})
test('Studio sends an explicitly approved selection to the native worker and imports from the other host',async t=>{
  const {fixture}=await import('./native.fixture.mjs')
  const {ctx,native,calls,scripts}=fixture(t)
  native.close()
  ctx.llm.prepareCall=async config=>({config,async *stream(input){
    assert.deepEqual(input.tools,[])
    calls.push(input.messages[0].content[0].text)
    const text=JSON.stringify({items:[{name:'雾灯',kind:'cards',line:1,excerpt:'### 雾灯\n获得5点格挡。'}]})
    yield {type:'text-delta',index:0,text}
    yield {type:'finish',reason:{kind:'stop'}}
  }})
  const {a,client,args}=await setup(t,{nativeCtx:ctx})
  const plan=await a('collab-plan',{...args,engine:'workflow',reviewer:null})
  assert.match(plan.summary,/原生 Workflow/)
  assert.equal(calls.length,0)
  const {tasks:[{id}]}=await a('collab-submit',{planId:plan.planId,confirm:true})
  const d=await client(true)
  await d('collab-bind',{confirm:true})
  for(let n=0;n<80&&(await d('collab-list')).tasks[0].status!=='review';n++)await delay(35)
  const r=await d('collab-review',{id})
  assert.equal(scripts.length,1)
  assert.equal(calls.length,1)
  assert.doesNotMatch(calls[0],/前界|右界/)
  assert.ok(r.canApply,r.preview)
  await d('collab-apply',{id,revision:r.revision,confirm:true})
  assert.equal((await a('collab-list')).tasks[0].status,'applied')
})
test('explicit independent comparison uses same selection and never forwards replies',async t=>{
  const {a,args,calls}=await setup(t)
  const plan=await a('collab-plan',{...args,reviewer:null,compare:true})
  assert.equal(plan.requests,2)
  await a('collab-submit',{planId:plan.planId,confirm:true})
  for(let n=0;n<100&&calls.length<2;n++)await delay(35)
  assert.equal(calls.length,2)
  assert.equal(calls[0].prompt,calls[1].prompt)
  assert.notEqual(calls[0].host,calls[1].host)
})
test('remote review uses only confirmed preset fields, refuses changes on the source after dispatch',async t=>{
  const {a,client,f}=await setup(t)
  const preset={uid:'my-card',className:'Mist',title:'雾',cost:1,type:'Skill'}
  const save=cost=>a('save-drafts',{drafts:{cards:[{...preset,cost}]}})
  await save(1)
  const plan=await a('collab-plan',{kind:'cards',purpose:'design',display:'background',to:'dsh',cards:[{id:preset.uid}]})
  const {tasks:[{id}]}=await a('collab-submit',{planId:plan.planId,confirm:true})
  const d=await client(true)
  await d('collab-bind',{confirm:true})
  for(let n=0;n<80&&(await d('collab-list')).tasks[0].status!=='review';n++)await delay(35)
  const preview=await d('collab-review',{id})
  assert.ok(preview.canApply,preview.preview)
  assert.match(preview.preview,/Mist/)
  await d('save-drafts',{drafts:{cards:[{...preset,uid:'different',cost:3}]}})
  assert.equal((await d('collab-review',{id})).canApply,false)
  await d('save-drafts',{drafts:{cards:[]}})
  assert.ok((await d('collab-review',{id})).canApply)
  await withWorkspaceLock(f.project,()=>assert.rejects(save(2)))
  await save(2)
  await assert.rejects(d('collab-apply',{id,revision:preview.revision,confirm:true}))
  assert.equal((await d('collab-review',{id})).canApply,false)
})
test('confirmed code dependency verifies afterHash, refuses later disk edits and permits ordered undo',async t=>{
  const {a,f,calls}=await setup(t,{codeAnswer:true})
  const {writeFile}=await import('node:fs/promises')
  const dir=join(f.project,'Scripts','Cards')
  await mkdir(dir,{recursive:true})
  const cards=[{id:'Lamp'},{id:'Tide',dependsOn:['Lamp']}]
  for(const {id} of cards)await writeFile(join(dir,id+'.cs'),
    'namespace ExampleMod;\npublic class '+id+' : CustomCardModel {\n public void Play() { Draw(); }\n}\n')
  await a('scan')
  const plan=await a('collab-plan',{kind:'cards',purpose:'implement',display:'background',to:'dsh',cards})
  const {tasks:[{id:first},{id:last}]}=await a('collab-submit',{planId:plan.planId,confirm:true})
  async function waitFor(status){
    for(let n=0;n<100;n++){
      if((await a('collab-list')).tasks[1].status===status)return
      await delay(30)
    }
    assert.fail('missing '+status)
  }
  const decide=async(id,action='apply')=>{
    const preview=await a('collab-review',{id})
    assert.ok(preview.revision,preview.preview)
    return a('collab-'+action,{id,revision:preview.revision,confirm:true})
  }
  await waitFor('blocked')
  await decide(first)
  await decide(last)
  await waitFor('review')
  const file=join(dir,'Lamp.cs'),source=await readFile(file,'utf8')
  assert.match(source,/Gain/)
  await writeFile(file,source+'\n')
  await assert.rejects(decide(last))
  await writeFile(file,source)
  await decide(last)
  await assert.rejects(decide(first,'undo'))
  await decide(last,'undo')
  await decide(first,'undo')
  assert.equal(calls.length,2)
})
test('Studio saved cards, parallel batch, explicit dependency confirmation and reversal',async t=>{
  const {a,f,calls}=await setup(t)
  const {writeFile}=await import('node:fs/promises')
  await mkdir(join(f.project,'Scripts','Cards'),{recursive:true})
  const cards=['Lamp','Stone','Tide'].map(id=>({id,name:id,to:'dsh',dependsOn:id==='Tide'?['Lamp']:[]}))
  for(const {id} of cards)await writeFile(join(f.project,'Scripts','Cards',id+'.cs'),
    'namespace ExampleMod;\npublic class '+id+' : CustomCardModel {\n public void Play() { Draw(); }\n}\n')
  await a('scan')
  const options={kind:'cards',purpose:'design',display:'background',to:'dsh',cards}
  const plan=await a('collab-plan',options)
  assert.equal(plan.requests,3)
  const r=await a('collab-submit',{planId:plan.planId,confirm:true})
  const [one,two,three]=r.tasks.map(c=>c.id)
  async function until(id,state){
    for(let n=0;n<120;n++){
      const tasks=(await a('collab-list')).tasks
      if(tasks.find(item=>item.id===id)?.status===state)return
      await delay(30)
    }
    assert.fail('missing '+state)
  }
  await until(one,'review');await until(two,'review');await until(three,'blocked')
  assert.equal(calls.length,2)
  const dep=await a('collab-review',{id:three})
  assert.match(dep.preview,/获得格挡/)
  await a('collab-apply',{id:three,revision:dep.revision,confirm:true})
  await until(three,'review')
  assert.equal(calls.length,3)
  assert.match(calls[2].prompt,/获得格挡/)
  const proposal=await a('collab-review',{id:one})
  assert.ok(proposal.canApply,proposal.preview)
  await a('collab-apply',{id:one,revision:proposal.revision,confirm:true})
  const downstream=await a('collab-review',{id:three})
  assert.ok(downstream.canApply,downstream.preview)
  await a('collab-apply',{id:three,revision:downstream.revision,confirm:true})
  await until(three,'applied')
  const thirdUndo=await a('collab-review',{id:three})
  await a('collab-undo',{id:three,revision:thirdUndo.revision,confirm:true})
  await until(three,'undone')
  assert.equal(calls.length,3)
  const reversed=await a('collab-review',{id:one})
  assert.ok(reversed.canUndo,reversed.preview)
  await a('collab-undo',{id:one,revision:reversed.revision,confirm:true})
  await until(one,'undone')
})
