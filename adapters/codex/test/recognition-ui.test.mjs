import test from 'node:test'
import assert from 'node:assert/strict'
import {createElement as h} from 'react'
import {renderToStaticMarkup as render} from 'react-dom/server'
import {assertCurrent,designDigest} from '../src/shell/design-model.mjs'
import {Recognition,outlineRows,TaskPanel,readRecognition,currentReady,selectionRows,selectDocs,selectionKey,confirmedPlan} from '../src/shell/recognition.mjs'

const doc={category:'设计',id:'a',title:'火焰',content:'## 卡牌\n### 星火\n造成 3 点伤害\n### 玉环\n第一阶段\n第二阶段'}
const w={docs:[doc,{category:'设计',id:'b',title:'不发送的标题',content:'未勾选的文字'},{category:'参考',id:'c',content:'参考底稿'}]}
const parts=[
  {id:'start',docId:'a',name:'第一阶段',excerpt:'第一阶段',line:5},
  {id:'end',docId:'a',name:'第二阶段',excerpt:'第二阶段',line:6},
  {id:'invalid',docId:'a',name:'第三阶段',excerpt:'第三阶段',line:7},
  {id:'wrong',docId:'b',name:'第一阶段',excerpt:'第一阶段',line:5}
]
const items=[
  {kind:'cards',id:'spark',name:'星火',excerpt:'### 星火\n造成 3 点伤害',line:2,docId:'a'},
  {kind:'events',id:'jade',name:'玉环',excerpt:'### 玉环',line:4,docId:'a',parts},
  {kind:'cards',id:'other',name:'其他文档卡牌',excerpt:'其他文档卡牌',line:1,docId:'b'},
  {kind:'cards',id:'fake',name:'臆造内容',excerpt:'### 星火',line:2,docId:'a'}
]
const batch={id:'b1',source:'model',scope:'selected',requestId:'bound',designDigest:await designDigest(w,['a']),docIds:['a'],items}
const task=spec=>render(h(TaskPanel,{ai:{task:spec}}))

test('lost start acknowledgement uses only reads, rejects old and unrelated jobs, and preserves scope offline',async()=>{
  const attempt={planId:'A',previousId:'old',docIds:batch.docIds,designDigest:batch.designDigest,message:'未收到回执'}
  const job={status:'running',jobId:'new',planId:'A',docIds:batch.docIds,designDigest:batch.designDigest}
  const calls=[]
  let result
  const api=async(action,args)=>{
    calls.push([action,args])
    if(!result)throw Error('无法读取进度')
    return result
  }
  const offline=await readRecognition(api,undefined,attempt)
  assert.equal(offline.status,'offline')
  assert.equal(offline.attempt,attempt)
  assert.match(task(offline),/核对进度/)
  assert.doesNotMatch(task(offline),/重试|确认发送/)
  for(result of [{status:'idle'},{...job,docIds:['b']},{...job,designDigest:'wrong'},{...job,status:'ready',jobId:'old'}]){
    const response=await readRecognition(api,undefined,offline.attempt)
    assert.equal(response.status,'unconfirmed')
    assert.match(task(response),/核对进度/)
    assert.doesNotMatch(task(response),/重试|确认发送|查看复核/)
  }
  result=job
  assert.deepEqual(await readRecognition(api,undefined,offline.attempt),job)
  assert.deepEqual(calls,Array(6).fill(['review-ai-read',{planId:'A'}]))
})

test('lost A receipt cannot adopt, cancel or auto-review B even with identical input and a newer job ID',async()=>{
  const scope={docIds:batch.docIds,designDigest:batch.designDigest}
  const attempt={...scope,planId:'A',previousId:'old',message:'未收到回执'}
  for(const planId of ['B',undefined])for(const status of ['running','ready']){
    const job={...scope,status,jobId:'new',planId,batchId:batch.id}
    const result=await readRecognition(async()=>job,undefined,attempt)
    assert.equal(result.status,'unconfirmed')
    assert.equal(result.jobId,undefined)
    assert.equal(result.batchId,undefined)
    assert.equal(await currentReady(w,result),false)
    assert.doesNotMatch(task(result),/取消识别|查看复核/)
  }
  const restored=await readRecognition(async()=>({...scope,status:'ready',jobId:'new',planId:'A',batchId:batch.id}),undefined,attempt)
  assert.equal(await currentReady(w,restored),true)
})

