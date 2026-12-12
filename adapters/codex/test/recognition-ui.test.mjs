import test from 'node:test'
import assert from 'node:assert/strict'
import {createElement as h} from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
import {designDigest} from '../src/shell/design-model.mjs'
import {Recognition,sendExtraction,recognitionResult,canOpenPreview,outlineRows,invalidateRecognition} from '../src/shell/recognition.mjs'
import {App as NativeBridge} from '../../dsh-native/src/shim.mjs'

const docs=[{category:'设计',id:'a',title:'火焰',content:'### 星火'}]
const w={docs:[...docs,{category:'设计',id:'b',content:'未勾选的文字'},{category:'参考',id:'c',content:'参考底稿'}]}
const request={requestId:'bound',designDigest:await designDigest(w,['a']),docIds:['a']}
const state={root:'demo',project:{modId:'test'}}
const args={state,w,docs,request,current:()=>true}
test('the recognition panel confirms selection, distinguishes drafts, and can review before committing',()=>{
  const render=task=>renderToStaticMarkup(h(Recognition,{w,docs,doc:docs[0],task,onOpen:()=>{}}))
  const approval=render({status:'confirm'})
  assert.match(approval,/火焰.*确认发送/s)
  assert.doesNotMatch(approval,/参考底稿|未勾选的文字|ai-result|requestId/)
  assert.match(render({status:'waiting',draft:true}),/草稿.*发送/)
  assert.match(render({status:'waiting'}),/等待 AI/)
  assert.match(render({status:'ready',batch:{...request,id:'answer',items:[],remaining:0}}),/没有识别到/)
  const row={name:'星火',excerpt:'### 星火',docId:'a',kind:'cards',id:'item',line:1}
  const ready=render({status:'ready',batch:{...request,id:'answer',items:[row],remaining:1}})
  assert.match(ready,/星火/)
  assert.match(ready,/物品预览/)
  assert.doesNotMatch(ready,/确认导入/)
})
test('writing a document creates local groups before any AI response; unselected files never leak in',()=>{
  const doc={...docs[0],content:'## 卡牌\n### 雨燕\n费用：0\n### 惊鸿\n费用：1\n## 遗物\n### 明珠'}
  const html=renderToStaticMarkup(h(Recognition,{doc,w:{docs:[doc]},docs:[doc]}))
  assert.match(html,/aria-expanded="true"[^>]*>.*卡牌.*雨燕.*惊鸿.*遗物.*明珠/s)
  assert.doesNotMatch(html,/费用|第 2 行|确认写入内容页/)
})
test('outline groups names from this document only, without the excerpt or a line number',()=>{
  const doc={...docs[0],content:'### 星火\n造成 3 点伤害\n### 玉环\n### 晨光'}
  const items=[
    {kind:'cards',id:'spark',name:'星火',excerpt:'### 星火\n造成 3 点伤害',line:1,docId:'a'},
    {kind:'relics',id:'jade',name:'玉环',excerpt:'### 玉环',line:3,docId:'a'},
    {kind:'cards',id:'dawn',name:'晨光',excerpt:'### 晨光',line:4,docId:'a'},
    {kind:'cards',id:'other',name:'其他文档卡牌',excerpt:'其他文档卡牌',line:1,docId:'b'}
  ]
  const batch={...request,docIds:['a','b'],items,remaining:4}
  const html=renderToStaticMarkup(h(Recognition,{w:{docs:[doc,w.docs[1]]},doc,task:{status:'ready',batch}}))
  assert.match(html,/卡牌.*星火.*晨光.*遗物.*玉环/s)
  assert.doesNotMatch(html,/其他文档卡牌|造成 3|第\s*\d+\s*行|###|docId|line:/)
})

test('a shortened old title never creates another outline link after a rename',()=>{
  const old={id:'old',docId:'a',line:2,kind:'cards',name:'星火',excerpt:'### 星火'}
  for(const name of ['星火球','火焰']){
    const doc={...docs[0],content:'## 卡牌\n### '+name+'\n费用：2'}
    const {rows,warnings}=outlineRows(doc,[old])
    assert.deepEqual(rows.map(row=>row.name),[name])
    assert.deepEqual(warnings,[])
  }
})
test('only explicitly checked text and binding go to the AI; abort after context if the project changed',async()=>{
  const sent=[]
  const channel={updateModelContext:async p=>{sent.push(p)},sendMessage:async p=>{sent.push(p);return {}}}
  await sendExtraction({...args,channel})
  assert.equal(sent.length,2)
  const context=sent[0].content[0].text
  for(const token of ['requestId=bound','designDigest='+request.designDigest,'星火','demo','ai-result'])assert.ok(context.includes(token),token)
  assert.doesNotMatch(context,/参考底稿|未勾选的文字/)
  assert.match(sent[1].content[0].text,/提取/)
  let current=true
  const cancel={...channel,updateModelContext:async()=>{current=false}}
  await assert.rejects(sendExtraction({...args,channel:cancel,current:()=>current}),/切换|改变|变更/)
  await assert.rejects(sendExtraction({...args,channel,docs:[w.docs[1]]}),/勾选|范围/)
  await assert.rejects(sendExtraction({...args,channel,request:{...request,designDigest:'wrong'}}),/文档|过期/)
  assert.equal(sent.length,2)
})
test('editing the source while a second confirmation is open cannot resurrect the old notice on cancel',()=>{
  const active={status:'ready',batch:{id:'A',requestId:'job',docIds:['a']}}
  const session={w,ai:{status:'confirm',previous:active},nextReview:active.batch}
  invalidateRecognition(session,{docs:[{...docs[0],updatedAt:'new scan'},w.docs[1]]})
  assert.equal(session.nextReview?.id,'A','不把未改变正文的刷新判成过期')
  invalidateRecognition(session,{docs:[docs[0],{...w.docs[1],content:'other draft'}]})
  assert.equal(session.nextReview.id,'A')
  invalidateRecognition(session,{docs:[{...docs[0],content:'updated'}]})
  assert.equal(session.nextReview,null)
  assert.equal(session.ai.status,'confirm')
  assert.equal(session.ai.previous.status,'stale')
})
test('explicit request matching ignores stale replies and unrelated AI batches',()=>{
  const active={status:'waiting',requestId:'bound',draft:true}
  const answer={status:'ready',requestId:'bound',batch:{id:'current',...request,items:[],remaining:0}}
  assert.equal(recognitionResult(active,{...answer,requestId:'other'}),active)
  assert.equal(recognitionResult(active,{status:'waiting',requestId:'bound'}),active)
  assert.equal(recognitionResult(active,answer).batch.id,'current')
  assert.equal(recognitionResult(active,{status:'stale',requestId:'bound'}).status,'stale')
  assert.equal(recognitionResult(null,{status:'stale',requestId:'other'}).requestId,'other')
})
test('auto-preview is only for this untouched editor session and a current, nonempty request',()=>{
  const job={status:'waiting',requestId:'r',docId:'a',digest:'sha',owner:{},docIds:['a']}
  const state={tab:'docs',ai:job,outlineDoc:'a'}
  const reply={status:'ready',requestId:'r',batch:{id:'b',requestId:'r',designDigest:'sha',docIds:['a'],items:[{}],remaining:1}}
  const allowed=(change={},result=reply,owner=job.owner)=>canOpenPreview({...state,...change},job,result,owner)
  assert.equal(allowed(),true)
  for(const change of [{tab:'review'},{tab:'concept'},{outlineDoc:'b'},{composing:true},{recovery:true},{saving:true},{ai:{...job}}])
    assert.equal(allowed(change),false)
  for(const bad of [{superseded:true},{status:'stale'},{requestId:'old'},...[
    {items:[]},{remaining:0},{requestId:'earlier'},{designDigest:'changed'},{docIds:['b']}
  ].map(b=>({batch:{...reply.batch,...b}}))])assert.equal(allowed({},{...reply,...bad}),false)
  assert.equal(allowed({},reply,{}),false)
  job.interrupted=true
  assert.equal(allowed(),false)
})
test('native extraction creates exactly the selected draft without prior context or truncation',async t=>{
  const drafts=[]
  const previous=globalThis.window
  globalThis.window={__studioContext:'other project',__studioAI:{sendExtraction:async text=>{drafts.push(text);return {accepted:true,draft:true}}}}
  t.after(()=>{if(previous===undefined)delete globalThis.window;else globalThis.window=previous})
  const selected=[{...docs[0],content:'星火'+'正文'.repeat(22000)}]
  const snapshot={docs:selected}
  const response=await sendExtraction({...args,channel:new NativeBridge(),docs:selected,w:snapshot,
    request:{...request,designDigest:await designDigest(snapshot)}})
  assert.equal(response.draft,true)
  assert.equal(drafts.length,1)
  assert.ok(drafts[0].includes('requestId=bound')&&drafts[0].includes(selected[0].content))
  assert.ok(!drafts[0].includes('other project'))
})
