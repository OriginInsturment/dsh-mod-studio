import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdir,writeFile,readFile,stat} from 'node:fs/promises'
import {join} from 'node:path'
import {workflowFixture} from './fixtures.mjs'
import {directoryTree,writableFolder} from '../src/shell/media-folders.mjs'
import {folderChoice} from '../src/shell/import-model.mjs'
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64')
async function fixture(){
 const {project,host}=await workflowFixture()
 const call=async(op,args={})=>(await host.dispatch('b2-resource-'+op,{projectRoot:project,...args})).body
 const act=async(args,revision)=>call('organize',{revision:revision??(await call('list')).revision,confirm:true,...args})
 return {project,call,act}
}
test('real folders are scoped to media roots and addressable before importing',async()=>{
 const {project,call,act}=await fixture()
 const base='ExampleMod/images'
 const {revision}=await call('list')
 for(const extra of [{parent:'../escape'},{parent:'Scripts'},{parent:'ExampleMod/../images'},{name:'..'},{name:'bad/path'},{name:'CON'},{name:'A.'},{confirm:false}]){
  assert.equal((await act({op:'folder',name:'ui',parent:base,...extra},revision)).ok,false)
 }
 const {folder}=await act({op:'folder',name:'ui',parent:base},revision)
 assert.equal(folder,base+'/ui')
 assert.equal((await act({op:'folder',name:'icons',parent:base},revision)).ok,false)
 const path=folder+'/energy_counter'
 assert.ok((await act({op:'folder',parent:folder,name:'energy_counter'})).ok)
 assert.ok((await stat(join(project,path))).isDirectory())
 assert.ok(directoryTree(await call('list'),'ExampleMod').has(path))
 assert.ok(writableFolder('ExampleMod',path))
 const deep=base+'/floor'.repeat(10)
 assert.ok(writableFolder('ExampleMod',deep))
 assert.equal(folderChoice('x.png',deep,'ExampleMod','all').subfolder,Array(10).fill('floor').join('/'))
 assert.equal(writableFolder('ExampleMod',deep+'/next'),false)
 assert.deepEqual(folderChoice('outer.png',path,'ExampleMod','all'),{category:'ui',subfolder:'energy_counter'})
 assert.deepEqual(folderChoice('a.wav',path,'ExampleMod','all'),{category:'music',subfolder:''})
})
test('collections store multiple memberships without moving originals, protect stale edits',async()=>{
 const {project,call,act}=await fixture()
 const path='ExampleMod/images/big_energy.png'
 await mkdir(join(project,'ExampleMod/images'),{recursive:true})
 await writeFile(join(project,path),png)
 const {groupId:id}=await act({op:'create',name:'能量'})
 const {revision}=await call('list')
 assert.equal((await act({op:'create',name:'能量'})).ok,false)
 assert.equal((await act({op:'add',id,paths:['other.png']})).ok,false)
 assert.ok((await act({op:'add',id,paths:[path]})).ok)
 assert.equal((await act({op:'delete',id},revision)).ok,false)
 const {groupId:next}=await act({op:'create',name:'费用'})
 await act({op:'add',id:next,paths:[path]})
 assert.ok((await act({op:'rename',id:next,name:'费用大图'})).ok)
 assert.deepEqual((await call('list')).groups.map(x=>x.paths),[[path],[path]])
 assert.ok((await act({op:'remove',id,paths:[path]})).ok)
 assert.ok((await act({op:'delete',id})).ok)
 assert.deepEqual((await call('list')).groups,[{id:next,name:'费用大图',paths:[path]}])
 assert.ok((await readFile(join(project,path))).equals(png))
})
