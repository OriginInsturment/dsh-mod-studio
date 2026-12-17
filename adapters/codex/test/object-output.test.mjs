import test from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {readFile,writeFile} from 'node:fs/promises'
import {workflowFixture} from './fixtures.mjs'
async function setup(mode='独立类'){
 const {host,project}=await workflowFixture('base',true)
 const call=async(action,args={})=>(await host.dispatch(action,{projectRoot:project,...args})).body
 const read=()=>call('mechanism-library-read')
 const save=data=>call('mechanism-library-save',{revision:data.revision,library:data.library})
 const out=args=>call('b2-object-output',args)
 const initial=await read()
 const {groups,items,types}=initial.library
 groups.push({id:'p',name:'器具',directory:'Scripts/Core/Gear'},{id:'g',parentId:'p',name:'持位',namespace:'Night.Gear'})
 types.push({name:'器具数据',id:'type',generation:{mode,base:'Demo.Base'},fields:[{id:'up',name:'维持',outputName:'Upkeep',kind:'整数'},{id:'active',name:'Active',kind:'是非'}]})
 items.push({id:'i',kind:'type',name:'长剑',text:'器具',output:{name:'LongSword'},values:{up:0,active:false},groupIds:['g'],sources:[],rules:[]})
 const saved=await save(initial)
 assert.ok(saved.ok,JSON.stringify(saved))
 const preview=async()=>out({itemId:'i',libraryRevision:(await read()).revision})
 const apply=async p=>out({itemId:'i',libraryRevision:(await read()).revision,confirm:true,stamp:p.stamp})
 return {out,project,read,save,preview,apply}
}
test('B3-04 inherited output, manual edit preservation, stale, update and undo',async()=>{
 const {out,project,read,save,preview,apply}=await setup()
 const p=await preview()
 assert.ok(p.ok,JSON.stringify(p.error))
 assert.equal(p.file,'Scripts/Core/Gear/LongSword.cs')
 assert.match(p.text,/namespace Night.Gear;/)
 assert.match(p.text,/const int Upkeep = 0;/)
 assert.match(p.text,/const bool Active = false;/)
 const target=join(project,p.file)
 await assert.rejects(readFile(target))
 const a=await apply(p)
 assert.ok(a.ok,JSON.stringify(a.error))
 assert.equal(await readFile(target,'utf8'),p.text)
 assert.equal((await apply(p)).ok,false)
 const x=await read()
 x.library.groups[0].directory='Scripts/Other'
 x.library.items[0].values.up=2
 assert.ok((await save(x)).ok)
 const next=await preview()
 assert.equal(next.file,p.file)
 assert.ok((await apply(next)).ok)
 const undo=await out({undo:true})
 assert.ok((await out({undo:true,confirm:true,stamp:undo.stamp})).ok)
 assert.equal(await readFile(target,'utf8'),p.text)
 await writeFile(target,p.text+'// author')
 assert.equal((await preview()).ok,false)
})
test('B3-04 JSON generate and reverse create, malformed names refused',async()=>{
 const {out,project,read,save,preview,apply}=await setup('配置数据')
 const p=await preview()
 assert.ok(p.ok,JSON.stringify(p.error))
 assert.deepEqual(JSON.parse(p.text),{Upkeep:0,Active:false})
 assert.ok((await apply(p)).ok)
 const undo=await out({undo:true})
 assert.ok((await out({undo:true,confirm:true,stamp:undo.stamp})).ok)
 await assert.rejects(readFile(join(project,p.file)))
 const x=await read()
 x.library.items[0].output.name='../Outside'
 assert.ok((await save(x)).ok)
 assert.equal((await preview()).ok,false)
})
test('B3-04 base requires resolved and compilable local declaration',async()=>{
 const {project,preview}=await setup('继承公共基类')
 assert.equal((await preview()).ok,false)
 await writeFile(join(project,'Scripts/Base.cs'),'namespace Demo; public class Base {}')
 const p=await preview()
 assert.ok(p.ok,JSON.stringify(p.error))
 assert.match(p.text,/global::Demo.Base/)
})

test('B3-04 project RootNamespace fallback independent from folder',async()=>{
 const {read,save,preview}=await setup()
 const data=await read()
 delete data.library.groups[1].namespace
 assert.ok((await save(data)).ok)
 const plan=await preview()
 assert.equal(plan.namespace,'ExampleMod.Scripts.Mechanisms',JSON.stringify(plan.error))
})
