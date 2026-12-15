import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile, readdir, writeFile, rm} from 'node:fs/promises'
import path from 'node:path'
import {workflowFixture} from './fixtures.mjs'
import {createHost} from '../src/host.mjs'
import {createLocalData} from '../src/local-data.mjs'
import {rulesForItem} from '../src/rule-evidence.mjs'
import {readWorkspace, revision, withWorkspaceLock} from '../src/review-store.mjs'

async function fixture(t) {
  const f=await workflowFixture()
  t.after(()=>rm(f.home,{recursive:true,force:true}))
  const open=async()=>createHost({...f.config,desktopTasks:{}},f.load)
  const host=await open()
  const identity={projectRoot:f.project,modId:'ExampleMod'}
  const w={version:1,docs:[],items:[]}
  const add=(id,name,text,dependencies=[])=>{
    const doc={id,revision:1,category:'设计',title:name,content:name+'\n'+text}
    const item={id,name,kind:'mechanism',docId:id,line:1,excerpt:doc.content,dependencies}
    w.docs.push(doc)
    w.items.push(item)
    const [rule]=rulesForItem(doc,item)
    return {itemId:id,ruleId:rule.id,op:rule.condition.op,note:'作者决定'}
  }
  const a=add('a','界域','结合时，双方都有消耗，则获得格挡。',['灯盏'])
  const b=add('b','灯盏','战斗开始时，获得【界域】。')
  const c=add('c','星火','战斗开始时，抽1张牌。',['灯盏'])
  const d=add('d','独立','回合结束时，获得格挡。')
  const update=async()=>{
    const disk=await readWorkspace(f.project)
    const result=await host.dispatch('project-design-save',{...identity,kind:'design',name:'workspace',
      revision:revision(f.project,disk),value:w})
    assert.equal(result.status,200,JSON.stringify(result.body.error))
  }
  await update()
  const read=async(target=host)=>{
    const reply=await target.dispatch('desktop-rules-read',identity)
    assert.equal(reply.status,200,JSON.stringify(reply.body.error))
    return reply.body
  }
  const save=({revision,workspaceRevision},changes,target=host)=>target.dispatch('desktop-rules-save',
    {...identity,revision,workspaceRevision,changes})
  const local=createLocalData(f.config.data,async()=>{})
  return {...f,plain:f.host,host,identity,local,w,a,b,c,d,read,save,update,open,add}
}

test('仅桌面面板可按工程和 Mod 读写，快照取自磁盘，重开可读且不改工程',async t=>{
  const f=await fixture(t)
  for(const [host,identity] of [[f.plain,f.identity],[f.host,{...f.identity,modId:'Other'}],
    [f.host,{...f.identity,projectRoot:f.workspace}]]){
    for(const action of ['desktop-rules-read','desktop-rules-save'])
      assert.equal((await host.dispatch(action,identity)).status,409)
  }
  const snapshot=async()=>Promise.all((await readdir(f.project,{recursive:true,withFileTypes:true}))
    .filter(e=>e.isFile()).map(async e=>[e.name,await readFile(path.join(e.parentPath,e.name),'utf8')]))
  const before=await snapshot(),initial=await f.read()
  assert.deepEqual(initial.records,[])
  assert.equal(initial.workspaceRevision,revision(f.project,f.w))
  const change={...f.a,op:'any',note:'改为任一成立'}
  const reply=await f.save(initial,[change])
  assert.equal(reply.status,200)
  assert.deepEqual(reply.body.records,[{...change,revision:1,stale:false,sourceRule:rulesForItem(f.w.docs[0],f.w.items[0])[0]}])
  assert.notEqual(reply.body.revision,initial.revision)
  assert.deepEqual(await f.read(await f.open()),reply.body)
  assert.deepEqual(await snapshot(),before)
  assert.equal(await f.local.ruleDecisions.get(f.project,'Other'),null)
  assert.equal(await f.local.ruleDecisions.get(f.workspace,f.identity.modId),null)
})

test('非法规则、操作、重复项、空批次和过长批注均整批拒绝',async t=>{
  const f=await fixture(t),initial=await f.read()
  for(const changes of [[],[f.a,f.a],[f.a,null],...[{ruleId:'fake'},{itemId:'a'},{op:'all'},{op:'any'},
    {op:'bothOnly'},{op:'unknown'},{note:'甲'.repeat(1001)},{note:1}].map(delta=>[f.a,{...f.b,...delta}]),
    [{...f.a,op:'always'}]]){
    assert.ok((await f.save(initial,changes)).status>=400)
    assert.deepEqual(await f.read(),initial)
  }
  for(const op of ['all','any','bothOnly']){
    const reply=await f.save(await f.read(),[{...f.a,op,note:'甲'.repeat(1000)}])
    assert.equal(reply.status,200)
  }
})

