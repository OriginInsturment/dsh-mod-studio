import test from 'node:test'
import assert from 'node:assert/strict'
import {workflowFixture} from './fixtures.mjs'
import {createHost} from '../src/host.mjs'
import {createLocalData} from '../src/local-data.mjs'
import {rememberReviewUndo,undoPreview} from '../src/review-undo.mjs'

function undoContext(items,before=[]){
  const ledger={bindings:[],pending:[],processed:[],links:[],history:[],undo:[]}
  const ctx={ledger,project:{modId:'ExampleMod'},workspace:{items:before},drafts:{},buffers:[],scan:{items:[]}}
  const results=items.map(({id,name,kind})=>({id,name,kind,designId:id,action:'design'}))
  const report={batchId:'batch',results}
  const {next,design}=rememberReviewUndo(ctx,{design:{items},drafts:{},next:{...ledger,history:[report]}})
  return {...ctx,ledger:next,workspace:design}
}

test('保留的行为、直接依赖及原文规则阻止单独撤回，列明受影响条目，同批一起撤回可行',()=>{
  const items=[
    {id:'m',kind:'mechanism',name:'星火',alias:'火种'},
    {id:'c',kind:'cards',name:'星灯',behaviors:[{dependencies:['星火']}]},
    {id:'r',kind:'relics',name:'灯罩',dependencies:['火种']},
    {id:'p',kind:'powers',name:'火光',docId:'doc',line:1,excerpt:'火光：回合开始时，获得【星火】。'},
    {id:'u',kind:'cards',name:'独立',dependencies:['星火球']}
  ]
  const ctx=undoContext(items)
  ctx.workspace.docs=[{id:'doc',category:'设计',content:items[3].excerpt}]
  const preview=ids=>undoPreview(ctx,{batchId:'batch',ids})
  const [single]=preview(['m']).rows
  assert.equal(single.eligible,false)
  for(const name of ['星灯','灯罩','火光'])assert.ok(single.reason.includes(name),single.reason)
  assert.doesNotMatch(single.reason,/独立/)
  assert.deepEqual(preview(['m','c','r','p']).projection.workspace.items,[items[4]])
})

test('撤回更新若移除已使用的别名也应阻止，有原有依赖未解不阻止无关撤回',()=>{
  const prior={id:'m',kind:'mechanism',name:'星火'}
  const ctx=undoContext([{...prior,aliases:['火种']},{id:'c',kind:'cards',name:'星灯',dependencies:['火种','未定义']},
    {id:'x',kind:'mechanism',name:'独立'}],[prior])
  const {rows}=undoPreview(ctx,{batchId:'batch',ids:['m','x']})
  assert.equal(rows[0].eligible,false)
  assert.match(rows[0].reason,/星灯/)
  assert.equal(rows[1].eligible,true)
})

test('怪物规则的 all 是范围标记，只有明确列出的怪物 ID 会阻止撤回',()=>{
  const ctx=undoContext([{id:'all',kind:'monster',name:'任意怪物'},{id:'g',kind:'monster',name:'指定怪物'},
    {id:'r',kind:'monsterRule',name:'轮转',details:{appliesTo:['all','g']}}])
  const {rows}=undoPreview(ctx,{batchId:'batch',ids:['all','g']})
  assert.equal(rows[0].eligible,true)
  assert.equal(rows[1].eligible,false)
  assert.match(rows[1].reason,/轮转/)
})

