import test from 'node:test'
import assert from 'node:assert/strict'
import {createElement as h} from 'react'
import {renderToStaticMarkup as render} from 'react-dom/server'
import {Editor} from '../src/shell/design.mjs'
import {parseDesignText} from '../../../design.js'
import {normalizeAiItems} from '../src/ai-document.mjs'
import {workspace,fromRules} from '../src/shell/design-model.mjs'
import {ExtractionReview,reviewSession,acceptInspection,reviewSummary,chooseReview,clearReview,reviewDestination} from '../src/shell/extraction-review.mjs'
import {reviewRows} from '../src/shell/review-model.mjs'

const content='## 卡牌\n### 星火\n类名：Spark\n类型：攻击\n费用：\n效果：造成 5 点伤害。\n### 晨光一击\n类名：Dawn\n类型：攻击\n费用：2\n效果：造成 10 点伤害。\n## 遗物\n### 流光指环\n类名：Jade\n稀有度：普通\n效果：每回合开始抽 1 张牌'
const w=workspace(null,[{uid:'d',title:'初稿',content}])
const ctx={state:{root:'fixture'},drafts:{},tab:'design'}
function fixture(id='a',damage=8,codeByUid){
  const items=fromRules(w.docs[0],parseDesignText(content).candidates).map((item,i)=>({...item,id:String(i)}))
  const batch={id,seq:1,docIds:['d'],items,designDigest:'digest'}
  const drafts={cards:[{className:'Dawn',uid:'u',title:'晨光一击',type:'Attack',cost:1,damage,hasAttack:true,upgradeDamage:4}]}
  const ledger={version:1,bindings:[{designId:'dawn',kind:'cards',uid:'u',name:'晨光一击',className:'Dawn',docId:'d',base:{cost:1,damage:6},seq:0,choices:{}}],pending:[],processed:[],history:[],links:[]}
  const rows=reviewRows({workspace:w,batch,drafts,project:{},ledger,buffers:[],scan:{items:[]},codeByUid})
  return {batch,rows,token:'token-'+id}
}
function start(){
  const session=reviewSession({},'fixture')
  session.w=w
  const slot=acceptInspection(session,fixture())
  return {session,slot}
}
const panel=(session,options={})=>render(h(ExtractionReview,{session,ctx,...options}))
test('重识别单列磁盘值，按字段确认且代码变化清除旧选择',()=>{
  const session=reviewSession({},'fixture')
  session.w=w
  const view=cost=>fixture('a',6,new Map([['u',{file:'Scripts/Dawn.cs',values:{damage:6,cost}}]]))
  const slot=acceptInspection(session,view(0))
  const before=panel(session)
  assert.match(before,/Scripts\/Dawn.cs/)
  assert.match(before,/费用，采用磁盘代码 0/)
  assert.match(before,/费用，保留当前 1/)
  assert.match(before,/费用，采用新版 2/)
  chooseReview(slot,'1',{field:'cost',choice:'code'})
  const row=reviewSummary(slot).rows[1]
  assert.equal(row.result.action,'update')
  assert.deepEqual(row.decision.choices,{cost:'code'})
  assert.equal(row.result.preset.cost,0)
  acceptInspection(session,view(3))
  assert.equal(slot.choices.has('1'),false)
  assert.equal(reviewSummary(slot).rows[1].selected,false)
})
for(const [source,label] of [['model','AI 识别'],['local','本地识别']])test(source+' preview publishes its batch selector with the rows, even without a history refresh',()=>{
  const {session}=start()
  session.batches=[{id:'a',seq:1,source:'ai',count:1,remaining:1}]
  const next=fixture('b')
  Object.assign(next.batch,{seq:2,source,createdAt:'2026-12-12T08:00:00Z'})
  acceptInspection(session,next)
  assert.deepEqual(session.batches.map(b=>b.id),['b','a'])
  assert.ok(panel(session).includes('value="b" selected="">第 2 批 · '+label+' · 《初稿》 · 3 项'))
  acceptInspection(session,next)
  assert.equal(session.batches.length,2)
})
test('design: three stable tabs and empty review actions; no saving on first read',()=>{
  const session=reviewSession({},'fixture')
  assert.match(render(h(Editor,{ctx,w,session})),/文档.*提取复核.*概念参考/s)
  assert.match(panel(session),/去写文档.*刷新批次/s)
})
test('design: review tab separates total and remaining for the selected page and active batch',()=>{
  const session=reviewSession({},'fixture')
  session.batches=[{id:'all',source:'model',docIds:['d','other'],count:9,remaining:2}]
  session.active='all'
  session.outlines=[{id:'all',reviewId:'page',source:'model',scope:'selected',docIds:['d']}]
  session.pageBatches=[{id:'page',source:'model',docIds:['d'],count:6,remaining:0}]
  const tabs=()=>render(h(Editor,{ctx,w,session})).match(/提取复核[^<]*/)?.[0]
  assert.equal(tabs(),'提取复核 · 6 项 · 待处理 0')
  session.pageBatches[0].remaining=3
  assert.equal(tabs(),'提取复核 · 6 项 · 待处理 3')
  session.tab='review'
  assert.equal(tabs(),'提取复核 · 9 项 · 待处理 2')
})
test('review: filter keeps hidden decisions, unresolved conflicts cannot be checked, keep-only confirmation and clear',()=>{
  const {session,slot}=start()
  assert.equal(reviewSummary(slot).rows.find(x=>x.id==='1').status,'conflict')
  assert.ok(!reviewSummary(slot).decisions.some(x=>x.id==='1'))
  slot.query='晨光'
  assert.match(panel(session),/筛选外 [1-9]/)
  clearReview(slot)
  assert.match(panel(session),/物品预览.*已选 0 项.*disabled="">确认写入内容页/s)
  chooseReview(slot,'1',{mode:'old'})
  assert.match(panel(session),/待确认保留.*确认保留 1 项/s)
  assert.deepEqual(reviewSummary(slot).decisions.map(x=>x.id),['1'])
  assert.equal(reviewSummary(slot).rows.find(x=>x.id==='1').status,'keep')
  chooseReview(slot,'0',{checked:true})
  slot.query='不存在'
  assert.match(panel(session),/同时记录保留 1 项/)
  assert.match(panel(session),/筛选外 2 项/)
  clearReview(slot)
  assert.deepEqual(reviewSummary(slot).decisions,[])
})
test('review: same batch remembers Chinese query, focus, both scroll offsets and choices, never across changed rows, projects or new batches',()=>{
  const {session,slot}=start()
  Object.assign(slot,{query:'晨光',focus:'1',leftTop:173})
  slot.rightTops.set('1',91)
  chooseReview(slot,'1',{mode:'new'})
  const incoming={...fixture(),token:'replacement'}
  const same=acceptInspection(session,incoming)
  assert.equal(same.query,'晨光')
  assert.equal(same.focus,'1')
  assert.equal(same.leftTop,173)
  assert.equal(same.rightTops.get('1'),91)
  assert.equal(reviewSummary(same).decisions.find(x=>x.id==='1').mode,'new')
  assert.equal(acceptInspection(session,fixture('b')).query,'')
  assert.equal(reviewSummary(session.slots.get('b')).decisions.find(x=>x.id==='1'),undefined)
  assert.equal(reviewSummary(acceptInspection(session,fixture('a',9))).decisions.find(x=>x.id==='1'),undefined)
  const view={}
  assert.notEqual(reviewSession(view,'project-a'),reviewSession(view,'project-b'))
})
test('review: history has per-item results, return and specific content targets',()=>{
  const {session}=start()
  const result={id:'0',kind:'cards',name:'星火',action:'pending',pendingId:'uid',reason:'缺少费用'}
  session.report={batchId:'a',results:[result,{id:'1',kind:'cards',name:'晨光一击',action:'failed',reason:'对象已变更'}]}
  assert.match(panel(session),/继续复核/)
  assert.match(panel(session),/星火.*缺少费用.*打开.*晨光一击.*对象已变更/s)
  assert.deepEqual(reviewDestination(result),['cards',{pendingId:'uid',section:'pending'}])
  assert.deepEqual(reviewDestination({...result,pendingId:null,uid:'abc',action:'create'}),['cards',{id:'abc'}])
})
for(const desktopAI of [false,true])test(`${desktopAI?'Codex':'DSH'} import history exposes item, batch and whole-batch withdrawal, keeping a separate confirmation`,()=>{
  const {session,slot}=start()
  session.report={batchId:'a',results:[{id:'0',kind:'cards',name:'星火',action:'pending',pendingId:'uid',undoId:'op'}]}
  session.history=[session.report]
  const html=panel(session,{ctx:{...ctx,desktopAI}})
  assert.match(html,/批量撤回/)
  assert.match(html,/全部撤回/)
  assert.match(html,/撤回此项/)
  assert.doesNotMatch(html,/确认撤回/)
  session.report=null
  slot.rows[0].status='finished'
  slot.focus='0'
  slot.destinations.set('0',{importBatch:'a'})
  const detail=panel(session,{ctx:{...ctx,desktopAI}})
  for(const label of ['撤回此项','批量撤回','全部撤回'])assert.ok(detail.includes(label),label)
  assert.doesNotMatch(detail,/确认撤回/)
})
test('model event review shows verified stages and option text before import',()=>{
  const session=reviewSession({},'fixture')
  session.w=workspace(null,[{uid:'d',title:'旅途',content:'山谷\n第一阶段\n走出山谷'}])
  const {items}=normalizeAiItems(session.w.docs[0],{items:[{kind:'events',name:'山谷',line:1,end:3,
    parts:[{name:'第一阶段',line:2}],fields:[{key:'option',value:'走出山谷',line:3}]}]})
  const batch={id:'model',source:'model',seq:2,docIds:['d'],items}
  acceptInspection(session,{batch,rows:reviewRows({workspace:session.w,batch}),token:'example'})
  assert.match(panel(session),/事件阶段.*第一阶段.*走出山谷/s)
})

