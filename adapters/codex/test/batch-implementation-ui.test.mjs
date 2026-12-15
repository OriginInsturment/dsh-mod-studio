import test from 'node:test'
import assert from 'node:assert/strict'
import { createElement as h } from 'react'
import { renderToStaticMarkup as render } from 'react-dom/server'
import { BatchImplementation, BatchDialog, BatchForm, BatchPreview, BatchReview, checkBatchPlan, checkBatchJob } from '../src/shell/batch-implementation.mjs'
import { ProposalFiles, GroupHistory, GroupConfirmation, GroupReceipt, groupRequest, linkedItems, checkGroupHistory, checkGroupReceipt } from '../src/shell/proposal-review.mjs'

const settings = { model:'gpt-6.2-astra', effort:'high' }
const items = [
  { id:'m', name:'界域', kind:'mechanism', files:[], excerpt:'界域结合原文' },
  { id:'c', name:'灯', kind:'cards', files:['Scripts/Lamp.cs'], excerpt:'灯原文' }
]
const groups = items.map(item => ({ item, rules:[{ id:item.id+'1' }] }))
const request = { selected:['m','c'], policy:'phase', settings, repairLimit:1 }
const stages = items.map(({id,name},i) => ({ label:name, ids:[id],
  files:[{ file:i?'Scripts/Lamp.cs':'Scripts/Field.cs', before:i?'old':null, base:i?'old':'class Field {}' }],
  references:i?['Scripts/Field.cs']:[], materials:[{ label:'行为依据', text:'完整材料'+id }] }))
const plan = { planId:'plan', ...settings, policy:'phase', repairLimit:1, items:items.map((item,i)=>({...item,files:[stages[i].files[0].file]})),
  groups:[['m'],['c']], tiers:{m:'base',c:'content'}, edges:[['m','c']], stops:[1,2], missing:[], blocked:[], stages }
const change = { file:'Scripts/Field.cs', creating:true, before:'', after:'new',
  diff:[{kind:'add',text:'new'}], summary:'新增界域', notes:[] }
const proposal = { digest:'hash', changes:[change], compileStatus:'skipped', diagnostics:['环境不可用'] }

test('恢复入口仅匹配同工程和 Mod，禁止新计划时仍能读取已有进度', () => {
  const view = { batchJobs:new Map([[JSON.stringify(['A','Demo']),'job']]) }
  const page = (root, modId) => render(h(BatchImplementation, {
    ctx:{desktopAI:true, implementationEnabled:true, state:{root,project:{modId}}, view}, groups, disabled:true
  }))
  assert.match(page('A','Demo'),/AI 实现计划/)
  assert.doesNotMatch(page('A','Demo'),/disabled=/)
  assert.match(page('B','Demo'),/disabled=/)
  assert.match(page('B','Demo'),/写入历史/)
  assert.match(page('A','Other'),/disabled=/)
})

test('范围、审阅频率和修复上限独立选择，只有未关联机制填写类名', () => {
  const html = render(h(BatchForm, { groups, form:{ ...request, scope:'all', instruction:'', classes:{} },
    preferences:{settings}, chosenIds:['m'], currentId:'c' }))
  for (const name of ['单项','勾选','全部','逐项','分阶段','最终确认','修复上限','界域结合原文','灯原文','Scripts/Lamp.cs','推理强度'])
    assert.ok(html.includes(name),name)
  assert.match(html,/value="phase" selected/)
  assert.match(html,/界域.*机制类名/s)
  assert.equal((html.match(/<input /g) || []).length,2)
  assert.match(html,/界域 命名空间/)
  assert.match(html,/Scripts\/Mechanisms\/Mechanism[A-Z0-9]+\.cs/)
  const expanded = render(h(BatchForm,{groups, form:{...request,scope:'included',instruction:'',classes:{}},
    preferences:{settings}, chosenIds:[],currentId:'c'}))
  assert.match(expanded,/含已加入依赖 · 2 项/)
  assert.match(expanded,/单项 · 1 项/)
})

