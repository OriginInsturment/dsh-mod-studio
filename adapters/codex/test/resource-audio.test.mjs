import test from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {workflowFixture} from './fixtures.mjs'
import {audioType} from '../src/resource-audio.mjs'
import {writeRecord} from '../src/project-data.mjs'

const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
function wave(n=3200){
 const b=Buffer.alloc(44+n)
 b.write('RIFF');b.writeUInt32LE(n+36,4);b.write('WAVEfmt ',8)
 b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22)
 b.writeUInt32LE(44100,24);b.writeUInt32LE(88200,28)
 b.writeUInt16LE(2,32);b.writeUInt16LE(16,34)
 b.write('data',36);b.writeUInt32LE(n,40)
 return b
}
const clip=wave().toString('base64')
async function setup(){
 const {project,host}=await workflowFixture()
 const call=async(op,args)=>(await host.dispatch('b2-resource-'+op,{projectRoot:project,...args})).body
 async function run(files,options={}){
  const state=await call('list')
  const args={revision:state.revision,...(files?{files}:{undo:true,batchId:state.undo.id}),...options}
  const {stamp,error}=await call('preview',args)
  assert.ok(stamp,JSON.stringify(error))
  const result=await call(files?'import':'undo',{...args,stamp,confirm:true})
  assert.ok(result.ok,JSON.stringify(result.error))
  return result
 }
 return {project,call,run,host}
}
test('mixed card, portrait, SFX and music import, intact audio chunks and batch undo',async()=>{
 const {call,run,project}=await setup(),music=wave(1150000)
 const files=[
  {filename:'夜暗.png',category:'cards',content:png},
  {filename:'Nova.png',category:'portraits',content:png},
  {filename:'c.wav',category:'sfx',content:clip},
  {filename:'d.WAV',content:music.toString('base64')}
 ]
 assert.equal((await run(files)).count,4)
 const {revision,undo}=await call('list')
 assert.deepEqual(undo.files,['images/cards/夜暗.png','images/portraits/Nova.png','audio/sfx/c.wav','audio/music/d.WAV'].map(p=>'ExampleMod/'+p))
 const path=undo.files[3]
 const detail=await call('detail',{revision,path})
 assert.equal(detail.audio,undefined)
 assert.equal(detail.audioInfo.mime,'audio/wav')
 assert.equal(detail.audioInfo.size,music.length)
 assert.equal((await call('detail',{revision,path:undo.files[2]})).audio,'data:audio/wav;base64,'+clip)
 const digest=detail.audioInfo.digest
 let offset=0,data=''
 do{
  const result=await call('chunk',{path,digest,offset})
  assert.ok(result.next>offset)
  assert.equal(result.done,result.next===music.length)
  offset=result.next
  data+=result.content
 }while(offset<music.length)
 assert.equal(data===files[3].content,true)
 for(const invalid of [{offset:1},{offset:-1},{offset},{path:'../x.wav'},{digest:'a'.repeat(64)}]){
  assert.equal((await call('chunk',{path,digest,offset:0,...invalid})).ok,false)
 }
 await writeFile(join(project,path),wave())
 assert.equal((await call('chunk',{path,digest,offset:0})).ok,false)
 await writeFile(join(project,path),music)
 assert.equal((await run()).count,4)
 for(const file of undo.files)await assert.rejects(readFile(join(project,file)),{code:'ENOENT'})
})
test('invalid containers, traversal, wrong category, extension and limits fail preview',async()=>{
 const {call}=await setup()
 const {revision}=await call('list')
 for(const invalid of [
  {filename:'../a.wav'},{filename:'a.ogg'},{filename:'a.mp3'},{filename:'a.png'},
  {category:'cards'},{category:'../music'},{category:'__proto__'},
  {target:'ExampleMod/images/a.wav'},{content:'UklGRg=='},{content:clip+'!'},{content:wave(12*1048576).toString('base64')}
 ]){
  const files=[{filename:'a.wav',content:clip,...invalid}]
  assert.equal((await call('preview',{revision,files})).ok,false)
 }
})
test('audio replacement, copy and rebind undo, manifest ownership checks',async()=>{
 const {project,call,run}=await setup()
 const path='ExampleMod/audio/music/a.wav'
 const file={filename:'a.wav',content:clip}
 await run([file])
 const next=wave(4000)
 const files=[{filename:'b.wav',content:next.toString('base64'),target:path}]
 await run(files,{replace:true})
 assert.deepEqual(await readFile(join(project,path)),next)
 await run()
 assert.deepEqual(await readFile(join(project,path)),wave())
 const items=[{id:'i',name:'提示',kind:'事件'}]
 await writeRecord(project,'design','mechanism-library',{version:2,modId:'ExampleMod',library:{items}})
 assert.ok((await call('bind',{revision:(await call('list')).revision,confirm:true,itemId:'i',path,purpose:'音乐'})).ok)
 const {links,revision}=await call('list')
 const bindingId=links[0].id
 assert.equal((await call('preview',{bindingId,revision,files:[{filename:'b.png',content:png}]})).ok,false)
 await run([{...file,category:'sfx'}],{bindingId})
 assert.equal((await call('list')).links[0].path,'ExampleMod/audio/sfx/a.wav')
 await run()
 assert.deepEqual((await call('list')).links,links)
 await mkdir(join(project,'.modstudio'),{recursive:true})
 await writeFile(join(project,'.modstudio','manifest.json'),JSON.stringify({files:{[path]:'owned'},localization:{}}))
 assert.equal((await call('preview',{files,revision:(await call('list')).revision})).ok,false)
})
test('reject incomplete MP3 frames and Ogg pages with invalid checksums',()=>{
 const frame=Buffer.alloc(417);frame.write('fffb9000',0,'hex')
 const mp3=Buffer.concat([frame,frame])
 assert.equal(audioType(mp3),'mp3')
 assert.equal(audioType(mp3.subarray(0,-1)),undefined)
 const b=Buffer.alloc(66)
 b.write('OggS');b[5]=6;b[26]=3;b[27]=19;b[28]=16;b[29]=1
 b.write('OpusHead',30);b[38]=1;b[39]=1;b.write('OpusTags',49);b[65]=248
 let crc=0
 for(const byte of b){
  crc^=byte<<24
  for(let i=0;i<8;i++)crc=(crc<<1)^(crc<0?0x04c11db7:0)
 }
 b.writeUInt32LE(crc>>>0,22)
 assert.equal(audioType(b),'ogg')
 b[65]=0
 assert.equal(audioType(b),undefined)
})

