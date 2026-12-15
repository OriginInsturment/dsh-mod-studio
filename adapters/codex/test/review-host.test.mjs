import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile,writeFile,readdir} from 'node:fs/promises'
import path from 'node:path'
import {workflowFixture} from './fixtures.mjs'
import {createHost} from '../src/host.mjs'
import {readRecord,writeRecord} from '../src/project-data.mjs'

const strike='## 卡牌\n### 晨光一击\n类名：MorningStrike\n类型：攻击\n费用：1\n效果：造成 6 点伤害。'
const spark='## 卡牌\n### 星火\n类名：Spark\n类型：攻击\n效果：造成 3 点伤害。'
const docs=content=>[{id:'a',category:'设计',title:'设计稿',content},{id:'b',category:'设计',title:'其他',content:'其他机制'},{id:'c',category:'设计',referenceOnly:true,content:'仅来源'}]
async function fixture(content=strike){
  const f=await workflowFixture()
  const call=(action,args={})=>f.host.dispatch(action,{projectRoot:f.project,...args})
  const ok=async(...args)=>{
    const {body}=await call(...args)
    assert.equal(body.ok,true,body.error?.message)
    return body
  }
  const save=async content=>{
    const {value,revision}=await ok('project-record-read',{kind:'design',name:'workspace'})
    return ok('project-design-save',{kind:'design',name:'workspace',value:{version:1,items:[],...value,docs:docs(content)},revision})
  }
  const inspect=(args={docIds:['a']})=>ok('review-inspect',args)
  const apply=(v,decisions=v.rows.map(({id})=>({id})))=>ok('review-apply',{token:v.token,confirm:true,decisions})
  const reopen=async opts=>{f.host=await createHost({...f.config,...opts},f.load)}
  const disk=async()=>{
    const dir=path.join(f.config.data,'mod-studio','drafts')
    return readFile(path.join(dir,(await readdir(dir))[0]),'utf8')
  }
  await save(content)
  return {f,call,ok,inspect,apply,reopen,save,disk}
}
test('重识别读取实际生成文件，确认时校验来源变化，采用代码仅修改内容页',async()=>{
  const {f,call,inspect,apply,save}=await fixture()
  await apply(await inspect())
  await f.host.agent({action:'sync',write:true})
  const file=path.join(f.project,'Scripts','Cards','MorningStrike.cs')
  const original=await readFile(file,'utf8')
  const adjust=n=>writeFile(file,original.replace('DamageVar(6,','DamageVar('+n+','))
  await adjust(8)
  await save(strike.replace('6 点','10 点'))
  const preview=await inspect()
  const [row]=preview.rows
  assert.equal(row.status,'conflict',JSON.stringify([row.reason,row.codeSource]))
  assert.equal(row.fields.find(f=>f.key==='damage').code,8,JSON.stringify([row.reason,row.codeSource]))
  const invalid=await call('review-apply',{token:preview.token,confirm:true,decisions:[{id:row.id,choices:{type:'code'}}]})
  assert.equal(invalid.status,400)
  const pick=view=>apply(view,[{id:view.rows[0].id,choices:{damage:'code'}}])
  await adjust(9)
  const stale=await pick(preview)
  assert.equal(stale.report.results[0].action,'skip')
  assert.equal(stale.drafts.cards[0].damage,6)
  const fresh=await inspect()
  const before=await readFile(file,'utf8')
  const saved=await pick(fresh)
  assert.equal(saved.report.results[0].action,'update')
  assert.equal(saved.drafts.cards[0].damage,9)
  assert.equal(await readFile(file,'utf8'),before)
})
test('only verified scope and decisions, repeated confirmation cannot duplicate a preset',async()=>{
  const {call,ok,inspect,apply,reopen}=await fixture()
  for(const docIds of [[],['c'],['a','a'],['unknown']])assert.equal((await call('review-request',{docIds})).status,400)
  const v=await inspect()
  assert.equal(v.rows.length,1)
  const {id}=v.rows[0]
  const request={token:v.token,decisions:[{id}],confirm:true}
  assert.equal((await call('review-apply',{...request,projectRoot:'wrong'})).status,409)
  for(const change of [{confirm:false},{decisions:[{id,preset:{cost:5}}]},{decisions:[{id},{id}]}])
    assert.equal((await call('review-apply',{...request,...change})).status,400)
  const [saved,retry]=await Promise.all([apply(v),call('review-apply',request)])
  assert.equal(saved.drafts.cards.length,1)
  assert.equal(retry.status,409)
  await reopen()
  assert.equal((await ok('state')).drafts.cards.length,1)
  assert.equal((await inspect({batchId:v.batch.id})).rows[0].status,'finished')
})
test('stale design, stale autosave and older confirmations do not overwrite an accepted decision',async()=>{
  const {call,ok,inspect,apply,save,disk}=await fixture()
  const v=await inspect()
  await save(strike.replace('费用：1','费用：2'))
  const stale=await call('review-apply',{token:v.token,confirm:true,decisions:[{id:v.rows[0].id}]})
  assert.equal(stale.status,409)
  const first=await apply(await inspect())
  const before=await disk()
  const {value,revision}=await ok('project-record-read',{kind:'design',name:'workspace'})
  await save(strike)
  const old=await inspect()
  const latest=await inspect()
  const kept=await apply(latest,[{id:latest.rows[0].id,mode:'old'}])
  assert.equal(kept.report.results[0].action,'keep')
  const keptRow=(await ok('entry-fields-read',{modId:'ExampleMod'})).rows.find(r=>r.key==='cost')
  assert.equal(keptRow.form,2)
  assert.equal(keptRow.doc,1)
  assert.equal(keptRow.editable,true,keptRow.reason)
  assert.equal(await disk(),before)
  assert.equal((await call('project-design-save',{kind:'design',name:'workspace',value,revision})).status,409)
  const result=await apply(old)
  assert.equal(result.report.results[0].action,'skip')
  assert.equal(result.drafts.cards[0].uid,first.drafts.cards[0].uid)
  assert.equal(await disk(),before)
})
test('仅有代码变化时需要明确决定，重识别确认后原代码不再回灌',async()=>{
  const {f,ok,inspect,apply,save}=await fixture()
  await apply(await inspect())
  await f.host.agent({action:'sync',write:true})
  const file=path.join(f.project,'Scripts','Cards','MorningStrike.cs')
  const original=await readFile(file,'utf8')
  await writeFile(file,original.replace('DamageVar(6,','DamageVar(12,'))
  const same=await inspect()
  const [item]=same.rows
  assert.equal(item.fields.find(f=>f.key==='damage').conflict,true)
  const kept=await apply(same,[{id:item.id,choices:{damage:'old'}}])
  assert.equal(kept.report.results[0].action,'keep')
  await save(strike.replace('6 点','10 点'))
  const newer=await inspect()
  assert.equal(newer.rows[0].fields.find(f=>f.key==='damage').defaultChoice,'new')
  const updated=await apply(newer)
  assert.equal(updated.drafts.cards[0].damage,10)
  const modId='ExampleMod'
  const v=await ok('entry-fields-read',{modId})
  const configured=await ok('entry-fields-settings',{modId,revision:v.revision,modes:{damage:'auto'}})
  const row=configured.rows.find(r=>r.key==='damage')
  assert.equal(row.code,12)
  assert.equal(row.base,10)
  assert.equal(row.action,'same')
})

