import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import {readFile,writeFile,rm} from 'node:fs/promises'
import {workflowFixture} from './fixtures.mjs'
import {createHost} from '../src/host.mjs'
import {versionChanges} from '../src/shell/field-sync.mjs'

const card=(uid,cost)=>({uid,title:uid,className:uid,cost,damage:6,hasAttack:true,upgradeDamage:0})
const source=n=>`namespace ExampleMod.Scripts;
public class Spark : CustomCardModel {
  public Spark() : base(${n}, CardType.Attack, CardRarity.Common, TargetType.AnyEnemy) {}
  protected override IEnumerable<DynamicVar> CanonicalVars => [new DamageVar(6, ValueProp.Move)];
}`
async function fixture(t,code=false){
  const f=await workflowFixture()
  t.after(()=>rm(f.home,{recursive:true,force:true,maxRetries:3}))
  const file=path.join(f.project,'Scripts','Spark.cs')
  const write=n=>writeFile(file,source(n))
  if(code)await write(2)
  const send=async(action,body={},host=f.host)=>(await host.dispatch(action,{projectRoot:f.project,modId:'ExampleMod',...body})).body
  assert.ok((await send('save-drafts',{drafts:{cards:[card('Spark',1),card('Light',2)]}})).ok)
  const call=(action,body,host)=>send('entry-fields-'+action,body,host)
  const ok=async(...args)=>{const r=await call(...args);assert.ok(r.ok,r.error?.message);return r}
  const read=()=>ok('read')
  const spark=r=>r.rows.find(x=>x.uid==='Spark'&&x.key==='cost')
  const preview=(r,value)=>ok('preview',{revision:r.revision,edits:[{id:spark(r).id,value}]})
  const apply=p=>ok('apply',{token:p.token,confirm:true,notes:'测试记录'})
  return {f,file,send,call,ok,read,spark,preview,apply,write}
}

test('两张卡调整到零，版本记录重开、说明与撤销，零值不丢，旧确认不可重用',async t=>{
  const {f,read,ok,call,send,apply}=await fixture(t)
  const {revision,rows}=await read()
  const ids=rows.filter(r=>r.key==='cost').map(r=>r.id)
  assert.equal(ids.length,2)
  const preview=await ok('preview',{revision,balance:{ids,operation:'set',amount:0,rounding:'floor'}})
  assert.deepEqual(preview.changes.map(c=>c.after),[0,0])
  assert.equal((await call('apply',{token:preview.token})).ok,false)
  assert.deepEqual((await send('state')).drafts.cards.map(c=>c.cost),[1,2])
  const result=await apply(preview)
  assert.deepEqual(result.state.drafts.cards.map(c=>c.cost),[0,0])
  assert.equal((await call('apply',{token:preview.token,confirm:true})).ok,false)
  const id=result.history[0].id
  await ok('notes',{revision:result.revision,id,notes:'费用归零'})
  const again=await createHost(f.config,f.load)
  const r=await ok('read',{},again)
  assert.equal(r.history[0].notes,'费用归零')
  assert.equal(r.history[0].canUndo,true)
  const undo=await ok('undo',{revision:r.revision,id,confirm:true},again)
  assert.deepEqual(undo.state.drafts.cards.map(c=>c.cost),[1,2])
  assert.equal(undo.history[1].canUndo,false)
  await assert.rejects(readFile(path.join(f.project,'.modstudio/design/workspace.json')),{code:'ENOENT'})
})

test('例外和过期预览不覆盖新预设，修改引用阻止撤销',async t=>{
  const {read,ok,send,call,preview,apply,spark}=await fixture(t)
  const first=await read()
  const plan=await ok('preview',{revision:first.revision,balance:{ids:first.rows.filter(r=>r.key==='cost').map(r=>r.id),operation:'add',amount:-2,rounding:'round'}})
  assert.equal(plan.exceptions[0].id,spark(first).id)
  assert.equal(plan.changes.length,1)
  assert.ok((await send('save-drafts',{drafts:{cards:[card('Spark',4),card('Light',2)]}})).ok)
  assert.equal((await call('apply',{confirm:true,token:plan.token})).ok,false)
  const saved=await apply(await preview(await read(),3))
  assert.equal(saved.history[0].canUndo,true)
  const workspace={version:1,docs:[{id:'d',category:'设计',title:'新',content:'新引用'}],items:[]}
  assert.ok((await send('project-design-save',{kind:'design',name:'workspace',value:workspace})).ok)
  const changed=await read()
  assert.equal(changed.history[0].canUndo,false)
  assert.equal((await call('undo',{revision:changed.revision,id:saved.history[0].id,confirm:true})).ok,false)
})