test('核对完整材料和已有实现，漏选项、阻塞原因与独立分支同时可见', () => {
  const html = render(h(BatchPreview, { plan:{...plan, missing:['m'], blocked:[{id:'c',reason:'缺玩法决定'}]}, groups, onInclude:()=>{} }))
  for (const name of ['界域','灯','缺玩法决定','加入依赖','完整材料m','完整材料c','old','class Field {}','Scripts/Field.cs','Scripts/Lamp.cs'])
    assert.ok(html.includes(name),name)
  assert.doesNotMatch(html,/确认写入/)
})

test('拒绝扩大范围、遗漏条目、变更模型、阶段材料缺失的计划', () => {
  assert.doesNotThrow(() => checkBatchPlan(plan, request))
  for (const patch of [{model:'other'}, {policy:'final'}, {repairLimit:2}, {groups:[['m']]},
    {stages:[...stages, {...stages[0], ids:['unapproved']}]}, {stages:[stages[0], {...stages[1],materials:[]}]},
    {stages:[{...stages[0],ids:['m','c']}]}, {groups:[['m','c']], stops:[1]}])
    assert.throws(() => checkBatchPlan({...plan,...patch}, request))
})

test('审阅只推进提案，最终差异显示全部文件，编译失败仅在上限内提供修复', () => {
  const ui = (status, compileStatus, attempt=0,repairable=true) => render(h(BatchReview, {
    job:{status, stageIndex:status==='review'?0:1, attempt:0, repairUsed:attempt, plan, proposal:{...proposal,compileStatus,
      repairable,changes:[change, {...change,file:'Scripts/Lamp.cs',summary:'修改灯'}]}} }))
  assert.match(ui('review','skipped'),/确认并继续/)
  assert.match(ui('review','skipped'),/只读.*Scripts\/Field\.cs/s)
  assert.doesNotMatch(ui('review','failed'),/确认并继续/)
  const ready = ui('ready','passed')
  assert.match(ready,/Scripts\/Field\.cs.*新增界域.*Scripts\/Lamp\.cs.*修改灯/s)
  assert.match(ready,/仅预览.*界域.*Scripts\/Field\.cs.*灯.*Scripts\/Lamp\.cs/s)
  assert.doesNotMatch(ready,/确认写入|确认并继续|确认修复/)
  assert.match(ui('ready','failed'),/环境不可用.*确认修复/s)
  assert.match(ui('ready','failed'),/代码与编译诊断/)
  assert.doesNotMatch(ui('ready','failed',1),/确认修复/)
  assert.doesNotMatch(ui('ready','failed',0,false),/确认修复/)
  assert.match(ui('ready','failed',0,false),/合并审阅/)
})

test('重新打开只恢复原任务，读取时不允许创建第二个计划', () => {
  const ctx = { desktopAI:true, state:{root:'A',project:{modId:'Demo'}}, Modal:({children})=>children }
  const identity = JSON.stringify(['A','Demo'])
  const html = render(h(BatchDialog,{ ctx, identity, jobs:new Map([[identity,'job']]), groups, currentId:'m', chosenIds:[] }))
  assert.match(html,/读取.*进度/)
  assert.doesNotMatch(html,/核对发送范围|确认发送|确认并继续|确认修复/)
})