test('review: field choices override whole-item choices without posting new values',()=>{
  const {slot}=start()
  clearReview(slot)
  chooseReview(slot,'1',{mode:'new'})
  chooseReview(slot,'1',{field:'damage',choice:'old'})
  const {rows,decisions}=reviewSummary(slot)
  const {cost,damage,upgradeDamage}=rows.find(x=>x.id==='1').result.values
  assert.deepEqual([cost,damage,upgradeDamage],[2,8,12])
  assert.equal(decisions.length,1)
  assert.equal(decisions[0].choices.damage,'old')
  assert.ok(!('preset' in decisions[0])&&!('values' in decisions[0]))
})

test('review: finished pending item is still filterable, recovery disables confirmation',()=>{
  const {session}=start()
  const next=fixture()
  const row=next.rows[0]
  row.status='finished'
  session.pending=[{id:'uid',designId:row.designId}]
  next.history=[{batchId:'a',results:[{id:row.id,uid:'uid',pendingId:'uid'}]}]
  const slot=acceptInspection(session,next)
  slot.filter='pending'
  assert.ok(reviewSummary(slot).visible.some(x=>x.id===row.id&&x.destinationUid==='uid'&&!x.selected))
  session.recovery=true
  assert.match(panel(session),/恢复上次导入.*去补全.*disabled="">确认写入内容页/s)
})

