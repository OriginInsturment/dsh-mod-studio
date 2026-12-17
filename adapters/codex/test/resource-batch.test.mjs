import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdir,readFile,writeFile,realpath} from 'node:fs/promises'
import {join} from 'node:path'
import {workflowFixture} from './fixtures.mjs'
import {resources} from '../src/resource-index.mjs'
import {projectReads} from '../src/project-reads.mjs'

const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64')
import {crc32} from 'node:zlib'
const label=Buffer.from('00000004744558746100623200000000','hex')
label.writeUInt32BE(crc32(label.subarray(4,12)),12)
const content=Buffer.concat([png.subarray(0,-12),label,png.subarray(-12)]).toString('base64')
const files=['a.png','b.png'].map(filename=>({filename,content}))
async function setup(){
 const {host,project}=await workflowFixture('base',true)
 const images=join(project,'ExampleMod','images')
 await mkdir(images,{recursive:true})
 const a=join(images,'a.png'),b=join(images,'b.png')
 await writeFile(a,png)
 const call=async(op,extra={})=>host.dispatch('b2-resource-'+op,{projectRoot:project,...extra})
 return {call,project,a,b,revision:(await call('list')).body.revision}
}
test('batch replace and create require matching preview, explicit replace and one-use undo',async()=>{
 const {call,a,b,revision}=await setup()
 const {body}=await call('preview',{revision,files})
 assert.equal(body.impact.length,2)
 assert.ok(body.impact[0].duplicate)
 const submit={confirm:true,revision,stamp:body.stamp,files}
 assert.equal((await call('import',submit)).body.ok,false)
 assert.deepEqual(await readFile(a),png)
 assert.equal((await call('import',{...submit,replace:true})).body.count,2)
 assert.equal((await readFile(a)).toString('base64'),content)
 const data=(await call('list')).body
 const undo={undo:true,revision:data.revision,batchId:data.undo.id}
 const {body:preview}=await call('preview',undo)
 const confirm={...undo,confirm:true,stamp:preview.stamp}
 assert.equal((await call('undo',confirm)).body.count,2)
 assert.deepEqual(await readFile(a),png)
 await assert.rejects(readFile(b),{code:'ENOENT'})
 assert.equal((await call('undo',confirm)).status,409)
})
test('reference change invalidates replacement, later edits block undo',async()=>{
 const {call,project,a,b,revision}=await setup()
 const {body}=await call('preview',{revision,files})
 await writeFile(join(project,'Scripts','Test.cs'),'// a.png')
 const submit={revision,files,replace:true,confirm:true,stamp:body.stamp}
 assert.equal((await call('import',submit)).status,409)
 assert.deepEqual(await readFile(a),png)
 const preview=(await call('preview',{revision,files})).body
 assert.equal(preview.impact[0].uses[0].file,'Scripts/Test.cs')
 assert.equal((await call('import',{...submit,stamp:preview.stamp})).body.count,2)
 await writeFile(b,'external')
 const data=(await call('list')).body
 assert.equal((await call('preview',{undo:true,revision:data.revision,batchId:data.undo.id})).status,409)
 assert.equal(await readFile(b,'utf8'),'external')
})
test('duplicate aliases, traversal, wrong extension and generated assets are rejected',async()=>{
 const {call,project,revision}=await setup()
 for(const batch of [[{filename:'a.png',content:png.subarray(0,8).toString('base64')}],[...files,{...files[0],filename:'A.png'}],[{...files[0],target:'ExampleMod/images/../a.png'}],[{filename:'bad.jpg',content}]]){
  assert.equal((await call('preview',{revision,files:batch})).body.ok,false)
 }
 await mkdir(join(project,'.modstudio'),{recursive:true})
 await writeFile(join(project,'.modstudio','manifest.json'),JSON.stringify({files:{'ExampleMod/images/A.png':'owned'},localization:{}}))
 assert.equal((await call('preview',{revision,files})).body.ok,false)
})
test('interruption before second file restores first and releases shared marker',async()=>{
 const {project:root,a,b}=await setup()
 let value=null
 const local={projectOps:{get:async()=>value,save:async(_,__,next)=>{value=next}}}
 const reads=projectReads(root,p=>realpath(p))
 const guard=async()=>{if((await readFile(a)).toString('base64')===content)throw Error('interrupted')}
 const call=(op,args)=>resources({root,local,modId:'ExampleMod',reads,guard,args:{action:'b2-resource-'+op,...args}})
 const {revision}=await call('list')
 const {stamp}=await call('preview',{revision,files})
 await assert.rejects(call('import',{confirm:true,replace:true,revision,files,stamp}),/interrupted/)
 assert.deepEqual(await readFile(a),png)
 await assert.rejects(readFile(b),{code:'ENOENT'})
 assert.equal((await call('list')).undo,null)
})
test('interrupted undo blocks foreign host and can resume on the original one',async()=>{
 const {project:root,a,b,call:foreign}=await setup()
 let value=null,interrupt=false
 const local={projectOps:{get:async()=>value,save:async(_,__,next)=>{value=next}}}
 const reads=projectReads(root,p=>realpath(p))
 const guard=async()=>{if(interrupt&&(await readFile(a)).equals(png))throw Error('interrupted')}
 const call=(op,args)=>resources({root,local,modId:'ExampleMod',reads,guard,args:{action:'b2-resource-'+op,...args}})
 const {revision}=await call('list')
 const {stamp}=await call('preview',{revision,files})
 await call('import',{confirm:true,replace:true,revision,files,stamp})
 const undo=async()=>{
  const state=await call('list')
  const payload={revision:state.revision,undo:true,batchId:state.undo.id}
  const preview=await call('preview',payload)
  return call('undo',{...payload,stamp:preview.stamp,confirm:true})
 }
 interrupt=true
 await assert.rejects(undo(),/interrupted/)
 assert.equal((await foreign('list')).body.blocked,true)
 interrupt=false
 assert.equal((await undo()).count,1)
 assert.deepEqual(await readFile(a),png)
 await assert.rejects(readFile(b),{code:'ENOENT'})
 assert.equal((await foreign('list')).body.blocked,false)
})

test('empty JPEG scan and WebP header without image payload cannot replace files',async()=>{
 const {imageType}=await import('../src/resource-batch.mjs')
 const empty=Buffer.alloc(26)
 empty.write('RIFF');empty.writeUInt32LE(18,4);empty.write('WEBPVP8X',8);empty.writeUInt32LE(6,16)
 assert.equal(imageType(empty),undefined)
 const scan=Buffer.alloc(40)
 scan.write('ffd8ffda',0,'hex');scan.write('ffd9',38,'hex')
 assert.equal(imageType(scan),undefined)
})
