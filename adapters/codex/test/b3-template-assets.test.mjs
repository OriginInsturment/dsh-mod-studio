import test from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {readFile,mkdir,writeFile} from 'node:fs/promises'
import {workflowFixture} from './fixtures.mjs'
import {writeRecord} from '../src/project-data.mjs'
import {structureTemplate,mergeStructure,inspectStructure} from '../src/structure-profile.mjs'
import {inferLayout} from '../src/template-profile.mjs'
test('B3-07-B categorized cards do not select a majority namespace',()=>{
 const files=Array.from({length:21},(_,i)=>({path:'Scripts/Cards/Common/C'+i+'.cs',declarations:[{className:'C',namespace:i<19?'LeiHeng.Cards':'LeiHeng.Scripts.Cards.Common'}]}))
 const data=inferLayout(files,'LeiHeng')
 assert.equal(data.value.modules.cards.ns,'')
 assert.deepEqual(data.notes[0].counts,{'LeiHeng.Cards':19,'LeiHeng.Scripts.Cards.Common':2})
 assert.equal(inspectStructure(files,{items:[]}).filter(x=>x[0]==='多处声明').length,2)
})
test('B3-07-C project-independent empty groups and fields, duplicate and missing parent checks',()=>{
 const lib={groups:[{name:'器具',id:'G',namespace:'Night.Gear',directory:'Scripts/Core',commonRule:'hidden'},{name:'长剑',id:'G1',parentId:'G'}],
 types:[{name:'装备',id:'I',fields:[{id:'f',kind:'是非',name:'开启',defaultValue:false},{id:'b',kind:'数字',name:'消耗',defaultValue:0,conditionId:'f',conditionValue:'否',mapping:{file:'hidden'}}]}],items:[{name:'hidden'}]}
 const profile=structureTemplate(lib,'Night',{groups:true,types:true})
 assert.doesNotMatch(JSON.stringify(profile),/hidden|Night/)
 const empty={groups:[],types:[],items:[]}
 const next=mergeStructure(empty,profile,'MyMod')
 assert.equal(next.groups[0].namespace,'MyMod.Gear')
 assert.equal(next.groups[0].id,next.groups[1].parentId)
 const [first,second]=next.types[0].fields
 assert.equal(first.defaultValue,false)
 assert.equal(second.defaultValue,'0')
 assert.equal(second.conditionId,first.id)
 assert.throws(()=>mergeStructure(next,profile,'MyMod'),/已存在/)
 profile.groups[1].parentId='deleted'
 assert.throws(()=>mergeStructure(empty,profile,'MyMod'),/父级/)
})
test('B3-08-A copy and rebind one design usage, restore without changing the shared image',async()=>{
 const {project,host}=await workflowFixture()
 const path='ExampleMod/images/gear.png',copy='ExampleMod/images/sword.png'
 const content='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
 await mkdir(join(project,'ExampleMod/images'),{recursive:true})
 await writeFile(join(project,path),Buffer.from(content,'base64'))
 const items=['长剑','长刀'].map((name,i)=>({id:'i'+i,name,kind:'器具'}))
 await writeRecord(project,'design','mechanism-library',{version:2,modId:'ExampleMod',library:{items}})
 const api=async(op,args)=>(await host.dispatch('b2-resource-'+op,{projectRoot:project,...args})).body
 for(const {id} of items)assert.ok((await api('bind',{revision:(await api('list')).revision,confirm:true,itemId:id,path,purpose:'图标'})).ok)
 const {revision,links}=await api('list')
 const input={revision,files:[{filename:'sword.png',content}],bindingId:links[0].id}
 const {stamp}=await api('preview',input)
 assert.ok(stamp)
 assert.equal((await api('import',{...input,stamp,confirm:true,bindingId:links[1].id})).ok,false)
 const result=await api('import',{...input,stamp,confirm:true})
 assert.ok(result.ok,JSON.stringify(result))
 const state=await api('list')
 assert.deepEqual(state.links.map(x=>x.path),[copy,path])
 const undo={revision:state.revision,batchId:state.undo.id,undo:true}
 assert.ok((await api('undo',{...undo,stamp:(await api('preview',undo)).stamp,confirm:true})).ok)
 await assert.rejects(readFile(join(project,copy)),{code:'ENOENT'})
 assert.deepEqual((await api('list')).links,links)
})
test('B3-08-C/D missing atlas pages, binary scenes and localization tokens',async()=>{
 const {project,host}=await workflowFixture()
 const data={'g.atlas':'lost.png\nsize: 1, 1','t.scn':'abc','ExampleMod/localization/zhs/cards.json':'{"key":"{Count}"}','ExampleMod/localization/en/cards.json':'{"key":"{Damage}"}'}
 for(const [file,content] of Object.entries(data)){
  await mkdir(join(project,file,'..'),{recursive:true})
  await writeFile(join(project,file),content)
 }
 const api=async(op,args)=>(await host.dispatch('b2-resource-'+op,{projectRoot:project,...args})).body
 const {revision}=await api('list')
 const inspect=async path=>(await api('detail',{path,revision})).notes.join('\n')
 assert.match(await inspect('g.atlas'),/缺少贴图.*lost.png/)
 assert.match(await inspect('t.scn'),/二进制/)
 assert.match(await inspect('ExampleMod/localization/zhs/cards.json'),/占位符不一致.*Count.*Damage/)
})