test('确认阶段、重试和读取必须绑定原计划及正确的任务编号', () => {
  const job = {jobId:'job1',plan,status:'review',stageIndex:0,attempt:0,repairUsed:0,proposal,expires:Date.now()+60000}
  assert.doesNotThrow(()=>checkBatchJob({...job,status:'running',proposal:undefined},'start',{plan:{ok:true,...plan}}))
  assert.doesNotThrow(() => checkBatchJob(job,'read',{jobId:'job1'}))
  assert.throws(() => checkBatchJob(job,'read',{jobId:'job0'}))
  const next = {...job,jobId:'job2',stageIndex:1,status:'running',proposal:undefined}
  assert.doesNotThrow(() => checkBatchJob(next,'resume',job))
  assert.throws(() => checkBatchJob({...next,plan:{...plan,planId:'bad'}},'resume',job))
  assert.throws(() => checkBatchJob({...next,jobId:'job1'},'resume',job))
  assert.throws(() => checkBatchJob({...next,stageIndex:0},'resume',job))
  assert.throws(() => checkBatchJob({...next,attempt:1},'resume',job))
  assert.throws(() => checkBatchJob({...next,jobId:'job1'},'read',job))
  assert.throws(() => checkBatchJob({...job,proposal:{...proposal,digest:''}},'read',job))
  assert.throws(() => checkBatchJob(next,'repair',job))
  assert.doesNotThrow(() => checkBatchJob({...next,stageIndex:0,attempt:1,repairUsed:1},'repair',job))
  assert.throws(() => checkBatchJob({...job,expires:Date.now()-10},'read',job))
  const error = {...job,status:'error',proposal:undefined,retryable:true,retryDigest:'retry'}
  const retry = {...next,stageIndex:0}
  assert.doesNotThrow(() => checkBatchJob(retry,'retry',error))
  assert.throws(() => checkBatchJob(next,'retry',error))
  assert.throws(() => checkBatchJob(retry,'retry',{...error,retryable:false}))
  assert.throws(() => checkBatchJob({...retry,attempt:1,repairUsed:1},'retry',{...error,attempt:1,repairUsed:1}))
})

test('累计差异逐文件核对原文、重建前后内容、保留已确认上游', () => {
  const lamp={...change,file:'Scripts/Lamp.cs',creating:false,before:'old',diff:[{kind:'remove',text:'old'},...change.diff]}
  const job={jobId:'j',plan,status:'ready',stageIndex:1,attempt:0,repairUsed:0,expires:Date.now()+60000}
  const previous={...job,status:'running',approved:new Map([[change.file,change.after]])}
  const read=changes=>checkBatchJob({...job,proposal:{...proposal,changes}},'read',previous)
  assert.doesNotThrow(()=>read([change,lamp]))
  for(const changes of [[change],[change,change],[change,lamp,lamp],[change,{...lamp,diff:change.diff}],
    [change,{...lamp,after:'truncated'}],[change,{...lamp,before:'wrong'}],
    [{...change,after:'other',diff:[{kind:'add',text:'other'}]},lamp]])
    assert.throws(()=>read(changes))
})

test('完全受阻时允许核对原因，空阶段不能变成可发送的计划', () => {
  const none = {...plan,groups:[],stages:[],blocked:[{id:'m',reason:'缺类名'},{id:'c',reason:'依赖受阻'}]}
  assert.doesNotThrow(() => checkBatchPlan(none, request))
  assert.throws(() => checkBatchPlan({...none,stages:[stages[0]]}, request))
})

const linkedPlan={...plan,items:plan.items.map(i=>i.id!=='c'?i:{...i,fields:[{label:'费用',value:0},{label:'素材',value:'lamp.png'}]})}
const finalJob={jobId:'j',status:'ready',plan:linkedPlan,stageIndex:1,repairUsed:0,proposal:{...proposal,
  changes:[change,{...change,file:'Scripts/Lamp.cs',creating:false,summary:'灯的效果'}],
  coverage:linkedPlan.items.map(i=>({...i,status:'待实现',body:'stub',reason:'钩子为空',compiled:true,played:false,rules:[i.id+'1']})),
  compileStatus:'passed',canApply:true}}

test('联动按机制和共用文件连通，卡牌显示零值、素材和三视图，空钩子与编译、实测分栏',()=>{
  const p={...linkedPlan,edges:[['m','c'],['c','m'],['m','r']],groups:[['m'],['c'],['r','s'],['x']]}
  assert.deepEqual(linkedItems(p,'c'),new Set(['c','m','r','s']))
  const html=render(h(ProposalFiles,{job:finalJob,initialId:'c'}))
  for(const text of ['查看联动 · 灯','费用','>0<','lamp.png','灯原文','本项行为依据','c1','待实现','钩子为空','通过','未实测',
    'Scripts/Lamp.cs','Scripts/Field.cs','写入前','写入后','完整差异'])assert.ok(html.includes(text),text)
})

