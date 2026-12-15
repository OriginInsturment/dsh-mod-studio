import test from 'node:test'
import assert from 'node:assert/strict'
import {make} from './recognition-fixture.mjs'
import {checkAnswers} from '../src/ai-document.mjs'
import {pageKey,savePage} from '../src/recognition-cache.mjs'
import {hash,ledgerFor} from '../src/review-store.mjs'
import {resolveRow} from '../src/shell/review-model.mjs'
import {rulesForItem} from '../src/rule-evidence.mjs'

const quote='战斗开始时，获得【星火】。'
const behavior={line:2,quote,origin:'explicit',trigger:'战斗开始时',condition:{op:'always',keys:[],text:''},
  actions:['获得【星火】'],cleanup:'',dependencies:['星火'],assets:[]}
const lamp={kind:'relics',name:'星灯',line:1,end:2,parts:[],fields:[]}
async function fixture(content='星灯\n'+quote){
  const f=await make(1)
  const {w,root,store,ids}=f,doc=w.docs[0]
  doc.content=content
  await f.save()
  const read=()=>ledgerFor(store,root)
  const inspect=async item=>{
    const ledger=await read(),seq=++ledger.seq,mode=item.behaviors?'deep':'quick'
    const settings={transport:'desktop',model:'gpt-6.3-astra',effort:'high',instructionHash:''}
    const digest=hash([[doc.id,doc.title,doc.content,doc.status]])
    const input={docId:doc.id,key:pageKey(root,'ExampleMod',doc,settings,mode,digest)}
    const requestId='r'+seq,batchId='model-'+requestId
    const req={source:'model',modId:'ExampleMod',batchId,requestId,seq,docIds:ids,sendIds:ids,mode,
      settings,inputs:[input],groups:[{groupId:1,docIds:ids}],pages:[],failures:[]}
    const [reply]=checkAnswers([doc],{items:[item]},mode==='deep')
    assert.ok(reply.parsed,reply.message)
    savePage(req,input,1,reply.parsed)
    req.view={refs:[{docId:doc.id,requestId,signature:req.pages[0].signature}],designDigest:digest}
    req.signature=hash([batchId,req.view.refs,digest])
    ledger.requests.push(req)
    await store.save(root,ledger)
    return f.inspect({batchId})
  }
  const commit=async view=>{
    const next=await f.apply(view,view.rows[0])
    w.items=next.workspace.items
    return next
  }
  return {...f,commit,read,inspect,doc}
}

test('快速导入后可只补行为证据，保留待补全、绑定和关联，独立撤回',async()=>{
  const f=await fixture()
  const first=await f.commit(await f.inspect(lamp))
  assert.equal(first.report.results[0].action,'pending')
  const prior=await f.read()
  const next=await f.inspect({...lamp,behaviors:[behavior]})
  const [row]=next.rows
  assert.equal(row.status,'evidence',row.reason)
  assert.deepEqual(row.behaviorChange,{before:0,after:1})
  assert.equal(resolveRow(row).action,'evidence')
  const updated=await f.commit(next)
  assert.equal(updated.report.results[0].action,'evidence')
  assert.deepEqual(updated.workspace.items,[{...first.workspace.items[0],behaviors:[behavior]}])
  const after=await f.read()
  for(const k of ['pending','bindings','links'])assert.deepEqual(after[k],prior[k])
  assert.deepEqual(updated.drafts,first.drafts)
  assert.equal((await f.inspect({...lamp,behaviors:[behavior]})).rows[0].status,'same')
  const plan=await f.ok('review-undo-plan',{batchId:updated.report.batchId})
  const back=await f.ok('review-undo-apply',{confirm:true,token:plan.token})
  assert.deepEqual(back.workspace,first.workspace)
  assert.deepEqual(back.pending,first.pending)
})

test('同一原文的快速复核不会抹去仅设计条目的深度证据',async()=>{
  const f=await fixture(),entry={...lamp,kind:'mechanism'}
  await f.commit(await f.inspect({...entry,behaviors:[behavior]}))
  const quick=await f.commit(await f.inspect(entry))
  assert.deepEqual(quick.workspace.items[0].behaviors,[behavior])
})

test('补全已有预设仍归属初次导入，撤回行为依据不移除已补全内容',async()=>{
  const f=await fixture()
  const first=await f.commit(await f.inspect(lamp))
  const next=await f.commit(await f.inspect({...lamp,behaviors:[behavior]}))
  const [p]=first.pending
  const done=await f.ok('review-complete',{pendingId:p.id,revision:p.revision,confirm:true,
    patch:{className:'StarLamp',description:quote,rarity:'Common',timing:'turn-start',effect:'none'}})
  assert.equal(done.report.batchId,first.report.batchId)
  const plan=await f.ok('review-undo-plan',{batchId:next.report.batchId})
  const back=await f.ok('review-undo-apply',{confirm:true,token:plan.token})
  assert.deepEqual(back.drafts.relics,done.drafts.relics)
  assert.equal(back.pending.length,0)
  assert.equal(back.workspace.items[0].behaviors,undefined)
})

test('仅设计条目原文更新后快速复核不沿用旧行为',async()=>{
  const f=await fixture(),entry={...lamp,kind:'mechanism'}
  await f.commit(await f.inspect({...entry,behaviors:[behavior]}))
  f.doc.content=f.doc.content.replace('星火','月光')
  await f.save()
  const quick=await f.commit(await f.inspect(entry))
  assert.equal(quick.workspace.items[0].behaviors,undefined)
})

test('分段事件的独立依据随设计保存，快速复核原文不变时保留',async()=>{
  const option='选项二：停泊，获得1点能量。'
  const f=await fixture('仅当有铃铛才能触发：\n起航\n选项一：向前\n桅杆\n额外效果\n仅当起航后出现\n登陆\n'+option+'\n旁项')
  const field=(key,value,line)=>({key,value,line})
  const entry={kind:'events',name:'起航',line:2,end:8,fields:[field('stageText','仅当有铃铛才能触发：',1),
    field('option','向前',3),field('stageText','仅当起航后出现',6),field('option','停泊，获得1点能量。',8)],
    parts:[{name:'起航',line:2},{name:'登陆',line:7}]}
  const b={...behavior,line:8,quote:option,trigger:'停泊',actions:['获得1点能量'],dependencies:[]}
  const first=await f.commit(await f.inspect({...entry,behaviors:[b]}))
  const [saved]=first.workspace.items
  assert.deepEqual(saved.behaviorSegments.map(x=>x.line),[1,2,3,6,7,8])
  assert.equal(rulesForItem(f.doc,saved)[0].source.line,8)
  const quick=await f.inspect(entry)
  assert.equal(quick.rows[0].status,'same')
})