test('pending progress persists privately and completion needs an explicit revision',async()=>{
  const {call,ok,inspect,apply,reopen}=await fixture(spark)
  const saved=await apply(await inspect())
  assert.equal(saved.drafts.cards.length,0)
  const [entry]=saved.pending
  assert.ok(entry.missing.length)
  const payload={pendingId:entry.id,revision:entry.revision,patch:{cost:'0'}}
  const {entry:updated}=await ok('review-progress',payload)
  await reopen()
  assert.equal((await ok('review-state')).pending[0].revision,updated.revision)
  assert.equal((await call('review-complete',{...payload,confirm:true})).status,409)
  const done=await ok('review-complete',{...payload,revision:updated.revision,confirm:true})
  assert.equal(done.pending.length,0)
  assert.equal(done.drafts.cards[0].uid,entry.id)
  assert.equal(done.drafts.cards[0].cost,0)
})
for(const stage of ['drafts','workspace'])test('recover once across restart after '+stage,async()=>{
  const {call,inspect,ok,reopen}=await fixture()
  await reopen({reviewCheckpoint:at=>{if(at===stage)throw Error('simulated crash')}})
  const v=await inspect()
  assert.match((await call('review-apply',{token:v.token,decisions:[{id:v.rows[0].id}],confirm:true})).body.error.message,/simulated crash/)
  await reopen()
  assert.equal((await ok('review-state')).recovery,true)
  assert.equal((await call('save-drafts',{drafts:{cards:[]}})).status,409)
  const result=await ok('review-recover',{confirm:true})
  assert.equal(result.drafts.cards.length,1)
  assert.equal(result.workspace.items.length,1)
  assert.equal((await ok('review-state')).recovery,false)
})
test('third-party content survives failed recovery',async()=>{
  const {call,inspect,reopen,f}=await fixture()
  await reopen({reviewCheckpoint:()=>{throw Error('pause')}})
  const v=await inspect()
  await call('review-apply',{token:v.token,decisions:[{id:v.rows[0].id}],confirm:true})
  const third={version:1,items:[],docs:docs('外部修改')}
  await writeRecord(f.project,'design','workspace',third)
  await reopen()
  assert.equal((await call('review-recover',{confirm:true})).status,409)
  assert.deepEqual(await readRecord(f.project,'design','workspace'),third)
})
test('AI writeback is bound to checked documents, links resolve only within confirmed batch',async()=>{
  const {ok,inspect,apply,f}=await fixture('甲机制关联乙机制')
  const request=await ok('review-request',{docIds:['a']})
  const items=['甲机制','乙机制'].map((name,i)=>({kind:'mechanism',name,id:'tmp'+i,docId:'a',line:1,status:'人工实现',excerpt:'甲机制关联乙机制',mechanisms:i?[]:['tmp1']}))
  const batch={id:'batch1',requestId:request.requestId,designDigest:request.designDigest,items}
  const send=(data,extra)=>f.host.agent({action:'ai-result',projectRoot:f.project,batch:data,...extra})
  await assert.rejects(send({...batch,items:[{...items[0],docId:'b'}]}),/勾选|来源/)
  const {data:{token}}=await send(batch)
  await send(batch,{token,write:true})
  const view=()=>inspect({batchId:batch.id})
  const one=await apply(await view(),[{id:'tmp0'}])
  assert.equal(one.workspace.items.length,1)
  assert.ok(!one.workspace.items[0].mechanisms?.length)
  const two=await apply(await view(),[{id:'tmp1'}])
  assert.notEqual(two.workspace.items[1].id,'tmp1')
  assert.deepEqual(two.workspace.items[0].mechanisms,[two.workspace.items[1].id])
})

