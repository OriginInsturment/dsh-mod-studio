import test from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {workflowFixture} from './fixtures.mjs'
import {fingerprint} from '../src/entry-transaction.mjs'
import {writeRecord} from '../src/project-data.mjs'

async function fixture(){
 const {project,host}=await workflowFixture('base',true)
 const file=join(project,'Scripts','StudioSoundEvents.cs')
 const path='ExampleMod/audio/夜暗.wav',audio=join(project,path)
 const bytes=Buffer.alloc(16044)
 bytes.write('RIFF');bytes.writeUInt32LE(bytes.length-8,4);bytes.write('WAVEfmt ',8)
 bytes.writeUInt32LE(16,16);bytes.writeUInt16LE(1,20);bytes.writeUInt16LE(1,22)
 bytes.writeUInt32LE(8000,24);bytes.writeUInt32LE(16000,28)
 bytes.writeUInt16LE(2,32);bytes.writeUInt16LE(16,34)
 bytes.write('data',36);bytes.writeUInt32LE(bytes.length-44,40)
 await mkdir(join(project,'ExampleMod/audio'),{recursive:true})
 await writeFile(audio,bytes)
 const scene={path,digest:fingerprint(bytes),kind:'music',target:'战斗',itemId:'',loop:true,start:0.1,end:0.8,volume:75}
 const hit={...scene,kind:'sfx',itemId:'nova',target:'命中"\u2028！',loop:false,start:0,end:null,volume:35}
 const save=cues=>writeRecord(project,'design','sound-cues',{version:1,modId:'ExampleMod',cues})
 await save([scene,hit])
 await writeRecord(project,'design','mechanism-library',{version:2,modId:'ExampleMod',library:{items:[{id:'nova'}]}})
 const call=async(args={})=>(await host.dispatch('b2-sound-output',{projectRoot:project,...args})).body
 const run=async(undo=false)=>{
  const plan=await call({undo})
  assert.ok(plan.stamp,JSON.stringify(plan.error))
  const result=await call({undo,stamp:plan.stamp,confirm:true})
  assert.ok(result.ok,JSON.stringify(result.error))
  return plan
 }
 return {call,run,file,save,scene,hit,audio,project}
}
test('sound output creates a Godot helper, updates, undoes, and can regenerate after undo',async()=>{
 const {run,call,file,save,scene}=await fixture()
 const plan=await run()
 assert.equal(plan.count,2)
 assert.match(plan.text,/res:\/\/ExampleMod\/audio\/夜暗.wav/)
 assert.match(plan.text,/命中\\"\x5cu2028/)
 assert.match(plan.text,/tree.ProcessFrame -= CheckEnd/)
 assert.equal(await readFile(file,'utf8'),plan.text)
 assert.equal((await call()).unchanged,true)
 await save([scene])
 assert.equal((await run()).before,plan.text)
 assert.equal((await run(true)).text,plan.text)
 assert.equal(await readFile(file,'utf8'),plan.text)
 await save([])
 assert.equal((await run()).count,0)
 await writeFile(file,plan.text+'// manual')
 assert.equal((await call()).ok,false)
 assert.equal((await call({undo:true})).ok,false)
 assert.equal(await readFile(file,'utf8'),plan.text+'// manual')
})
test('sound output refuses stale designs, external edits, missing items and changed audio',async()=>{
 const {call,run,file,save,scene,audio}=await fixture()
 const {stamp}=await call()
 assert.ok(stamp)
 await save([scene])
 assert.equal((await call({confirm:true,stamp})).ok,false)
 const {text}=await run()
 await run(true)
 await assert.rejects(readFile(file),{code:'ENOENT'})
 await save([{...scene,itemId:'deleted'}])
 assert.equal((await call()).ok,false)
 await save([scene])
 const preview=await call()
 await writeFile(audio,'changed')
 assert.equal((await call({confirm:true,stamp:preview.stamp})).ok,false)
 await assert.rejects(readFile(file),{code:'ENOENT'})
 await writeFile(file,text)
 assert.equal((await call()).ok,false)
})
