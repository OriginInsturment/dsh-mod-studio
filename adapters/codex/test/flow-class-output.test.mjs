import test from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {readFile,writeFile} from 'node:fs/promises'
import {workflowFixture} from './fixtures.mjs'
import {freshFlow,defaultScene,describeFlow} from '../src/shell/flow-model.mjs'
import {objectOutput} from '../src/object-output.mjs'
import {transactions} from '../src/entry-transaction.mjs'

async function setup(framework='base'){
 const {host,project}=await workflowFixture(framework,true)
 const call=async(action,payload={})=>(await host.dispatch(action,{projectRoot:project,...payload})).body
 const read=()=>call('mechanism-library-read')
 const {library,revision}=await read()
 const rules=[8,7,2,1,3,4,10,0].map(i=>{
  const flow=freshFlow(i)
  return {id:'r'+i,name:'反应'+i,text:describeFlow(flow),flow,flowScene:defaultScene(),test:'测试',state:'未实现',result:'未验证',file:'',method:''}
 })
 library.items.push({id:'i',name:'霜纹',text:'测试多事件',kind:'规则',groupIds:[],rules,sources:[]})
 assert.ok((await call('mechanism-library-save',{library,revision})).ok)
 const run=args=>call('b2-object-output',args)
 const args={modId:'ExampleMod',itemId:'i',flowClass:{name:'FrostDial',namespace:'ExampleMod.Scripts',folder:'Scripts/Relics',ruleIds:['r8','r7','r2'],options:{rarity:'Rare'}}}
 const prepare=async(extra={})=>({...args,libraryRevision:(await read()).revision,flowClass:{...args.flowClass,...extra}})
 const apply=(p,plan)=>run({...p,confirm:true,stamp:plan.stamp})
 return {project,read,call,run,prepare,apply}
}

for(const library of ['base','ritsu'])test(library+' creates real files, binds distinct hooks and reverses exactly the latest creation',async()=>{
 const {project,read,call,run,prepare,apply}=await setup(library)
 for(const extra of [
  {ruleIds:['r3','r4','r10'],name:'FrostMarkPower',folder:'Scripts/Powers',options:{powerType:'Buff'}},
  {ruleIds:['r0'],name:'FrostCut',folder:'Scripts/Cards',options:{cost:2,rarity:'Uncommon',cardType:'Attack'}},
  {}
 ]){
  const args=await prepare(extra)
  const p=await run(args)
  assert.ok(p.ok,JSON.stringify(p.error))
  assert.equal(p.flowBindings.length,args.flowClass.ruleIds.length)
  const file=join(project,p.file)
  await assert.rejects(readFile(file),{code:'ENOENT'})
  assert.equal((await apply({...args,flowClass:{...args.flowClass,name:'Changed'}},p)).ok,false)
  const applied=await apply(args,p)
  assert.ok(applied.ok,JSON.stringify(applied.error))
  assert.equal(await readFile(file,'utf8'),p.text)
  const data=await read()
  const rules=data.library.items[0].rules.filter(r=>r.file===p.file)
  assert.equal(rules.length,p.flowBindings.length)
  assert.ok(rules.every(r=>!r.invalidBinding&&r.boundLine>0&&r.state!=='已实现'&&r.result!=='验证通过'))
  if(extra.name==='FrostMarkPower')assert.equal(data.catalog[0].type,'ExampleMod.Scripts.FrostMarkPower')
  const preview=await call('source-ops-flow',{modId:'ExampleMod',itemId:'i',ruleId:rules[0].id,path:p.file,libraryRevision:data.revision,operation:'preview'})
  assert.equal(preview.unchanged,true,JSON.stringify(preview.error))
 }
 const undo=await run({undo:true})
 assert.equal(undo.flowBindings.length,3)
 assert.ok((await run({undo:true,confirm:true,stamp:undo.stamp})).ok)
 await assert.rejects(readFile(join(project,undo.file)),{code:'ENOENT'})
 assert.equal((await read()).library.items[0].rules.filter(r=>r.file).length,4)
})
test('reject stale class creation, previous bindings, duplicate methods and unsafe targets',async()=>{
 const {project,run,prepare,apply,read}=await setup()
 const args=await prepare()
 for(const extra of [{folder:'Scripts/../Other'},{folder:'Scripts/Pools'},{name:'CON'},{name:'BadPool'},{ruleIds:['r7','r1']},{ruleIds:['r8','r0']},{ruleIds:['r8','r8']},{ruleIds:[]},{name:'Frost();'},{ruleIds:['missing']}]){
  assert.equal((await run({...args,flowClass:{...args.flowClass,...extra}})).ok,false,JSON.stringify(extra))
 }
 assert.equal((await run({...args,modId:'Changed'})).ok,false)
 const p=await run(args)
 assert.ok(p.ok)
 await writeFile(join(project,'Scripts/Other.cs'),'namespace Other; public sealed class FrostDial {}')
 assert.equal((await apply(args,p)).ok,false)
 assert.equal((await run(await prepare())).ok,false)
 const valid=await prepare({name:'SafeDial'})
 assert.ok((await apply(valid,await run(valid))).ok)
 assert.equal((await run(await prepare({name:'SecondDial'}))).ok,false)
 const file=join(project,'Scripts/Relics/SafeDial.cs')
 const before=await readFile(file,'utf8')
 const undo=await run({undo:true})
 await writeFile(file,before+'// user')
 assert.equal((await run({undo:true,confirm:true,stamp:undo.stamp})).ok,false)
 assert.equal(await readFile(file,'utf8'),before+'// user')
 await writeFile(file,before)
 await writeFile(file+'.uid','uid://local')
 assert.equal((await run({undo:true})).ok,false)
 assert.equal((await read()).library.items[0].rules[0].file,'Scripts/Relics/SafeDial.cs')
})
test('pending rollback protects the created source and keeps metadata through reverse changes',async()=>{
 const {project:root}=await setup()
 const file='Scripts/Temp.cs',target=join(root,file),modId='ExampleMod'
 const change={file,before:null,after:'class Temp {}',flowBindings:[{name:'霜纹',method:'AfterCardPlayed'}]}
 const op={id:'created',identity:'object-output',changes:[change]}
 let state={version:1,root,modId,pending:op,history:[]}
 const local={projectOps:{get:async()=>state,save:async(r,data)=>{state=data}},sourceDraft:{get:async()=>null}}
 const recover=async()=>objectOutput({root,modId,args:{undo:true},local,guard:async()=>{}})
 await writeFile(target,change.after)
 await writeFile(target+'.uid','uid://local')
 await assert.rejects(recover(),/UID/)
 assert.equal(await readFile(target,'utf8'),change.after)
 const tx=transactions({get:async()=>state,save:async(r,data)=>{state=data}},undefined,async c=>{
  assert.deepEqual(c.flowBindings,change.flowBindings)
  throw Error('stop deletion')
 })
 await assert.rejects(tx.undo({version:1,root,modId,history:[op]},op),/stop deletion/)
 assert.equal(await readFile(target,'utf8'),change.after)
})