test('recovered ready task requires an extant, matching selection before offering review',async()=>{
  const job={status:'ready',jobId:'new',batchId:'b1',docIds:['a'],designDigest:batch.designDigest}
  assert.equal(await currentReady(w,job),true)
  assert.equal(await currentReady({docs:[doc]},job),true)
  for(const changed of [{content:doc.content+' '},{title:'改名'},{category:'参考'},{referenceOnly:true}]){
    assert.equal(await currentReady({docs:[{...doc,...changed}]},job),false)
  }
  assert.equal(await currentReady({docs:[]},job),false)
  assert.equal(await currentReady(w,{...job,docIds:['b']}),false)
  assert.equal(await currentReady(w,{...job,batchId:''}),false)
})

test('idle outline ignores typed headings and unverified workspace items',()=>{
  const html=render(h(Recognition,{doc,w:{...w,items}}))
  assert.match(html,/AI 识别/)
  assert.doesNotMatch(html,/确认发送|星火|玉环|费用|dd-ai-group|其他文档卡牌/)
})
test('manual selection follows project, valid IDs and visible order, never appends new documents',()=>{
  const extra={...doc,id:'d'}
  const docs=[doc,{...doc,id:'empty',content:' '},w.docs[2],{...doc,id:'ref',referenceOnly:true},w.docs[1],extra]
  const rows=selectionRows({docs},new Map([['a','ready'],['b','failed'],['d','running']]))
  assert.deepEqual(rows.map(r=>r.id),['a','b','d'])
  assert.deepEqual(selectDocs(rows,[],{action:'all'}),['a','b','d'])
  assert.deepEqual(selectDocs(rows,['a'],{action:'invert'}),['b','d'])
  assert.deepEqual(selectDocs(rows,['a'],{action:'clear'}),[])
  assert.deepEqual(selectDocs(rows,['a'],{action:'pending'}),['b'])
  assert.deepEqual(selectDocs(rows,['a'],{action:'pending',task:{status:'running',sendIds:['a','b'],failedIds:['a']}}),['a'])
  assert.deepEqual(selectDocs(rows,['a'],{action:'current',id:'ref'}),['a'])
  assert.deepEqual(selectDocs(rows,[],{action:'current',id:'b'}),['b'])
  assert.deepEqual(selectDocs(rows,[],{id:'b',anchor:'a',checked:true}),['a','b'])
  assert.deepEqual(selectDocs(rows,['a','b','d'],{id:'a',anchor:'b',checked:false}),['d'])
  assert.deepEqual(selectDocs(rows.toReversed(),['a','ref','b']),['b','a'])
  assert.notEqual(selectionKey('first','Mod'),selectionKey('second','Mod'))
  assert.notEqual(selectionKey('first','Mod'),selectionKey('first','Other'))
})
test('pending follows the confirmed snapshot during processing, not pre-start cache labels',()=>{
  const rows=selectionRows(w,new Map([['a','changed'],['b','changed']]))
  const task={status:'running',sendIds:['a','b'],completedIds:['a'],confirmedInputs:new Map(w.docs.map(d=>[d.id,d]))}
  const choose=(items,job=task)=>selectDocs(items,[],{action:'pending',task:job})
  assert.deepEqual(choose(rows),[])
  for(const edit of [{title:'改名'},{content:'改写'},{status:'定稿'}]){
    const updated=selectionRows({docs:[{...doc,...edit},w.docs[1]]})
    assert.deepEqual(choose(updated),['a'])
    assert.deepEqual(choose(updated,{...task,sendIds:['b'],reuseIds:['a'],completedIds:[]}),['a'])
  }
  assert.deepEqual(choose(rows,{...task,confirmedInputs:new Map([['b',w.docs[1]]])}),['a'])
})
test('zero sends open existing results, invalid plan scope is rejected, partial failure retries by document',()=>{
  const docs=w.docs.slice(0,2),options={docIds:['a','b'],force:false,combine:false}
  const plan={planId:'p',sendIds:[],reuseIds:['a','b'],sendChars:0,force:false,combine:false,groupCount:0}
  const html=task(confirmedPlan(docs,options,plan))
  assert.match(html,/本次发送 0 份.*查看已有结果/s)
  assert.doesNotMatch(html,/确认发送/)
  for(const sendIds of [['a'],['c'],['a','a']])assert.throws(()=>confirmedPlan(docs,options,{...plan,sendIds}))
  assert.throws(()=>confirmedPlan(docs,{...options,docIds:['a','c']},plan))
  const failure=task({status:'error',failedIds:['b'],batchId:'partial',failures:[{docId:'b',message:'验证失败'}]})
  assert.match(failure,/验证失败.*重试此篇/s)
  assert.match(failure,/查看成功结果/)
})
test('confirmation lists only selected titles and host Unicode length, without the body',()=>{
  const docs=[doc,{title:'光芒',id:'d',content:'月🌙'}]
  const options={docIds:['a','d'],force:false,combine:false}
  const html=task(confirmedPlan(docs,options,{planId:'x',sendIds:['a','d'],reuseIds:[],sendChars:doc.content.length+6,groupCount:2,force:false,combine:false}))
  assert.match(html,/已选 2 份.*火焰.*光芒/s)
  assert.ok(html.includes((doc.content.length+6)+' 字'))
  assert.match(html,/逐篇发送.*消耗账户额度.*一次简短回合.*工程专用 Codex 聊天.*被占用时新建并复用替代聊天.*确认发送.*取消/s)
  assert.doesNotMatch(html,/不发送的标题|未勾选的文字|星火|参考底稿|requestId|docId/)
})
test('empty and partial rows stay pending and require manual retry; a valid completion opens review',()=>{
  const rows=selectionRows(w,new Map([['a','empty'],['b','partial']]))
  assert.deepEqual(selectDocs(rows,[],{action:'pending'}),['a','b'])
  const html=task({status:'error',failedIds:['a'],failures:[{docId:'a',empty:true}]})
  assert.match(html,/未识别到条目 · 0 项.*重试此篇/s)
  assert.doesNotMatch(html,/查看复核结果|确认发送|已识别/)
  const ready=task({status:'ready',batchId:'result',count:2})
  assert.match(ready,/识别完成 · 2 项.*查看复核结果/s)
  assert.doesNotMatch(ready,/确认发送|确认写入/)
})
test('only selected AI results with matching sources and validated phases make the outline',async()=>{
  await assertCurrent(w,batch)
  const rows=outlineRows(doc,batch)
  assert.deepEqual(rows.map(r=>r.name),['星火','玉环'])
  assert.deepEqual(rows[1].parts.map(p=>p.id),['start','end'])
  for(const source of ['local','ai','rules',undefined])assert.deepEqual(outlineRows(doc,{...batch,source}),[])
  for(const modified of [{scope:'all'},{docIds:['b']}])assert.deepEqual(outlineRows(doc,{...batch,...modified}),[])
  for(const modified of [{category:'参考'},{referenceOnly:true}])assert.deepEqual(outlineRows({...doc,...modified},batch),[])
  await assert.rejects(assertCurrent({...w,docs:[{...doc,title:'更名'}]},batch))
})
test('job progress, retry and ready actions stay separate from confirmation and import',()=>{
  const running=render(h(Recognition,{doc,w,ai:{settings:{model:'gpt-6.2-sol',effort:'low',instruction:'只识别卡牌'},task:{status:'running',done:1,total:3}}}))
  assert.match(running,/识别中….*取消/s)
  assert.doesNotMatch(running,/后台识别中|已完成 1|开始识别/)
  assert.equal(running.match(/<select [^>]*disabled=/g)?.length,2)
  for(const status of ['offline','error'])assert.match(task({status,message:'连接超时'}),/连接超时.*重试/s)
  assert.doesNotMatch(task({status:'ready'}),/查看复核/)
  for(const status of ['running','cancelled','ready','error','offline','starting','preparing']){
    assert.doesNotMatch(task({status,done:1,total:2}),/确认发送|确认写入内容页|通过聊天/)
  }
})
test('restoration locks all options; failed and unconfirmed tasks can be left without sending',()=>{
  const renderState=ai=>render(h(Recognition,{doc,w,ai:{hasDocs:true,locked:true,...ai}}))
  const initial=renderState({restoring:true})
  assert.equal(initial.match(/<select [^>]*disabled=/g)?.length,2)
  assert.match(initial,/<textarea [^>]*disabled=/)
  const uncertain=renderState({task:{status:'unconfirmed',attempt:{planId:'expired'}}})
  assert.match(uncertain,/核对进度.*退出核对/s)
  assert.doesNotMatch(uncertain,/确认发送/)
  const partial=renderState({task:{status:'error',failedIds:['b']}})
  assert.match(partial,/重试此篇.*重新选择/s)
})