const card=(name,className,cost)=>`## 卡牌\n### ${name}\n类名：${className}\n类型：攻击\n费用：${cost}\n效果：造成 6 点伤害。`
async function fixture(){
  const f=await workflowFixture()
  let host=f.host
  const call=(action,args={})=>host.dispatch(action,{projectRoot:f.project,...args})
  const ok=async(...args)=>{const r=await call(...args);assert.equal(r.body.ok,true,r.body.error?.message);return r.body}
  const save=async text=>{
    const {value,revision}=await ok('project-record-read',{kind:'design',name:'workspace'})
    await ok('project-design-save',{kind:'design',name:'workspace',revision,value:{version:1,items:[],...value,docs:[{id:'doc',category:'设计',title:'公开示例',content:text}]}})
  }
  const apply=async()=>{
    const v=await ok('review-inspect',{docIds:['doc']})
    return ok('review-apply',{token:v.token,confirm:true,decisions:v.rows.map(r=>({id:r.id}))})
  }
  const undo=async(batchId,ids)=>{
    const p=await ok('review-undo-plan',{batchId,...(ids?{ids}: {})})
    assert.ok(p.rows.length)
    return ok('review-undo-apply',{token:p.token,confirm:true})
  }
  return {f,call,ok,save,apply,undo,reopen:async()=>{host=await createHost(f.config,f.load)}}
}

test('one, selected and whole-batch undo persist, reopen review, and leave a different batch alone',async()=>{
  const {ok,save,apply,undo,reopen}=await fixture()
  await save([card('星火','Spark',1),card('晨光','Morning',2),card('微风','Breeze',0)].join('\n'))
  const imported=await apply(),batchId=imported.report.batchId
  assert.equal(imported.drafts.cards.length,3)
  assert.ok(imported.report.results.every(r=>r.undoId))
  const first=imported.report.results[0].id
  await reopen()
  const undone=await undo(batchId,[first])
  assert.equal(undone.drafts.cards.length,2)
  const review=await ok('review-inspect',{batchId})
  assert.notEqual(review.rows.find(r=>r.id===first).status,'finished')
  assert.equal(review.rows.filter(r=>r.status==='finished').length,2)
  const other=await ok('review-inspect',{docIds:['doc']})
  const again=await ok('review-apply',{token:other.token,confirm:true,decisions:[{id:first}]})
  assert.equal(again.drafts.cards.length,3)
  const all=await undo(batchId)
  assert.equal(all.drafts.cards.length,1)
  assert.equal(all.drafts.cards[0].className,'Spark')
})

test('undo preview and confirmation protect changed presets and cannot be replayed',async()=>{
  const {ok,call,save,apply}=await fixture()
  await save(card('星火','Spark',1))
  const imported=await apply(),batchId=imported.report.batchId
  const plan=await ok('review-undo-plan',{batchId})
  const state=await ok('state')
  state.drafts.cards[0].cost=7
  await ok('save-drafts',{drafts:state.drafts,reviewEpoch:state.reviewEpoch})
  assert.equal((await call('review-undo-apply',{token:plan.token,confirm:true})).status,409)
  const blocked=await ok('review-undo-plan',{batchId})
  assert.equal(blocked.rows[0].eligible,false)
  assert.match(blocked.rows[0].reason,/变化|修改/)
  assert.equal((await ok('state')).drafts.cards[0].cost,7)
})

test('undo of a later update restores the exact previous preset and prior processed binding',async()=>{
  const {ok,save,apply,undo}=await fixture()
  await save(card('星火','Spark',1))
  const first=await apply(),before=structuredClone(first.drafts.cards[0])
  await save(card('星火','Spark',2))
  const updated=await apply()
  assert.equal(updated.drafts.cards[0].cost,2)
  const restored=await undo(updated.report.batchId)
  assert.deepEqual(restored.drafts.cards[0],before)
  await undo(first.report.batchId)
  assert.equal((await ok('state')).drafts.cards.length,0)
})