test('monster rule details resolve only typed stable IDs across partial confirmations',async()=>{
  const excerpt='夜间规则关联潜行机制和影兽'
  const {ok,inspect,apply,f}=await fixture(excerpt)
  const {requestId,designDigest}=await ok('review-request',{docIds:['a']})
  const items=[
    {id:'tmpR',kind:'monsterRule',name:'夜间规则',details:{values:'原值',mechanismIds:['tmpM','tmpMonster'],appliesTo:['all','tmpMonster','tmpM']}},
    {id:'tmpM',kind:'mechanism',name:'潜行机制'},
    {id:'tmpMonster',kind:'monster',name:'影兽',rules:['tmpR','tmpM']}
  ].map(item=>({...item,docId:'a',line:1,status:'人工实现',excerpt}))
  const args={action:'ai-result',projectRoot:f.project,batch:{id:'rule',requestId,designDigest,items}}
  const {data:{token}}=await f.host.agent(args)
  await f.host.agent({...args,token,write:true})
  const view=()=>inspect({batchId:'rule'})
  const first=await apply(await view(),[{id:'tmpR'}])
  assert.deepEqual(first.workspace.items[0].details,{values:'原值',appliesTo:['all']})
  assert.match(first.report.results[0].reason,/待关联/)
  const last=await apply(await view(),[{id:'tmpM'},{id:'tmpMonster'}])
  const [rule,mechanism,monster]=last.workspace.items
  assert.deepEqual(rule.mechanisms,[mechanism.id])
  assert.deepEqual(rule.details,{values:'原值',appliesTo:['all',monster.id]})
  assert.deepEqual(monster.rules,[rule.id])
})

