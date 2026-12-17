import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdir,writeFile,readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {workflowFixture} from './fixtures.mjs'
import {portable,instantiate,inferLayout} from '../src/template-profile.mjs'
import {layoutDefaults} from '../src/project-layout.mjs'
import {writeRecord} from '../src/project-data.mjs'
import {linkedPlan} from '../src/shell/studio-plans.mjs'

test('B2 portable templates omit project names and detect mixed locations',async()=>{
 const layout=layoutDefaults('classified')
 layout.modules.cards.ns='NightMod.Cards'
 const profile=portable(layout,'NightMod')
 assert(!JSON.stringify(profile).includes('NightMod'))
 assert.equal(instantiate(profile,'Other').modules.cards.ns,'Other.Cards')
 assert.throws(()=>instantiate({...profile,version:4},'Other'))
 const {notes}=inferLayout(['A','B'].map((c,i)=>({path:'Scripts/Cards/Common/'+c+'.cs',declarations:[{namespace:i?'Mod.Cards':'Mod.Cards.Common'}]})),'Mod')
 assert.equal(notes.length,1)
 const {host,project}=await workflowFixture()
 const call=async(action,extra)=>host.dispatch('b2-template-'+action,{projectRoot:project,...extra})
 const {body}=await call('list')
 const data={name:'个人模板',template:profile,revision:body.revision}
 const saved=await call('save',data)
 assert.equal(saved.body.list[0].name,data.name)
 assert.equal((await call('save',data)).status,409)
 assert.equal((await call('remove',{name:data.name,id:saved.body.list[0].id,revision:saved.body.revision,confirm:true})).body.list.length,0)
})
test('B2 multi-file planning traverses dependencies without including unrelated peers',()=>{
 const items=['a','b','c','d'].map(id=>({id,rules:[{file:id+'.cs'}]}))
 const edges=[['a','b'],['a','c'],['b','c'],['c','a']].map(([from,to])=>({from,to,kind:'依赖'}))
 const {stages,cycles}=linkedPlan({items,edges},'a')
 assert.deepEqual(stages.map(x=>x.x.id),['c','b','a'])
 assert.equal(cycles.size,1)
})
test('B2 asset preview, bind, duplicate, external change and no overwrite',async()=>{
 const {project,host}=await workflowFixture('base',true)
 const call=async(op,extra={})=>host.dispatch('b2-resource-'+op,{projectRoot:project,...extra})
 const content='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
 const {body}=await call('list')
 const input={filename:'demo.png',content,confirm:true,revision:body.revision}
 assert.equal((await call('import',{...input,filename:'../demo.png'})).body.ok,false)
 const a=await call('import',input)
 assert.equal(a.body.file,'ExampleMod/images/demo.png',JSON.stringify(a.body))
 await writeFile(join(project,'ExampleMod/images/b.png'),Buffer.from(content,'base64'))
 await writeFile(join(project,'Scripts','Test.cs'),'// demo.png')
 await writeRecord(project,'design','mechanism-library',{version:2,modId:'ExampleMod',library:{items:[{id:'id1',name:'例',kind:'器具'}]}})
 const result=(await call('list')).body
 assert.equal(result.files.filter(x=>x.duplicate).length,2)
 assert.equal(result.files[0].width,1)
 const path=a.body.file,revision=result.revision
 assert.equal((await call('import',{...input,revision})).body.ok,false)
 const detail=(await call('detail',{path,revision})).body
 assert(detail.preview.startsWith('data:image/png'))
 assert.equal(detail.uses[0].file,'Scripts/Test.cs')
 const binding={path,itemId:'id1',purpose:'图标',confirm:true,revision}
 assert((await call('bind',binding)).body.saved)
 assert.equal((await call('bind',binding)).status,409)
 const before=(await call('list')).body
 await writeFile(join(project,path),'changed')
 assert.equal((await call('bind',{...binding,revision:before.revision})).status,409)
 assert.equal(await readFile(join(project,path),'utf8'),'changed')
})
test('constant edit requires exact preview, writes zero, no repeated confirmation, reversible',async()=>{
 const {project,host}=await workflowFixture()
 const file='Scripts/Sword.cs'
 const source='namespace ExampleMod;\r\npublic class Sword {\r\n    public const int Upkeep = 1;\r\n}\r\n'
 await writeFile(join(project,file),source)
 const call=async(action,extra={})=>host.dispatch(action,{projectRoot:project,...extra})
 const {body}=await call('mechanism-library-read')
 const {fingerprint}=await import('../src/entry-transaction.mjs')
 const mapping={file,namespace:'ExampleMod',className:'Sword',member:'Upkeep',fingerprint:fingerprint(source)}
 body.library.types.push({id:'t',name:'器具',fields:[{id:'f',kind:'数字',name:'维持',mapping}]})
 body.library.items.push({id:'i',name:'长剑',kind:'t',primaryGroupId:null,sharedGroupIds:[],groupIds:[],values:{f:0},text:'设计',sources:[],rules:[]})
 const saved=await call('mechanism-library-save',{library:body.library,revision:body.revision})
 assert.equal(saved.body.ok,true,JSON.stringify(saved.body.error))
 const data={itemId:'i',fieldId:'f',path:file,libraryRevision:saved.body.revision}
 const preview=(await call('source-ops-constant',data)).body
 assert.equal(preview.ok,true,JSON.stringify(preview.error))
 assert.equal(await readFile(join(project,file),'utf8'),source)
 assert.match(preview.after,/ = 0;/)
 const args={...data,confirm:true,stamp:preview.stamp,after:preview.after}
 assert.equal((await call('source-ops-constant',{...args,after:'other'})).status,409)
 const result=await call('source-ops-constant',args)
 assert.equal(result.body.ok,true,JSON.stringify(result.body.error))
 assert.equal(await readFile(join(project,file),'utf8'),source.replace(' = 1',' = 0'))
 assert.equal((await call('source-ops-constant',args)).body.ok,false)
 const state=(await call('source-ops-read',{path:file})).body
 await call('source-ops-undo',{path:file,stamp:state.stamp,revision:state.revision,confirm:true})
 assert.equal(await readFile(join(project,file),'utf8'),source)
})
test('new Scripts folders scoped and revision checked',async()=>{
 const {project,host}=await workflowFixture()
 const {body}=await host.dispatch('b2-folders',{projectRoot:project})
 const make=name=>host.dispatch('b2-new-folder',{projectRoot:project,name,parent:'Scripts',revision:body.revision,confirm:true})
 assert.equal((await make('../escape')).body.ok,false)
 assert.ok((await make('GameRules')).body.dirs.includes('Scripts/GameRules'))
 assert.equal((await make('Other')).status,409)
})