test('双窗口保存只接受一份，设计锁、旧决定版本和旧原文版本均阻止覆盖',async t=>{
  const f=await fixture(t),other=await f.open(),initial=await f.read()
  await withWorkspaceLock(f.project,async()=>assert.equal((await f.save(initial,[f.a])).status,409))
  const replies=await Promise.all([f.save(initial,[f.a]),f.save(initial,[f.b],other)])
  assert.deepEqual(replies.map(r=>r.status).sort(),[200,409])
  assert.equal((await f.save(initial,[f.a])).status,409)
  const prev=await f.read()
  f.w.docs[0].content='来源已改'
  await f.update()
  assert.equal((await f.save(prev,[f.b])).status,409)
  assert.ok((await f.save(await f.read(),[f.a])).status>=400)
})

test('循环可一并复核，单项调整让其他下游失效，独立项保持有效',async t=>{
  const f=await fixture(t)
  const flags=r=>r.records.map(x=>x.stale)
  const first=(await f.save(await f.read(),[f.a,f.b,f.c,f.d])).body
  assert.deepEqual(flags(first),[false,false,false,false])
  const second=(await f.save(first,[{...f.a,op:'any'}])).body
  assert.deepEqual(flags(second),[false,true,true,false])
  assert.deepEqual(await f.read(await f.open()),second)
  const third=(await f.save(second,[f.a,f.b])).body
  assert.deepEqual(flags(third),[false,false,true,false])
  assert.equal(third.records[0].revision,3)
  assert.deepEqual(flags((await f.save(third,[f.c])).body),[false,false,false,false])
})

test('同 revision 的正文或条目变化、同名歧义和撤回均不复用旧决定',async t=>{
  const f=await fixture(t)
  const confirm=async()=>assert.equal((await f.save(await f.read(),[f.a,f.b,f.c,f.d])).status,200)
  const stale=async()=>assert.deepEqual((await f.read()).records.map(x=>x.stale),[true,true,true,false])
  await confirm()
  f.w.docs[0].content+='\n新增依据'
  await f.update()
  await stale()
  await confirm()
  f.w.items[0].description='新依据'
  await f.update()
  await stale()
  await confirm()
  f.add('other','界域','打出时，抽1张牌。')
  await f.update()
  await stale()
  f.w.items.pop()
  f.w.docs.pop()
  await f.update()
  await confirm()
  const removed=f.w.items.shift()
  await f.update()
  f.w.items.unshift(removed)
  await f.update()
  await stale()
  await confirm()
  await f.local.review.save(f.project,{version:1,root:f.project,seq:0,requests:[],bindings:[],pending:[],
    processed:[],links:[],history:[],undo:[{modId:f.identity.modId,designId:'a',undoId:'old',revertedAt:'now'}]})
  await stale()
})

test('清单已换 Mod 或另一窗口已切换工程时拒绝读写',async t=>{
  const f=await fixture(t),first=await f.read()
  const selection=path.join(f.config.data,'mod-studio','state.json')
  const saved=await readFile(selection)
  await writeFile(selection,JSON.stringify({root:null}))
  assert.equal((await f.save(first,[f.a])).status,409)
  await writeFile(selection,saved)
  await writeFile(path.join(f.project,'ExampleMod.json'),JSON.stringify({id:'Other',name:'Other'}))
  assert.equal((await f.save(first,[f.a])).status,409)
  assert.equal((await f.host.dispatch('desktop-rules-read',f.identity)).status,409)
  assert.equal(await f.local.ruleDecisions.get(f.project,'ExampleMod'),null)
})

test('损坏的本地记录不覆盖，混合批次只确认明确选择的下游规则',async t=>{
  const f=await fixture(t)
  f.w.docs[2].content+='\n回合结束时，获得格挡。'
  f.w.items[2].excerpt=f.w.docs[2].content
  const [,extra]=rulesForItem(f.w.docs[2],f.w.items[2])
  const change={...f.c,ruleId:extra.id}
  await f.update()
  const first=(await f.save(await f.read(),[f.a,f.c,change])).body
  const second=(await f.save(first,[f.c])).body
  assert.deepEqual(second.records.map(r=>r.stale),[false,false,false])
  const third=(await f.save(second,[f.a,f.c])).body
  assert.deepEqual(third.records.map(r=>r.stale),[false,false,true])
  const {modId}=f.identity
  const data=await f.local.ruleDecisions.get(f.project,modId)
  data.records[0].note='异常变化'
  await f.local.ruleDecisions.save(f.project,data)
  assert.equal((await f.save(third,[f.a])).status,400)
  assert.deepEqual(await f.local.ruleDecisions.get(f.project,modId),data)
})

test('撤回再导入相同内容后，撤回前打开的空白面板也必须重新加载',async t=>{
  const f=await fixture(t),initial=await f.read()
  await f.local.review.save(f.project,{version:1,root:f.project,seq:0,requests:[],bindings:[],pending:[],
    processed:[],links:[],history:[],undo:[{modId:f.identity.modId,designId:'a',undoId:'old',revertedAt:'now'}]})
  assert.equal((await f.save(initial,[f.a])).status,409)
  assert.equal((await f.save(await f.read(),[f.a])).status,200)
})