test('intervening edits skip only the affected target, preserving a later hand edit',async()=>{
  const {inspect,apply,ok,save}=await fixture()
  const first=await apply(await inspect())
  await save(strike.replace('费用：1','费用：2')+'\n'+spark)
  const view=await inspect()
  const drafts=first.drafts
  drafts.cards[0].cost=3
  await ok('save-drafts',{drafts,reviewEpoch:first.reviewEpoch})
  const result=await apply(view)
  assert.deepEqual(result.report.results.map(r=>r.action),['skip','pending'])
  assert.equal(result.drafts.cards[0].cost,3)
  const fresh=await inspect({batchId:view.batch.id})
  assert.equal(fresh.rows[0].status,'conflict')
  const {uid}=drafts.cards[0]
  await ok('edit-buffer-put',{record:{id:JSON.stringify(['cards',uid]),kind:'cards',title:'手动调整',rev:3,value:{...drafts.cards[0],cost:4}}})
  const blocked=await apply(fresh,[{id:fresh.rows[0].id,mode:'new'}])
  assert.equal(blocked.report.results[0].action,'skip')
  assert.equal(blocked.drafts.cards[0].cost,3)
})
test('duplicate rule warning and a newly added handwritten class both block import',async()=>{
  const {inspect,apply,save,f}=await fixture(strike+'\n'+strike)
  const duplicate=await inspect()
  assert.equal(duplicate.rows[0].status,'blocked')
  assert.match(duplicate.rows[0].reason,/第 \d+ 行/)
  await save(strike)
  const view=await inspect()
  await writeFile(path.join(f.project,'Scripts','MorningStrike.cs'),'public class MorningStrike : CardModel {}')
  const result=await apply(view)
  assert.equal(result.report.results[0].action,'skip')
  assert.equal(result.drafts.cards.length,0)
})
test('rule duplicates do not prevent importing an unrelated power from the same document',async()=>{
  const {inspect,apply}=await fixture(strike+'\n'+strike+'\n## 状态\n### 专注\n类名：FocusPower\n描述：增益')
  const view=await inspect()
  assert.deepEqual(view.rows.map(r=>r.status),['blocked','new'])
  const result=await apply(view)
  assert.deepEqual(result.drafts.powers.map(p=>p.className),['FocusPower'])
  assert.equal(result.drafts.cards.length,0)
})
test('unknown private state is not reinitialized and cannot erase an existing pending item',async()=>{
  const {inspect,apply,call,f}=await fixture(spark)
  await apply(await inspect())
  const folder=path.join(f.config.data,'codex','review')
  const file=path.join(folder,(await readdir(folder))[0])
  await writeFile(file,'{"version":99}')
  assert.equal((await call('review-state')).status,400)
  assert.equal((await call('review-request',{docIds:['a']})).status,400)
  assert.equal(await readFile(file,'utf8'),'{"version":99}')
})