test('a selection can span two import operations in the same batch and confirmation is one-use',async()=>{
  const {ok,call,save}=await fixture()
  await save([card('星火','Spark',1),card('晨光','Morning',2),card('微风','Breeze',0)].join('\n'))
  const first=await ok('review-inspect',{docIds:['doc']})
  const batchId=first.batch.id,ids=first.rows.map(r=>r.id)
  await ok('review-apply',{token:first.token,confirm:true,decisions:[{id:ids[0]}]})
  const rest=await ok('review-inspect',{batchId})
  await ok('review-apply',{token:rest.token,confirm:true,decisions:ids.slice(1).map(id=>({id}))})
  const {token}=await ok('review-undo-plan',{batchId,ids:[ids[0],ids[2]]})
  assert.equal((await call('review-undo-apply',{token})).status,400)
  const undone=await ok('review-undo-apply',{token,confirm:true})
  assert.deepEqual(undone.drafts.cards.map(c=>c.className),['Morning'])
  assert.equal((await call('review-undo-apply',{token,confirm:true})).status,409)
  const remaining=await ok('review-undo-plan',{batchId})
  assert.deepEqual(remaining.rows.map(x=>x.id),[ids[1]])
})

test('pending completion undoes as one item back to review, without deleting the document',async()=>{
  const {ok,save,apply,undo}=await fixture()
  await save(card('星火','Spark',1).replace('费用：1\n',''))
  const imported=await apply(),p=imported.pending[0]
  await ok('review-complete',{pendingId:p.id,revision:p.revision,patch:{cost:'2'},confirm:true})
  const result=await undo(imported.report.batchId)
  assert.equal(result.pending.length,0)
  assert.equal(result.drafts.cards.length,0)
  assert.equal(result.workspace.docs.length,1)
  assert.equal((await ok('review-state')).batches[0].remaining,1)
})

test('pre-snapshot records reopen only the original review, preserving existing edited values and history',async()=>{
  const {f,ok,save,apply,undo,reopen}=await fixture()
  await save(card('星火','Spark',1))
  const imported=await apply(),batchId=imported.report.batchId
  const store=createLocalData(f.config.data,async p=>p).review
  const ledger=await store.get(f.project)
  delete ledger.undo
  delete ledger.history[0].results[0].undoId
  await store.save(f.project,ledger)
  await reopen()
  const state=await ok('state')
  state.drafts.cards[0].cost=7
  await ok('save-drafts',{drafts:state.drafts,reviewEpoch:state.reviewEpoch})
  const plan=await ok('review-undo-plan',{batchId})
  assert.equal(plan.rows[0].reopen,true)
  const result=await undo(batchId)
  assert.equal(result.report.results[0].action,'reopen')
  assert.deepEqual(result.drafts.cards,state.drafts.cards)
  assert.equal((await ok('review-state')).batches[0].remaining,1)
  assert.notEqual((await ok('review-inspect',{batchId})).rows[0].status,'finished')
})

test('a duplicate UID blocks withdrawal even after preview',async()=>{
  const {ok,call,save,apply}=await fixture()
  await save(card('星火','Spark',1))
  const {drafts,reviewEpoch,report:{batchId}}=await apply()
  const {token}=await ok('review-undo-plan',{batchId})
  drafts.cards.push({...drafts.cards[0],className:'Another'})
  await ok('save-drafts',{drafts,reviewEpoch})
  assert.equal((await call('review-undo-apply',{token,confirm:true})).status,409)
  const {rows}=await ok('review-undo-plan',{batchId})
  assert.equal(rows[0].eligible,false)
  assert.match(rows[0].reason,/重复/)
  assert.equal((await ok('state')).drafts.cards.length,2)
})

test('a kept starter prevents undo of its inactive character',async()=>{
  const {ok,save,apply}=await fixture()
  await save('## 角色\n### 旅人\n类名：Traveler\n最大生命：70\n初始金币：99')
  const {report:{batchId},drafts,reviewEpoch}=await apply()
  assert.equal(drafts.characters.length,1)
  drafts.cards.push({uid:'manual',title:'保留',className:'Keep',starter:true,starterFor:'Traveler'})
  await ok('save-drafts',{drafts,reviewEpoch})
  const {rows}=await ok('review-undo-plan',{batchId})
  assert.equal(rows[0].eligible,false)
  assert.match(rows[0].reason,/起始|引用/)
})

