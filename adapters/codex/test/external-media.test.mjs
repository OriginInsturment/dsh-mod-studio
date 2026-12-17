import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {workflowFixture} from './fixtures.mjs'
import {makeRows,existingReferences} from '../src/shell/import-queue.mjs'
import {categoryOf} from '../src/shell/media-model.mjs'
import {inspectGodot} from '../src/godot-media.mjs'
import {validFile} from '../src/shell/import-model.mjs'
import {createMediaTransfers} from '../src/resource-transfers.mjs'
const data=text=>Buffer.from(text).toString('base64')
const scene='[gd_scene format=3 uid="uid://ab123"]\n[node name="Root" type="Node2D"]\nmetadata/path = NodePath("/root/Music")\nmetadata/text = "hello.png"'
test('external copies retain legal song names and suffix collisions without replacing',()=>{
 const name='[01] 夜暗 · 暮色 – Live (ft. A&B).mp3'
 const rows=makeRows([name,name,'CON.wav','abc?.ogg'].map(name=>({name,size:512})),'music','M',[])
 assert.equal(rows[0].name,name)
 assert.equal(rows[1].name,name.slice(0,-4)+'_2.mp3')
 assert.equal(rows[2].name,'_CON.wav')
 assert.equal(rows[3].name,'abc_.ogg')
 for(const name of ['../a.wav','..\\a.wav','Z:/a.wav','CON .wav','NUL.mp3','.git','a\0.wav'])assert.equal(validFile(name),false,name)
 assert.equal(categoryOf({path:'M/audio/music/sfx/theme.wav'}),'music')
 assert.equal(categoryOf({path:'M/images/ui/icons/logo.png'}),'ui')
 assert.equal(categoryOf({path:'M/images/cards/effects/a.png'}),'cards')
 assert.deepEqual(inspectGodot('M/scenes/主.tscn',Buffer.from(scene)).dependencies,[])
 assert.equal(inspectGodot('M/scenes/主.tscn',Buffer.from(scene.replace(' uid=', '\nuid=').replace('ab123','a\\u0062123'))).uid,'uid://ab123')
})
test('text animations use the .tres loader and binary animations require Godot conversion',async()=>{
 const {host,project}=await workflowFixture()
 const call=async(op,args={})=>(await host.dispatch('b2-resource-'+op,{projectRoot:project,...args})).body
 const {revision}=await call('list')
 const name='夜幕.anim'
 const taken='ExampleMod/animations/夜幕.tres'
 const rows=makeRows([{name,size:50}],'scene','ExampleMod',[{path:taken}])
 assert.equal(rows[0].name,'夜幕_2.anim')
 assert.deepEqual(existingReferences(rows,[{file:'ExampleMod/scenes/Game.tscn',dependencies:[taken]}]),[taken])
 assert.deepEqual(existingReferences(rows,[{file:taken},{file:'ExampleMod/scenes/Game.tscn',dependencies:[taken]}]),[])
 const preview=text=>call('preview',{revision,files:[{filename:name,category:'scene',content:data(text)}]})
 const sample='[gd_resource type="Animation" format=3]\n[resource]\nlength = 0.5\n'
 const ok=await preview(sample)
 assert.equal(ok.impact[0].file,'ExampleMod/animations/夜幕.tres')
 assert.match((await preview('RSRC\0xx')).error.message,/二进制动画/)
 assert.equal((await preview(sample.replace('Animation','Gradient'))).ok,false)
})
test('transfers require exact chunks and same root and stop after discard',()=>{
 const send=createMediaTransfers(),ctx={root:'X',modId:'A'}
 const request={action:'b2-resource-transfer',size:393217,offset:0,content:Buffer.alloc(393216).toString('base64')}
 const {token,next}=send({...ctx,args:request})
 const last={...request,token,offset:next,content:'AA=='}
 assert.throws(()=>send({...ctx,root:'Y',args:last}))
 assert.throws(()=>send({...ctx,args:{...request,token}}))
 const args={action:'b2-resource-preview',files:[{token}]}
 assert.throws(()=>send({...ctx,args}))
 send({...ctx,args:last})
 send({...ctx,args})
 assert.equal(Buffer.from(args.files[0].content,'base64').length,393217)
 send({...ctx,args:{action:'b2-resource-discard',token}})
 assert.throws(()=>send({...ctx,args:last}))
})
test('Godot imports enforce trust, target scope, UID uniqueness and external references on undo',async()=>{
 const {host,project}=await workflowFixture()
 const call=async(op,args={})=>(await host.dispatch('b2-resource-'+op,{projectRoot:project,...args})).body
 const files=[{filename:'场景.tscn',content:data(scene),category:'scene'}]
 const args={files,externalCopy:true,revision:(await call('list')).revision}
 for(const subfolder of ['..','../scenes','C:/temp','x\\a','/foo','a//b','.godot'])assert.equal((await call('preview',{...args,files:[{...files[0],subfolder}]})).ok,false)
 const plan=await call('preview',args)
 assert.ok(plan.ok,JSON.stringify(plan.error))
 const approved={...args,confirm:true,stamp:plan.stamp}
 assert.equal((await call('import',approved)).ok,false)
 const saved=await call('import',{...approved,trustedSource:true})
 assert.ok(saved.ok,JSON.stringify(saved.error))
 assert.equal(await readFile(join(project,saved.file),'utf8'),scene)
 const other=await call('preview',{revision:(await call('list')).revision,files:[{...files[0],filename:'another.tscn'}]})
 assert.match(other.error.message,/UID/)
 for(const ref of ['uid://ab123','res://ExampleMod/scenes/\\u573a\\u666f.tscn']){
   await writeFile(join(project,'other.tscn'),'[gd_scene format=3]\n[node name="Link" type="Node"]\nmetadata/ref = "'+ref+'"')
   const {revision,undo}=await call('list')
   const check=await call('preview',{revision,undo:true,batchId:undo.id})
   assert.equal(check.ok,false)
   assert.match(check.error.message,/引用/)
 }
})
