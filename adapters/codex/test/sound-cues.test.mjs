import test from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {writeFile,readFile,unlink} from 'node:fs/promises'
import {workflowFixture} from './fixtures.mjs'
import {writeRecord,readRecord} from '../src/project-data.mjs'
import {audioType} from '../src/resource-audio.mjs'
import {soundCueRefs} from '../src/sound-cues.mjs'

function clip(){
 const b=Buffer.alloc(16044)
 b.write('RIFF');b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8)
 b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22)
 b.writeUInt32LE(8000,24);b.writeUInt32LE(16000,28)
 b.writeUInt16LE(2,32);b.writeUInt16LE(16,34)
 b.write('data',36);b.writeUInt32LE(b.length-44,40)
 return b
}
const modId='ExampleMod'
const path='ExampleMod/audio/music/夜暗.wav'
async function setup(){
 const {project,host}=await workflowFixture('base',true)
 const call=async(op,args={})=>(await host.dispatch('b2-'+op,{projectRoot:project,...args})).body
 const {revision}=await call('resource-list')
 const files=[{filename:'夜暗.wav',content:clip().toString('base64')}]
 const {stamp}=await call('resource-preview',{files,revision})
 assert.equal((await call('resource-import',{files,revision,stamp,confirm:true})).ok,true)
 const resources=await call('resource-list')
 const digest=resources.files.find(f=>f.path===path).digest
 const cue={path,digest,kind:'music',itemId:'',target:'战斗',volume:52,loop:true,start:0.1,end:0.8}
 const save=async(cue,remove=false)=>{
  const {revision}=await call('cues-list')
  const args={cue,remove,revision}
  const preview=await call('cues-save',args)
  assert.ok(preview.stamp,JSON.stringify(preview.error))
  const result=await call('cues-save',{...args,stamp:preview.stamp,confirm:true})
  assert.ok(result.saved,JSON.stringify(result.error))
  return result
 }
 return {project,call,cue,save,resources}
}
test('scene and item cues persist in the project, block undo and allow unbinding missing assets',async()=>{
 const {project,call,cue,save}=await setup()
 await writeRecord(project,'design','mechanism-library',{version:2,modId,library:{items:[{id:'nova',kind:'卡牌',name:'Nova'}]}})
 assert.deepEqual((await save(cue)).cues,[cue])
 const effect={...cue,itemId:'nova',target:'打出',kind:'sfx',loop:false,start:0,end:null,volume:0}
 assert.deepEqual((await save(effect)).cues,[effect,cue])
 const updated={...cue,end:null,volume:65}
 await save(updated)
 assert.deepEqual((await call('cues-list')).cues,[updated,effect])
 assert.deepEqual((await readRecord(project,'design','sound-cues')).cues,[updated,effect])
 assert.deepEqual(await readFile(join(project,path)),clip())
 assert.equal((await soundCueRefs(project,modId)).length,2)
 const {revision,undo}=await call('resource-list')
 const args={revision,undo:true,batchId:undo.id}
 assert.equal((await call('resource-preview',args)).ok,false)
 assert.equal((await call('resource-detail',{path,revision})).uses.filter(x=>x.cue).length,2)
 await unlink(join(project,path))
 assert.equal((await call('resource-list')).files.find(x=>x.path===path).missing,true)
 await save(effect,true)
 assert.deepEqual((await save(updated,true)).cues,[])
 assert.ok(!(await call('resource-list')).files.some(x=>x.path===path))
})
test('cue preview rejects changed inputs, changed audio and pending resource operations',async()=>{
 const {call,project,cue,save}=await setup()
 const {revision}=await call('cues-list')
 const preview=await call('cues-save',{revision,cue})
 assert.ok(preview.stamp)
 assert.equal(await readRecord(project,'design','sound-cues'),null)
 const submit={revision,cue,confirm:true,stamp:preview.stamp}
 assert.equal((await call('cues-save',{...submit,cue:{...cue,volume:53}})).ok,false)
 assert.equal((await call('cues-save',{...submit,stamp:null})).ok,false)
 await writeRecord(project,'records','resource-pending',{id:'pending'})
 assert.equal((await call('cues-save',submit)).ok,false)
 await writeRecord(project,'records','resource-pending',null)
 const changed=clip();changed[60]=1
 await writeFile(join(project,path),changed)
 assert.equal((await call('cues-save',submit)).ok,false)
 await writeFile(join(project,path),clip())
 await save({...cue,volume:90})
 assert.equal((await call('cues-save',submit)).ok,false)
 assert.equal((await call('cues-list')).cues[0].volume,90)
})
test('audio cue ranges, identities, paths, target, format and record boundary checks',async()=>{
 const {project,call,cue}=await setup()
 const {revision}=await call('cues-list')
 for(const invalid of [{volume:101},{volume:-1},{volume:'1'},{volume:0.1},{loop:1},{loop:false},{start:-1},
  {start:0.8},{start:1,end:null},{end:1.05},{end:'0.3'},{target:''},{target:'x\nx'},{itemId:'unknown'},
  {kind:'other'},{path:'../夜暗.wav'},{path:'.modstudio/夜暗.wav'},{digest:'0'.repeat(64)}]){
  assert.equal((await call('cues-save',{revision,cue:{...cue,...invalid}})).ok,false,JSON.stringify(invalid))
 }
 const invalid={version:1,modId:'Other',cues:[cue]}
 await writeRecord(project,'design','sound-cues',invalid)
 assert.equal((await call('cues-list')).ok,false)
 assert.deepEqual(await readRecord(project,'design','sound-cues'),invalid)
})
test('validated audio metadata exposes duration for loop boundaries',()=>{
 const wave={},music={}
 assert.equal(audioType(clip(),wave),'wav')
 assert.equal(wave.duration,1)
 const frame=Buffer.alloc(417);frame.write('fffb9000',0,'hex')
 assert.equal(audioType(Buffer.concat([frame,frame]),music),'mp3')
 assert.equal(music.duration,2304/44100)
})

test('changing cue parameters invalidates an earlier replacement of the same audio',async()=>{
 const {project,call,cue,save}=await setup()
 await save(cue)
 const {revision}=await call('resource-list')
 const next=clip();next[next.length-1]=1
 const files=[{filename:'夜暗.wav',target:path,content:next.toString('base64')}]
 const {stamp}=await call('resource-preview',{files,revision})
 assert.ok(stamp)
 await save({...cue,volume:10})
 assert.equal((await call('resource-import',{revision,stamp,files,replace:true,confirm:true})).ok,false)
 assert.deepEqual(await readFile(join(project,path)),clip())
})
