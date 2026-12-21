import test from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {readFile,writeFile} from 'node:fs/promises'
import {workflowFixture} from './fixtures.mjs'
import {checkedResource,nightResource,beginResource,turnResource,actResource} from '../src/shell/resource-model.mjs'
import {step,defaultScene,describeFlow} from '../src/shell/flow-model.mjs'

test('night resource keeps distinct amounts and resets only on combat start',()=>{
 for(const upgraded of [true,false]){
  const s=nightResource({},upgraded)
  const start=beginResource(s)
  assert.ok(!actResource(s,start,'switchResource',1,0).ok)
  let state=turnResource(s,start)
  assert.ok(!actResource(s,state,'switchResource',0,0).ok)
  const next=actResource(s,state,'switchResource',1,0)
  assert.ok(next.ok)
  assert.equal(state.left,1)
  assert.ok(!actResource(s,next.state,'switchResource',2,0).ok)
  state=turnResource(s,next.state)
  assert.deepEqual(state.values,upgraded?[7,7,0]:[8,0,0])
  assert.equal(state.left,1)
  state=actResource(s,state,'gainResource',-1,99).state
  assert.equal(state.values[1],20)
  assert.ok(!actResource(s,state,'spendResource',-1,21).ok)
  assert.equal(actResource(s,state,'spendResource',-1,20).state.values[1],0)
  assert.deepEqual(beginResource(s),start)
 }
})
test('resource schema rejects out-of-range slots, duplicate names and code fragments',()=>{
 const s=nightResource()
 for(const patch of [{initial:3},{switches:-1},{slots:[]},{slots:[...s.slots,s.slots[0]]},{slots:[{...s.slots[0],color:'url(example)'}]},{name:'string'},{name:'_active'},{folder:'Scripts/../x'},{namespace:'A;X'},{regenTarget:'3'},{regen:0.5},{unknown:true}]){
  assert.throws(()=>checkedResource({...s,...patch}))
 }
})
async function setup(library){
 const {host,project}=await workflowFixture(library,true)
 const call=async(action,payload={})=>(await host.dispatch(action,{projectRoot:project,...payload})).body
 const read=()=>call('mechanism-library-read')
 const out=args=>call('b2-object-output',args)
 const create=async()=>{
  const resource=nightResource({namespace:'Demo'})
  const args={modId:'ExampleMod',libraryRevision:(await read()).revision,resource}
  const p=await out(args)
  assert.ok(p.ok,JSON.stringify(p.error))
  assert.equal(p.before,null)
  await assert.rejects(readFile(join(project,p.file)),{code:'ENOENT'})
  assert.equal((await out({...args,resource:{...resource,regen:5},stamp:p.stamp,confirm:true})).ok,false)
  const applied=await out({...args,stamp:p.stamp,confirm:true})
  assert.ok(applied.ok,JSON.stringify(applied.error))
  assert.equal(await readFile(join(project,p.file),'utf8'),p.text)
  return p
 }
 return {read,call,project,out,create}
}
test('resource and the very first mechanism record are created together and undone from an empty project',async()=>{
 const {read,project,out,create}=await setup('ritsu')
 const p=await create()
 const data=await read()
 assert.equal(data.catalog[0].invalid,false)
 const undo=await out({undo:true})
 assert.ok(undo.ok)
 assert.equal((await out({undo:true,stamp:undo.stamp,confirm:true})).ok,true)
 for(const path of [p.file,'.modstudio/design/mechanism-library.json'])await assert.rejects(readFile(join(project,path)),{code:'ENOENT'})
 assert.deepEqual((await read()).catalog,[])
})
for(const library of ['base','ritsu'])test(library+' resource backs a card, detects edits and keeps the resource on card rollback',async()=>{
 const {read,project,out,create,call}=await setup(library)
 const resource=await create()
 const data=await read()
 const type=data.catalog[0].type
 const flow={version:1,trigger:'play',steps:[step('spendResource',3,{resource:type,slot:-1}),step('attack',8)]}
 data.library.items.push({id:'i',name:'法力刃',kind:'规则',text:'消耗三点法力',groupIds:[],sources:[],rules:[{id:'r',name:'消耗',text:describeFlow(flow),test:'检查',flow,flowScene:defaultScene(),file:'',method:'',state:'未实现',result:'未验证'}]})
 const saved=await call('mechanism-library-save',{library:data.library,revision:data.revision})
 assert.ok(saved.ok,JSON.stringify(saved.error))
 const request={modId:'ExampleMod',libraryRevision:(await read()).revision,itemId:'i',flowClass:{name:'ManaStrike',namespace:'Demo',folder:'Scripts/Cards',ruleIds:['r'],options:{cardType:'Attack',cost:1,rarity:'Rare'}}}
 const p=await out(request)
 assert.ok(p.ok,JSON.stringify(p.error))
 assert.match(p.text,/CanSpend\(-1, 3\)/)
 assert.match(p.text,/TrySpend\(-1, 3\)/)
 assert.ok((await out({...request,confirm:true,stamp:p.stamp})).ok)
 const source=join(project,resource.file)
 const normal=await read()
 assert.equal(normal.library.items[0].rules[0].invalidBinding,false)
 await writeFile(source,resource.text+'// external')
 const invalid=await read()
 assert.equal(invalid.catalog[0].invalid,true)
 assert.equal(invalid.library.items[0].rules[0].invalidBinding,true)
 assert.notEqual(invalid.library.items[0].rules[0].evidenceKey,normal.library.items[0].rules[0].evidenceKey)
 const plan=await call('source-ops-flow',{modId:'ExampleMod',operation:'preview',path:p.file,itemId:'i',ruleId:'r',libraryRevision:invalid.revision})
 assert.equal(plan.ok,false)
 await writeFile(source,resource.text)
 const undo=await out({undo:true})
 assert.ok((await out({undo:true,stamp:undo.stamp,confirm:true})).ok)
 assert.equal(await readFile(source,'utf8'),resource.text)
 assert.equal((await read()).catalog[0].invalid,false)
})

test('newly referenced resource is protected against deletion after undo preview',async()=>{
 const {project,out,create}=await setup('base')
 const p=await create()
 const undo=await out({undo:true})
 assert.ok(undo.ok)
 await writeFile(join(project,'Scripts/Card.cs'),'namespace Demo; class Card { public ManaDial? Value { get; set; } }')
 const result=await out({undo:true,stamp:undo.stamp,confirm:true})
 assert.equal(result.ok,false)
 assert.match(result.error.message,/引用此资源/)
 assert.equal(await readFile(join(project,p.file),'utf8'),p.text)
})
