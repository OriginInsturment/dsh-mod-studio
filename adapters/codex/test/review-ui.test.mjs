import test from 'node:test'
import assert from 'node:assert/strict'
import {createElement as h} from 'react'
import {renderToStaticMarkup as render} from 'react-dom/server'
import {Editor} from '../src/shell/design.mjs'
import {parseDesignText} from '../../../design.js'
import {workspace,fromRules} from '../src/shell/design-model.mjs'
import {ExtractionReview,reviewSession,acceptInspection,reviewSummary,chooseReview,clearReview,reviewDestination} from '../src/shell/extraction-review.mjs'
import {reviewRows} from '../src/shell/review-model.mjs'

const content='## 卡牌\n### 星火\n类名：Spark\n类型：攻击\n费用：\n效果：造成 5 点伤害。\n### 晨光一击\n类名：Dawn\n类型：攻击\n费用：2\n效果：造成 10 点伤害。\n## 遗物\n### 流光指环\n类名：Jade\n稀有度：普通\n效果：每回合开始抽 1 张牌'
const w=workspace(null,[{uid:'d',title:'初稿',content}])
const ctx={state:{root:'fixture'},drafts:{},tab:'design'}
function fixture(id='a',damage=8){
  const items=fromRules(w.docs[0],parseDesignText(content).candidates).map((item,i)=>({...item,id:String(i)}))
  const batch={id,seq:1,docIds:['d'],items,designDigest:'digest'}
  const drafts={cards:[{className:'Dawn',uid:'u',title:'晨光一击',type:'Attack',cost:1,damage,hasAttack:true,upgradeDamage:4}]}
  const ledger={version:1,bindings:[{designId:'dawn',kind:'cards',uid:'u',name:'晨光一击',className:'Dawn',docId:'d',base:{cost:1,damage:6},seq:0,choices:{}}],pending:[],processed:[],history:[],links:[]}
  const rows=reviewRows({workspace:w,batch,drafts,project:{},ledger,buffers:[],scan:{items:[]}})
  return {batch,rows,token:'token-'+id}
}
function start(){
  const session=reviewSession({},'fixture')
  session.w=w
  const slot=acceptInspection(session,fixture())
  return {session,slot}
}
const panel=(session,options={})=>render(h(ExtractionReview,{session,ctx,...options}))
test('design: three stable tabs and empty review actions; no saving on first read',()=>{
  const session=reviewSession({},'fixture')
  assert.match(render(h(Editor,{ctx,w,session})),/文档.*提取复核.*概念参考/s)
  assert.match(panel(session),/去写文档.*刷新 AI 结果/s)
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