test('stale whole-library saves and malformed on-disk card fields cannot overwrite review imports',async()=>{
  const {ok,call,f,inspect,apply,save}=await fixture()
  const old=await ok('state')
  const first=await apply(await inspect())
  assert.equal((await call('save-drafts',{drafts:old.drafts,reviewEpoch:old.reviewEpoch})).status,409)
  await ok('save-drafts',{drafts:first.drafts,reviewEpoch:first.reviewEpoch})
  await save(spark)
  const view=await inspect()
  const folder=path.join(f.config.data,'mod-studio','drafts')
  const file=path.join(folder,(await readdir(folder))[0])
  const data=JSON.parse(await readFile(file,'utf8'))
  data.cards[0].powers={unknown:true}
  const raw=JSON.stringify(data)
  await writeFile(file,raw)
  const failed=await call('review-apply',{token:view.token,confirm:true,decisions:[{id:view.rows[0].id}]})
  assert.ok(!failed.body.ok)
  assert.equal(await readFile(file,'utf8'),raw)
})
for(const conflict of ['code','edit'])test('recovery checks new '+conflict+' before completing the first draft write',async()=>{
  const {ok,call,inspect,f,reopen}=await fixture()
  await reopen({reviewCheckpoint:at=>{if(at==='intent')throw Error('simulated crash')}})
  const view=await inspect()
  assert.equal((await call('review-apply',{token:view.token,confirm:true,decisions:[{id:view.rows[0].id}]})).status,400)
  await reopen()
  if(conflict==='code')await writeFile(path.join(f.project,'Scripts','MorningStrike.cs'),'public class MorningStrike : CardModel {}')
  else await ok('edit-buffer-put',{record:{id:JSON.stringify(['cards','custom']),kind:'cards',title:'手动调整',rev:3,value:{uid:'custom',className:'MorningStrike'}}})
  assert.equal((await call('review-recover',{confirm:true})).status,409)
  assert.equal((await ok('review-state')).recovery,true)
  assert.deepEqual((await ok('state')).drafts.cards,[])
})

test('older partial batches cannot attach an obsolete relationship to a newer source',async()=>{
  const {ok,inspect,apply,f}=await fixture('甲机制关联乙机制')
  async function submit(id,items){
    const {requestId,designDigest}=await ok('review-request',{docIds:['a']})
    const args={action:'ai-result',projectRoot:f.project,batch:{id,requestId,designDigest,items}}
    const {data:{token}}=await f.host.agent(args)
    await f.host.agent({...args,token,write:true})
    return inspect({batchId:id})
  }
  const item={kind:'mechanism',name:'甲机制',id:'source',docId:'a',line:1,status:'人工实现',excerpt:'甲机制关联乙机制'}
  await apply(await submit('first',[{...item,mechanisms:['ref']},{...item,id:'ref',name:'乙机制'}]),[{id:'source'}])
  await apply(await submit('second',[item]))
  const result=await apply(await inspect({batchId:'first'}),[{id:'ref'}])
  assert.equal(result.workspace.items.length,2)
  assert.ok(!result.workspace.items[0].mechanisms?.length)
})

test('two sources competing for one class require one explicit source in the inspected batch',async()=>{
  const {ok,inspect,apply}=await fixture()
  const {value,revision}=await ok('project-record-read',{kind:'design',name:'workspace'})
  value.docs[1].content=strike.replace('费用：1','费用：2')
  await ok('project-design-save',{kind:'design',name:'workspace',revision,value})
  const initial=await inspect({docIds:['a','b']})
  assert.ok(initial.rows.every(r=>r.status==='blocked'&&r.sources?.length===2))
  const batchId=initial.batch.id
  const sources=initial.rows.map(r=>r.id)
  const both=await inspect({batchId,sources})
  assert.ok(both.rows.every(r=>r.status==='blocked'))
  const chosen=await inspect({batchId,sources:[sources[1]]})
  assert.deepEqual(chosen.rows.map(r=>r.status),['blocked','new'])
  const result=await apply(chosen)
  assert.deepEqual(result.drafts.cards.map(c=>c.cost),[2])
  assert.equal(result.workspace.items[0].docId,'b')
  const again=await inspect({batchId,sources:[sources[0]]})
  assert.equal(again.rows[0].status,'blocked')
})