for(const separate of [false,true])test('linked designs require a safe projected result, split='+separate,async()=>{
  const {f,ok,save,undo}=await fixture()
  const excerpt='甲机制关联乙机制'
  await save(excerpt)
  const {requestId,designDigest}=await ok('review-request',{docIds:['doc']})
  const items=['甲机制','乙机制'].map((name,i)=>({kind:'mechanism',name,id:'m'+i,docId:'doc',line:1,status:'人工实现',excerpt,mechanisms:[i?'m0':'m1']}))
  const batchId='relations',args={action:'ai-result',projectRoot:f.project,batch:{id:batchId,requestId,designDigest,items}}
  const {data:{token}}=await f.host.agent(args)
  await f.host.agent({...args,token,write:true})
  for(const part of separate?[[items[0]],[items[1]]]:[items]){
    const view=await ok('review-inspect',{batchId})
    await ok('review-apply',{token:view.token,confirm:true,decisions:part.map(({id})=>({id}))})
  }
  const single=await ok('review-undo-plan',{batchId,ids:['m0']})
  assert.equal(single.rows[0].eligible,false)
  const all=await undo(batchId)
  assert.deepEqual(all.workspace.items,[])
  assert.equal((await ok('review-state')).batches[0].remaining,2)
})

test('resolving a deferred link never ties an independent item to the linked pair',async()=>{
  const {f,ok,save,undo}=await fixture()
  const excerpt='甲机制关联乙机制，丙机制独立'
  await save(excerpt)
  const {requestId,designDigest}=await ok('review-request',{docIds:['doc']})
  const items=['甲机制','乙机制','丙机制'].map((name,i)=>({kind:'mechanism',name,id:'m'+i,docId:'doc',line:1,status:'人工实现',excerpt,mechanisms:i?[]:['m1']}))
  const batchId='split-three',args={action:'ai-result',projectRoot:f.project,batch:{id:batchId,requestId,designDigest,items}}
  const {data:{token}}=await f.host.agent(args)
  await f.host.agent({...args,token,write:true})
  for(const part of [[items[0]],items.slice(1)]){
    const view=await ok('review-inspect',{batchId})
    await ok('review-apply',{token:view.token,confirm:true,decisions:part.map(({id})=>({id}))})
  }
  const single=await ok('review-undo-plan',{batchId,ids:['m2']})
  assert.equal(single.rows[0].eligible,true,single.rows[0].reason)
  const pair=await undo(batchId,['m0','m1'])
  assert.deepEqual(pair.workspace.items.map(i=>i.name),['丙机制'])
  assert.equal((await undo(batchId,['m2'])).workspace.items.length,0)
})

test('DSH reopens an imported batch and requires confirmation before undoing the saved card',async()=>{
  const {createHost:createNativeHost}=await import('../../dsh-native/src/native-host.mjs')
  const {f,save,apply}=await fixture()
  await save(card('雾灯','FogLamp',1))
  const {report}=await apply()
  const host=await createNativeHost({...f.config,setDataRoot:()=>{}},f.load)
  await host.agent({action:'open',project:f.project})
  const call=(action,payload)=>host.dispatch(action,{projectRoot:f.project,modId:'ExampleMod',...payload})
  const batchId=report.batchId,ids=[report.results[0].id]
  const {body:plan}=await call('review-undo-plan',{batchId,ids})
  assert.ok(plan.token)
  assert.equal(plan.rows[0].eligible,true)
  const {token}=plan
  assert.equal((await call('review-undo-apply',{token})).status,400)
  assert.equal((await call('review-inspect',{batchId})).body.rows[0].status,'finished')
  const {body:undone}=await call('review-undo-apply',{token,confirm:true})
  assert.equal(undone.drafts.cards.length,0)
  assert.notEqual((await call('review-inspect',{batchId})).body.rows[0].status,'finished')
})
