import test from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {writeFile,readFile,mkdir} from 'node:fs/promises'
import {workflowFixture} from './fixtures.mjs'
import {writeRecord,readRecord} from '../src/project-data.mjs'
import {transactions} from '../src/entry-transaction.mjs'
async function fixture(){
 const {host,project}=await workflowFixture('base',true)
 const put=(f,s)=>writeFile(join(project,f),s)
 const read=f=>readFile(join(project,f),'utf8')
 const call=async(op,body={})=>(await host.dispatch('source-ops-'+op,{projectRoot:project,...body})).body
 const path='Scripts/Equipment.cs',destination='Scripts/Core/Equipment.cs'
 const args={path,destination,namespace:'Night.Core'}
 await mkdir(join(project,'Scripts/Core'))
 await put(path,'\uFEFFnamespace Night.Old; public partial class Equipment { }\r\n')
 await put('Scripts/Other.cs','namespace Night.Old; public partial class Equipment { public int Value; }')
 await put('Scripts/Use.cs','using Night.Old; class Use { Equipment e; Night.Old.Equipment b; }')
 await put(path+'.uid','uid://xyz\n')
 await put('Night.tscn','[ext_resource path="res://'+path+'"]')
 await writeRecord(project,'design','mechanism-library',{version:2,modId:'ExampleMod',library:{types:[{archived:[{mapping:{file:'Scripts/Other.cs',namespace:'Night.Old'}}]}],items:[{rules:[{file:path}]}]}})
 return {project,args,call,read,put,path,destination}
}
test('02 Night: namespace + move, partial, UID, scene, mechanism, stale and undo',async()=>{
 const {args,call,read,put,path,destination,project}=await fixture()
 const p=await call('refactor',args)
 assert.equal(p.ok,true,JSON.stringify(p.error))
 const apply={...args,confirm:true,preview:p.stamp}
 const use=await read('Scripts/Use.cs')
 await put('Scripts/Use.cs',use+' // updated')
 assert.equal((await call('refactor',apply)).ok,false)
 await put('Scripts/Use.cs',use)
 const saved=await call('refactor',apply)
 assert.equal(saved.ok,true,JSON.stringify(saved.error))
 await assert.rejects(read(path))
 assert.equal(await read(destination),'\uFEFFnamespace Night.Core; public partial class Equipment { }\r\n')
 assert.match(await read('Scripts/Other.cs'),/Night.Core/)
 assert.equal(await read('Scripts/Use.cs'),use.replaceAll('Night.Old','Night.Core'))
 assert.equal(await read(destination+'.uid'),'uid://xyz\n')
 assert.ok((await read('Night.tscn')).includes(destination))
 assert.equal((await readRecord(project,'design','mechanism-library')).library.items[0].rules[0].file,destination)
 assert.equal((await readRecord(project,'design','mechanism-library')).library.types[0].archived[0].mapping.namespace,'Night.Core')
 const {stamp}=await call('refactor-status')
 const undo=await call('revert',{confirm:true,stamp})
 assert.equal(undo.ok,true,JSON.stringify(undo.error))
 assert.match(await read(path),/Night.Old/)
 assert.equal(await read(path+'.uid'),'uid://xyz\n')
 assert.equal(await read('Scripts/Use.cs'),use)
 await assert.rejects(read(destination))
})
test('02 move only, namespace only, conflicts and incomplete transaction',async()=>{
 const {args,call,read,put,path,destination,project}=await fixture()
 const preview=await call('refactor',{...args,namespace:'Night.Old'})
 assert.ok(preview.ok,JSON.stringify(preview.error))
 assert.ok(!preview.changes.some(c=>c.file==='Scripts/Use.cs'))
 assert.ok((await call('refactor',{...args,destination:path})).ok)
 let store
 const tx=transactions({get:async()=>store,save:async(_,v)=>{store=v}},async i=>{if(i===1)throw Error('interrupt')})
 await assert.rejects(tx.commit(await tx.status(project,'ExampleMod'),'refactor',preview.changes,null),/interrupt/)
 await assert.rejects(read(destination))
 assert.match(await read(path),/Night.Old/)
 await put(destination,'//occupied')
 assert.equal((await call('refactor',args)).ok,false)
})

test('02 global alias and Godot source with paths only',async()=>{
 const {call,args,put,path}=await fixture()
 await put('Scripts/Use.cs','using Gear = global::Night.Old.Equipment; class Use { Gear item; }')
 const p=await call('refactor',args)
 assert.equal(p.ok,true,JSON.stringify(p.error))
 assert.match(p.changes.find(x=>x.file==='Scripts/Use.cs').after,/global::Night.Core.Equipment/)
 await put('Scripts/Use.cs','class Use : Godot.Node { }')
 assert.ok((await call('refactor',{...args,namespace:'Night.Old'})).ok)
 assert.equal((await call('refactor',args)).ok,false)
})