test('undo cannot remove an imported image already used by a saved card preset',async()=>{
 const {call,run,project,host}=await setup()
 const file='ExampleMod/images/cards/Night.png'
 await run([{filename:'Night.png',category:'cards',content:png}])
 const result=await host.dispatch('save-drafts',{projectRoot:project,drafts:{version:2,cards:[{uid:'night',className:'Night',title:'夜',portrait:'res://'+file}]}})
 assert.equal(result.body.ok,true,JSON.stringify(result.body.error))
 const {revision,undo}=await call('list')
 const preview=await call('preview',{revision,undo:true,batchId:undo.id})
 assert.equal(preview.ok,false)
 assert.match(preview.error.message,/预设|草稿/)
})

test('an implicit card picture resolved by scanning the project prevents batch deletion',async()=>{
 const {project,call,run,host}=await setup()
 await writeFile(join(project,'Scripts/Mist.cs'),'public class Mist : CustomCardModel {}')
 const scan=()=>host.dispatch('scan',{projectRoot:project})
 await scan()
 await run([{filename:'Mist.png',content:png,category:'cards'}])
 const {body}=await scan()
 assert.equal(body.project.cards.find(x=>x.className==='Mist').imageExists,true)
 const {revision,undo}=await call('list')
 const preview=await call('preview',{revision,undo:true,batchId:undo.id})
 assert.equal(preview.ok,false)
 assert.match(preview.error.message,/关联|引用|已使用|使用/)
})

test('only a completed interrupted local batch may be retained without deleting referenced files',async()=>{
 const {project,run,call}=await setup()
 await run([{filename:'A.png',category:'cards',content:png},{filename:'B.png',category:'cards',content:png}])
 const {undo}=await call('list')
 const marker={id:undo.id}
 await writeRecord(project,'records','resource-pending',marker)
 const input={revision:(await call('list')).revision,batchId:undo.id,retain:true}
 const preview=await call('preview',input)
 assert.ok(preview.stamp,JSON.stringify(preview.error))
 assert.equal(preview.impact.length,2)
 const file=join(project,undo.files[1])
 await writeFile(file,'edited')
 const req={...input,confirm:true,stamp:preview.stamp}
 assert.equal((await call('retain',req)).ok,false)
 assert.equal((await call('preview',{...input,revision:(await call('list')).revision})).ok,false)
 await writeFile(file,Buffer.from(png,'base64'))
 assert.equal((await call('retain',req)).ok,true)
 assert.equal((await call('list')).undo.pending,false)
 assert.equal((await call('retain',req)).ok,false)
 assert.equal((await readFile(file)).toString('base64'),png)
})
