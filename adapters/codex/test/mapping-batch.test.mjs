import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdir,writeFile,readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {workflowFixture} from './fixtures.mjs'
import {fingerprint} from '../src/entry-transaction.mjs'
import {jsonSlots,configFile} from '../src/shell/mapped-json.mjs'

test('mapping JSON paths are exact, duplicate keys are rejected',()=>{
 const path='/a~1b~0/0/c'
 assert.equal(jsonSlots('{"a/b~":[{"c":"x\\"y"}]}').get(path).before,'"x\\"y"')
 assert.throws(()=>jsonSlots('{"x":1,"\\u0078":2}'),/重复/)
 assert.equal(configFile('Scripts/Config/../file.json','ExampleMod'),false)
 assert.equal(configFile('ExampleMod/localization/zhs/cards.json','ExampleMod'),false)
})
test('mapping batch writes constants and typed JSON losslessly, guards revisions, reverses full group',async()=>{
 const {project,host}=await workflowFixture()
 const cs='Scripts/Sword.cs',config='Scripts/Config/design.json'
 const source='namespace ExampleMod;\r\npublic class Sword {\r\n    public const int Upkeep = 1;\r\n    public const bool Active = true;\r\n}\r\n'
 const json='\uFEFF{\r\n  "unchanged": 9999999999999999999999, "items":[{"active": true, "name":"old"}]\r\n}'
 await mkdir(join(project,'Scripts/Config'),{recursive:true})
 const write=(file,data)=>writeFile(join(project,file),data)
 const read=file=>readFile(join(project,file),'utf8')
 await write(cs,source)
 await write(config,json)
 const call=(action,extra={})=>host.dispatch(action,{projectRoot:project,...extra})
 const {body}=await call('mechanism-library-read')
 assert(body.files.includes(config))
 const code=member=>({file:cs,namespace:'ExampleMod',className:'Sword',member,fingerprint:fingerprint(source)})
 const cfg=(member,before)=>({file:config,member,before,fingerprint:fingerprint(json)})
 const fields=[['up','数字',code('Upkeep')],['on','是非',code('Active')],['enabled','是非',cfg('/items/0/active','true')],['name','文本',cfg('/items/0/name','"old"')]].map(([id,kind,mapping])=>({id,kind,name:id,mapping}))
 body.library.types.push({id:'t',name:'器具',fields})
 body.library.items.push({id:'i',name:'长剑',kind:'t',primaryGroupId:null,sharedGroupIds:[],groupIds:[],values:{up:0,on:false,enabled:'否',name:'a"b'},text:'设计',sources:[],rules:[]})
 const saved=await call('mechanism-library-save',{library:body.library,revision:body.revision})
 const picks=fields.map(f=>({itemId:'i',fieldId:f.id}))
 const batch=(extra={})=>call('source-ops-batch',{picks,libraryRevision:saved.body.revision,...extra})
 const preview=(await batch()).body
 assert.equal(preview.ok,true,JSON.stringify(preview))
 assert.equal(preview.count,2)
 assert.equal(preview.rows.length,4)
 assert.equal(await read(cs),source)
 const confirm={confirm:true,stamp:preview.stamp}
 assert.equal((await batch({...confirm,picks:picks.slice(1)})).status,409)
 assert.equal((await batch({picks:[picks[0],picks[0]]})).body.ok,false)
 await write(config,json+' ')
 assert.equal((await batch(confirm)).status,409)
 assert.equal(await read(cs),source)
 await write(config,json)
 const result=await batch(confirm)
 assert.equal(result.body.ok,true,JSON.stringify(result.body))
 assert.equal(await read(config),json.replace('true','false').replace('"old"','"a\\"b"'))
 assert.equal(await read(cs),source.replace(' = 1',' = 0').replace('true','false'))
 const undo=await batch({operation:'restore'})
 assert.equal(undo.body.files.length,2)
 const restore={operation:'restore',confirm:true,stamp:undo.body.stamp}
 const changed=await read(cs)
 await write(cs,changed+' ')
 assert.equal((await batch(restore)).status,409)
 await write(cs,changed)
 assert.equal((await batch(restore)).body.ok,true)
 assert.equal(await read(cs),source)
 assert.equal(await read(config),json)
 assert.equal((await batch(restore)).body.ok,false)
})
test('cross-host marker blocks other operations until original mapping journal recovers',async()=>{
 const {project,host,config}=await workflowFixture()
 const {writeRecord,readRecord}=await import('../src/project-data.mjs')
 const {createLocalData}=await import('../src/local-data.mjs')
 const {withWorkspaceLock}=await import('../src/review-store.mjs')
 const local=createLocalData(config.data,async()=>{})
 const id='simulated-interrupt',modId='ExampleMod'
 const file='Scripts/Sword.cs',before='class Sword {}',after='class Sword { int value; }'
 await writeFile(join(project,file),after)
 await writeRecord(project,'design','mapping-pending',{id})
 await assert.rejects(withWorkspaceLock(project,async()=>{}),/字段批次/)
 const restore=extra=>host.dispatch('source-ops-batch',{projectRoot:project,operation:'restore',...extra})
 assert.equal((await restore({})).body.ok,false)
 await local.sourceDraft.save(project,'mapping-batch:'+modId,{version:1,modId,root:project,history:[],
   pending:{id,identity:'mapping',changes:[{file,before,after}]}})
 const preview=(await restore({})).body
 assert.equal(preview.recovering,true,JSON.stringify(preview))
 const result=(await restore({confirm:true,stamp:preview.stamp})).body
 assert.equal(result.restored,true,JSON.stringify(result))
 assert.equal(await readFile(join(project,file),'utf8'),before)
 assert.equal(await readRecord(project,'design','mapping-pending'),null)
})