test('单方代码变化仅同步本地稿；双改冲突保留；正式代码差异独立确认并可整组撤销',{skip:process.platform!=='win32'},async t=>{
  const {f,file,read,ok,call,preview,apply,write,send,spark}=await fixture(t,true)
  const first=await read()
  assert.equal(spark(first).code,2,JSON.stringify(spark(first)))
  const baseline=await apply(await preview(first,1))
  const prefs=await ok('settings',{revision:baseline.revision,modes:{cost:'auto'}})
  assert.notEqual(spark(prefs).action,'draft')
  await write(0)
  const next=await read()
  assert.equal(spark(next).action,'draft')
  const saved=await ok('auto',{revision:next.revision,confirm:true})
  assert.equal(spark(saved).form,0)
  assert.equal(await readFile(file,'utf8'),source(0))
  const drafts=structuredClone(saved.state.drafts)
  drafts.cards[0].cost=4
  assert.ok((await send('save-drafts',{drafts,reviewEpoch:saved.state.reviewEpoch})).ok)
  await write(3)
  const conflict=await read()
  assert.equal(spark(conflict).action,'conflict')
  const chosen=await apply(await preview(conflict,4))
  const prepare=r=>ok('code-preview',{revision:r.revision,ids:[spark(r).id]})
  const p=await prepare(chosen)
  assert.equal(p.changes[0]?.after,source(4),JSON.stringify(p.exceptions))
  assert.equal(await readFile(file,'utf8'),source(3))
  await write(5)
  assert.equal((await call('code-apply',{token:p.token,confirm:true})).ok,false)
  assert.equal(await readFile(file,'utf8'),source(5))
  const second=await prepare(await read())
  assert.equal((await call('code-apply',{token:second.token,changes:[],confirm:true})).ok,false)
  const result=await ok('code-apply',{token:second.token,confirm:true})
  assert.equal(result.status,'applied')
  assert.equal(await readFile(file,'utf8'),source(4))
  assert.equal((await call('code-apply',{token:second.token,confirm:true})).ok,false)
  const again=await createHost(f.config,f.load)
  assert.ok((await send('entry-impl-batch-undo',{confirm:true,undoId:result.undoId},again)).ok)
  assert.equal(await readFile(file,'utf8'),source(5))
})

test('已写入代码后改回旧值仍识别双改，关闭自动不会绕过冲突',async t=>{
  const {read,ok,preview,apply,write,send,spark}=await fixture(t,true)
  const start=await apply(await preview(await read(),1))
  const p=await ok('code-preview',{revision:start.revision,ids:[spark(start).id]})
  assert.equal((await ok('code-apply',{token:p.token,confirm:true})).status,'applied')
  await write(2)
  const drafts=structuredClone(start.state.drafts)
  drafts.cards[0].cost=3
  assert.ok((await send('save-drafts',{drafts,reviewEpoch:start.state.reviewEpoch})).ok)
  const off=await ok('settings',{revision:(await read()).revision,modes:{cost:'off'}})
  const row=spark(off)
  assert.equal(row.action,'conflict')
  assert.equal(row.codeWritable,false)
  const plan=await ok('preview',{revision:off.revision,balance:{ids:[row.id],operation:'set',amount:0}})
  assert.equal(plan.changes.length,0)
  assert.match(plan.exceptions[0].reason,/冲突/)
})

test('历史按两个快照比较，包含期间在普通内容页做的修改',async t=>{
  const {read,send,preview,apply}=await fixture(t)
  const first=await apply(await preview(await read(),2))
  const drafts=structuredClone(first.state.drafts)
  drafts.cards[0].cost=5
  drafts.cards[1].cost=0
  await send('save-drafts',{drafts,reviewEpoch:first.state.reviewEpoch})
  const last=await apply(await preview(await read(),4))
  const diff=versionChanges(last.history,1,0)
  assert.deepEqual(diff.map(c=>[c.before,c.after]),[[2,4],[2,0]])
})
