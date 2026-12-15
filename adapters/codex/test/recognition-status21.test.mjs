import test from 'node:test'
import assert from 'node:assert/strict'
import {setTimeout as delay} from 'node:timers/promises'
import {createElement} from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
import {workflowFixture} from './fixtures.mjs'
import {make} from './recognition-fixture.mjs'
import {createHost} from '../src/host.mjs'
import {designDigest} from '../src/shell/design-model.mjs'
import {TaskPanel} from '../src/shell/recognition.mjs'
import {hash,ledgerFor} from '../src/review-store.mjs'
import {checkAnswers} from '../src/ai-document.mjs'
import {recognitionIndex,selection,savePage} from '../src/recognition-cache.mjs'

const modId='ExampleMod',mode='deep',settings={model:'gpt-6.3-astra',effort:'high',instruction:''}
const item={kind:'mechanism',name:'星灯',line:1,end:2,parts:[],behaviors:[],insights:[],
  fields:[{key:'description',line:2,value:'获得星光'}]}
const content='星灯\n获得星光'
const html=task=>renderToStaticMarkup(createElement(TaskPanel,{ai:{task}}))

async function oldPage(count=1,modify=()=>{}){
  const f=await make(count),{docs,w,ids:docIds,root,store}=f
  docs[0].content=content
  await f.save()
  const ledger=await ledgerFor(store,root)
  const args={docIds,modId,mode,settings,transport:'chat',desktop:true,designDigest:await designDigest(w,docIds)}
  const plan=()=>selection({root,project:{modId}},args,w,ledger)
  const {options,inputs,summary}=await plan()
  const requestId='legacy',batchId='model-'+requestId,docId=docIds[0]
  const req={...options,...summary,source:'model',scope:'selected',seq:++ledger.seq,requestId,batchId,inputs,
    jobStatus:'error',groups:[{groupId:'g',docIds}],pages:[],failures:[],startedIds:docIds}
  const {parsed}=checkAnswers([docs[0]],{items:[item]},true,true)[0]
  const reason='终审删改了 1 条字段，原因待核对。'
  const issue={line:1,name:item.name,reason}
  parsed.audit={version:1,changes:[{...issue,previous:item.fields}]}
  parsed.issues=[issue]
  parsed.warnings=['第 1 行'+reason]
  modify(parsed)
  savePage(req,inputs[0],'g',parsed)
  req.failures.push({docId,message:'终审核对仍有待确认项。'+parsed.warnings[0]})
  if(count>1)req.failures.push({docId:docIds[1],message:'AI 遗漏了该稿件。'})
  req.message=count+' 份未完成。'+req.failures[0].message
  const refs=[{docId,requestId,signature:req.pages[0].signature}]
  req.view={refs,designDigest:await designDigest(w,[docId])}
  req.signature=hash([batchId,refs,req.view.designDigest])
  ledger.requests.push(req)
  await store.save(root,ledger)
  return {...f,req,ledger,plan,read:()=>f.ok('review-ai-read'),state:()=>f.ok('review-state')}
}

test('t20 旧记录只读核验，侧栏和解析提示使用完整字段，复用后保留提示',async()=>{
  const f=await oldPage()
  const snapshot=structuredClone(f.ledger)
  const task=await f.read()
  assert.equal(task.status,'ready')
  assert.deepEqual(task.failedIds,[])
  assert.equal(task.auditCount,1)
  assert.match(html(task),/识别完成.*待核对/)
  assert.doesNotMatch(html(task),/重试|部分识别/)
  const [state]=(await f.state()).recognitionStates
  assert.equal(state.status,'ready')
  assert.match(state.issues[0].explanation,/描述原值仍在/)
  const {batch}=await f.inspect(task)
  assert.equal(batch.warnings.length,1)
  assert.match(batch.warnings[0],/星灯.*描述原值仍在/)
  assert.deepEqual((await f.plan()).summary.sendIds,[])
  assert.deepEqual(f.ledger,snapshot)
  assert.deepEqual(await f.store.get(f.root),snapshot)
})

test('t20 真实失败保留重试，不重复发送同批有终审提示的已核验稿',async()=>{
  const f=await oldPage(2)
  const task=await f.read()
  assert.equal(task.status,'error')
  assert.deepEqual(task.failedIds,['d1'])
  assert.match(task.message,/1 份未完成。AI 遗漏/)
  assert.match(html(task),/部分识别.*重试此篇/)
  assert.deepEqual((await f.state()).recognitionStates.map(x=>x.status),['ready','failed'])
  assert.deepEqual((await f.plan()).summary.sendIds,['d1'])
  const warnings=(await f.inspect(task)).batch.warnings
  assert.equal(warnings.length,2)
  assert.match(warnings.join(''),/遗漏.*原值仍在/)
})