test('names rechecked against pending forms, localization aliases and framework type shadowing',async()=>{
 const {project,call,run,prepare,apply}=await setup()
 const args=await prepare()
 const plan=await run(args)
 assert.ok(plan.ok,JSON.stringify(plan.error))
 const edit=await call('edit-buffer-put',{record:{id:JSON.stringify(['relics','tmp']),kind:'relics',title:'预设',rev:1,value:{uid:'tmp',className:'Frost_Dial'}}})
 assert.ok(edit.ok)
 assert.equal((await apply(args,plan)).ok,false)
 assert.match((await run(args)).error.message,/同名内容预设/)
 await writeFile(join(project,'Scripts/Shadow.cs'),'namespace ExampleMod; public class CustomRelicModel {}')
 assert.match((await run(await prepare({name:'MorningSun'}))).error.message,/框架名称冲突/)
})
test('a failed exclusive create does not remove an identical external file',async()=>{
 const {project:root}=await setup()
 const file='Scripts/Concurrent.cs',after='class Concurrent {}'
 const journal=transactions({get:async()=>null,save:async(r,data)=>{
  if(data.pending&&!data.pending.changes[0].notCreated)await writeFile(join(r,file),after,{flag:'wx'})
 }})
 const history=await journal.status(root,'ExampleMod')
 await assert.rejects(journal.commit(history,'object-output',[{file,before:null,after}]))
 assert.equal(await readFile(join(root,file),'utf8'),after)
})
test('a new project framework after preview blocks the old class plan',async()=>{
 const {project,prepare,run,apply}=await setup()
 const args=await prepare()
 const plan=await run(args)
 assert.ok(plan.ok,JSON.stringify(plan.error))
 const proj=join(project,'ExampleMod.csproj')
 await writeFile(proj,(await readFile(proj,'utf8')).replace('Alchyr.Sts2.BaseLib','STS2.RitsuLib'))
 await writeFile(join(project,'ExampleMod.json'),JSON.stringify({id:'ExampleMod',dependencies:[{id:'STS2-RitsuLib'}]}))
 assert.equal((await apply(args,plan)).ok,false)
 await assert.rejects(readFile(join(project,plan.file)),{code:'ENOENT'})
})

test('deferred recovery remembers that an identical source belongs to another writer',async()=>{
 const {project:root}=await setup()
 const file='Scripts/External.cs',after='class External {}',existing='Scripts/Old.cs'
 await writeFile(join(root,existing),'old')
 let state
 const tx=transactions({get:async()=>state,save:async(r,data)=>{
  if(data.pending&&!state?.pending){
   await writeFile(join(r,file),after,{flag:'wx'})
   await writeFile(join(r,existing),'other')
  }
  state=data
 }})
 const history=await tx.status(root,'ExampleMod')
 await assert.rejects(tx.commit(history,'object-output',[{file,before:null,after},{file:existing,before:'old',after:'new'}]),/恢复记录/)
 assert.ok(state.pending.changes[0].notCreated)
 await writeFile(join(root,existing),'old')
 await tx.recover(state)
 assert.equal(await readFile(join(root,file),'utf8'),after)
 assert.equal(state.pending,undefined)
})