test('review: source selection replaces only its own group; reinspect, focus and require a fresh check',async()=>{
  const {sourceSelection}=await import('../src/shell/extraction-review.mjs')
  const {session}=start()
  const data=fixture()
  const sources=[{id:'0',label:'序章 · 星火'},{id:'1',label:'第 2 章 · 晨光一击'}]
  const before=data.rows.map((row,n)=>n===2?{...row,sourceId:'2',sources:[{id:'2',label:'其他组'}]}:
    {...row,status:'blocked',sourceId:null,sources})
  const slot=acceptInspection(session,{...data,rows:before})
  slot.focus='1'
  slot.filter='blocked'
  assert.match(panel(session),/aria-label="选择来源".*序章 · 星火.*第 2 章 · 晨光一击/s)
  const request=sourceSelection(slot,before[1],'0')
  assert.deepEqual(request.sources,['2','0'])
  const after=before.map((r,i)=>i===2?r:{...(i===0?data.rows[0]:r),sources,sourceId:'0'})
  acceptInspection(session,{...data,rows:after},{},request.sourceFocus)
  assert.equal(slot.focus,'0')
  assert.ok(reviewSummary(slot).visible.some(r=>r.id==='0'&&r.enabled&&!r.selected))
  chooseReview(slot,'0',{checked:true})
  assert.ok(reviewSummary(slot).decisions.some(r=>r.id==='0'))
  assert.deepEqual(sourceSelection(slot,after[0],'1').sources,['2','1'])
  assert.deepEqual(sourceSelection(slot,after[0],'').sources,['2'])
})

test('review: UI locked while commit is delayed, returned pending destination correct before the next state read',async()=>{
  const {acceptReport}=await import('../src/shell/extraction-review.mjs')
  const {session}=start()
  const item={id:'0',name:'星火',kind:'cards',action:'pending',uid:'u1',pendingId:'u1'}
  const report={batchId:'a',results:[item]}
  const commit=Promise.withResolvers()
  const refresh=Promise.withResolvers()
  session.saving=true
  const applied=commit.promise.then(result=>{
    acceptReport(session,result)
    session.saving=false
    return refresh.promise
  })
  assert.match(panel(session),/<fieldset[^>]*disabled.*清空.*查看原文.*确认写入内容页/s)
  commit.resolve({pending:[{id:'u1'}],history:[report],report})
  await commit.promise
  assert.match(panel(session),/导入结果.*打开条目/s)
  assert.deepEqual(session.history,[report])
  assert.deepEqual(reviewDestination(item,session.pending),['cards',{pendingId:'u1',section:'pending'}])
  assert.deepEqual(reviewDestination(item,[]),['cards',{id:'u1'}])
  refresh.resolve()
  await applied
})