test('t20 的行为、结论和通读结论逐条解释，原记录中的提示键和初稿保持不变',async()=>{
  const idea={kind:'meaning',origin:'explicit',target:'',text:'星灯提供星光',lines:[1,2]}
  const behavior={line:2,quote:'获得星光',trigger:'',origin:'explicit',actions:['获得星光'],assets:[],
    condition:{op:'unknown',keys:[],text:''},cleanup:'',dependencies:[]}
  const f=await oldPage(1,p=>{
    for(const [reason,previous] of [
      ['终审删改了 1 条行为，原因待核对。',[behavior]],
      ['终审删改了 1 条结论，原因待核对。',[idea]],
      ['终审未覆盖通读结论，原因待核对。',[idea]]
    ]){
      const issue={line:1,name:item.name,reason}
      p.issues.push(issue)
      p.audit.changes.push({...issue,previous})
      p.warnings.push('第 1 行'+reason)
    }
  })
  const task=await f.read()
  assert.equal(task.status,'ready')
  assert.equal(task.auditCount,4)
  const [state]=(await f.state()).recognitionStates
  assert.match(state.issues[1].explanation,/第 2 行.*行为/)
  assert.match(state.issues[2].explanation,/含义.*星灯提供星光/)
  assert.match(state.issues[3].explanation,/含义.*星灯提供星光/)
  assert.doesNotMatch((await f.inspect(task)).batch.warnings.join(''),/原因待核对/)
  assert.deepEqual(await f.store.get(f.root),f.ledger)
})

test('旧稿签名、原文和真实失败均不得因终审提示改为成功',async()=>{
  const f=await oldPage()
  for(const update of [
    req=>{req.pages[0].signature='invalid'},
    req=>{req.signature='invalid'},
    req=>{req.pages[0].parsed.audit.changes[0].previous[0].value='已改'},
    req=>{req.failures[0].message='后台识别失败'}
  ]){
    const ledger=structuredClone(f.ledger)
    update(ledger.requests[0])
    await f.store.save(f.root,ledger)
    assert.equal((await f.read()).status,'error')
    assert.notEqual((await f.state()).recognitionStates[0].status,'ready')
  }
  await f.store.save(f.root,f.ledger)
  f.docs[0].content+='\n修改'
  await f.save()
  assert.equal((await f.state()).recognitionStates[0].status,'changed')
  assert.equal((await f.read()).batchId,undefined)
  assert.equal(recognitionIndex(f.ledger,modId,f.w).view(f.req).historyOnly,true)
})

test('额外拒绝、整项丢失、本地隔离、空结果和结构错位均保留失败状态',async()=>{
  for(const modify of [
    p=>{p.warnings.unshift('有条目未通过原文核验');p.issues.unshift({name:'旧项',line:1,reason:'已跳过'})},
    p=>{p.audit.changes[0].previous=p.items[0]},
    p=>{delete p.audit.changes[0].previous},
    p=>{p.items=[]},
    p=>{p.issues[0].name='不同名称'},
    p=>{p.audit.changes[0].previous=[{}]},
    p=>{p.items[0].modelEvidence.omittedFields=['subtype']}
  ]){
    const f=await oldPage(1,modify)
    assert.equal((await f.read()).status,'error')
    assert.notEqual((await f.state()).recognitionStates[0].status,'ready')
    assert.deepEqual((await f.plan()).summary.sendIds,['d0'])
  }
})

test('新 CLI 终审仅改字段时一次完成，缓存和重开面板仍展示核对数',async()=>{
  const f=await workflowFixture(),docIds=['d']
  let calls=0
  const recognitionCli={login:async()=>{},run:async({schema})=>{
    calls++
    if(schema.properties.terms)return {terms:[],categories:[],dependencies:[],themes:[]}
    if(schema.properties.add)return {remove:[],replace:[{id:1,item:{...item,fields:[]}}],add:[]}
    return {items:[item]}
  }}
  const host=await createHost({...f.config,recognitionCli,desktopTasks:{}},f.load)
  const call=async(action,args={})=>{
    const result=(await host.dispatch(action,{projectRoot:f.project,modId,...args})).body
    assert.ok(result.ok,result.error?.message)
    return result
  }
  const value={version:1,items:[],docs:[{id:'d',title:'稿',content,category:'设计',status:'草稿'}]}
  const record={name:'workspace',kind:'design'}
  const {revision}=await call('project-record-read',record)
  await call('project-design-save',{...record,value,revision})
  const args={docIds,modId,settings,mode,transport:'cli',designDigest:await designDigest(value,docIds)}
  for(let i=0;i<2;i++){
    const plan=await call('review-ai-plan',args)
    assert.deepEqual(plan.sendIds,i?[]:docIds)
    let job=await call('review-ai-start',{...args,planId:plan.planId,confirm:true})
    for(let n=0;job.status==='running'&&n<200;n++){
      await delay(20)
      job=await call('review-ai-read')
    }
    assert.equal(job.status,'ready',job.message)
    assert.equal(job.auditCount,1)
    assert.equal((await call('review-ai-read')).auditCount,1)
    assert.deepEqual(job.failedIds,[])
    const {batch}=await call('review-inspect',{batchId:job.batchId,sources:[]})
    assert.equal(batch.warnings.length,1)
    assert.match(batch.warnings[0],/终审字段待核对.*未找到对应字段/)
    assert.equal(calls,3)
  }
})