test('只有最终允许写入的审阅才可核对，二次确认列全组文件、跳过和风险，发起仅传原任务和摘要',()=>{
  const ui=job=>render(h(BatchReview,{job}))
  assert.match(ui(finalJob),/核对整组写入/)
  assert.match(render(h(BatchReview,{job:finalJob,initialId:'unrelated'})),/未包含在当前提案/)
  assert.doesNotMatch(ui(finalJob),/确认写入整组/)
  assert.doesNotMatch(ui({...finalJob,status:'review'}),/核对整组写入/)
  const blocked={...finalJob,proposal:{...finalJob.proposal,canApply:false,applyReason:'不允许写入'}}
  assert.match(ui(blocked),/不允许写入/)
  assert.doesNotMatch(ui(blocked),/核对整组写入/)
  assert.throws(()=>groupRequest({action:'apply',job:blocked}))
  assert.throws(()=>groupRequest({action:'apply',job:{...finalJob,status:'review'}}))
  const target={action:'apply',job:{...finalJob,plan:{...linkedPlan,blocked:[{id:'x',reason:'缺规则'}]}}}
  assert.deepEqual(groupRequest(target),{jobId:'j',digest:'hash',confirm:true})
  const html=render(h(GroupConfirmation,{target}))
  for(const text of ['新建','Scripts/Field.cs','修改','Scripts/Lamp.cs','缺规则','钩子为空'])assert.ok(html.includes(text),text)
})

test('重开无任务仍有历史，恢复和撤销分别核对，受阻文件及刷新警告清晰列出',()=>{
  const ctx={desktopAI:true,state:{root:'A',project:{modId:'Demo'}},Modal:({children})=>children}
  assert.match(render(h(BatchDialog,{ctx,identity:'a',jobs:new Map(),groups,currentId:'m',chosenIds:[]})),/写入历史/)
  const row={groupId:'g',undoId:'u',files:['A.cs','B.cs']}
  const pending={...row,blocked:['B.cs']}
  const history=pending=>render(h(GroupHistory,{history:{records:[row],pending}}))
  assert.match(history(null),/A.cs.*B.cs.*核对撤销/s)
  assert.match(history(pending),/受阻.*B.cs.*核对恢复/s)
  assert.deepEqual(groupRequest({action:'undo',row}),{undoId:'u',confirm:true})
  assert.deepEqual(groupRequest({action:'recover',row:pending}),{groupId:'g',confirm:true})
  const result={...pending,status:'recovery-required',changed:['A.cs'],refreshWarning:'扫描失败'}
  assert.match(render(h(GroupReceipt,{result})),/需要恢复.*A.cs.*受阻.*B.cs.*扫描失败/s)
})

test('历史和回执绑定原组，拒绝错组、额外文件及不完整的成功回执',()=>{
  const row={groupId:'g',undoId:'u',files:['A.cs','B.cs']}
  const valid={pending:null,records:[row]}
  assert.doesNotThrow(()=>checkGroupHistory(valid))
  assert.throws(()=>checkGroupHistory({...valid,pending:{...row,blocked:['C.cs']}}))
  assert.throws(()=>checkGroupHistory({...valid,records:[{...row,undoId:''}]}))
  const write={action:'apply',job:finalJob}
  const result={status:'applied',groupId:'j',changed:finalJob.proposal.changes.map(c=>c.file),blocked:[]}
  assert.doesNotThrow(()=>checkGroupReceipt(write,result))
  for(const patch of [{groupId:'g'},{status:'undone'},{changed:['C.cs']},{changed:[]},{blocked:result.changed}])
    assert.throws(()=>checkGroupReceipt(write,{...result,...patch}))
  const partial={status:'recovery-required',groupId:'g',changed:['A.cs'],blocked:['B.cs']}
  assert.doesNotThrow(()=>checkGroupReceipt({action:'recover',row},partial))
  assert.doesNotThrow(()=>checkGroupReceipt({action:'undo',row},partial))
  assert.throws(()=>checkGroupReceipt({action:'undo',row},{...partial,blocked:['A.cs']}))
})
