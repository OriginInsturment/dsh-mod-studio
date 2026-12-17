import test from 'node:test'
import assert from 'node:assert/strict'
import {audioProblem,audioType} from '../src/resource-audio.mjs'
import {workflowFixture} from './fixtures.mjs'

// Two MPEG-1 Layer III frames, 128 kb/s, 44.1 kHz. Container tests only.
const frame=Buffer.alloc(417)
frame.write('fffb9000',0,'hex')
const song=Buffer.concat([frame,frame])
const v1=Buffer.alloc(128)
v1.write('TAG')
const title=Buffer.from('TIT2\0\0\0\x02\0\0\x03A')
const header=Buffer.from('ID3\x04\0\x10\0\0\0\x0c')
const v24=Buffer.concat([header,title,Buffer.from('3DI'),header.subarray(3)])

test('MP3 metadata and alignment bytes count only at frame boundaries',()=>{
 const embedded=Buffer.from(song)
 embedded.write('TAG',embedded.length-128)
 for(const bytes of [
  embedded,Buffer.concat([song,Buffer.alloc(1)]),Buffer.concat([song,Buffer.alloc(15),v1]),
  Buffer.concat([v24,song]),Buffer.concat([song,v24,v1]),
  Buffer.concat([Buffer.from('ID3\x03\0\0\0\0\0\x0c'),title,song,v1])
 ]){
  const meta={}
  assert.equal(audioType(bytes,meta),'mp3')
  assert.equal(meta.duration,2304/44100)
  assert.equal(audioProblem(bytes,'mp3'),undefined)
 }
})

test('MP3 rejects truncated frames, malformed metadata and non-padding bytes',()=>{
 const badFooter=Buffer.from(v24)
 badFooter[badFooter.length-1]++
 const badSize=Buffer.from(v24)
 badSize[9]=128
 for(const parts of [
  [frame,v1],[song.subarray(0,-1),v1],[song,frame.subarray(0,-1)],
  [song,Buffer.alloc(16)],[song,Buffer.from([0,1])],[frame,Buffer.alloc(1),frame],
  [badFooter,song],[song,badFooter],[badSize,song],[song,v24.subarray(0,-1)],
  [song,v1.subarray(0,-1)],[song,v1,Buffer.from('!')]
 ])assert.equal(audioType(Buffer.concat(parts)),undefined)
})

test('PCM WAV accepts odd padded ancillary chunks but rejects invalid chunk lengths',()=>{
 const wave=Buffer.from(
  '5249464634000000574156454a554e4b0300000001020300'+
  '666d74201000000001000100401f0000803e000002001000646174610400000000000000','hex')
 const meta={}
 assert.equal(audioType(wave,meta),'wav')
 assert.equal(meta.duration,2/8000)
 wave.writeUInt32LE(100,16)
 assert.equal(audioType(wave),undefined)
 assert.match(audioProblem(wave,'wav'),/WAV.*PCM/)
})

test('diagnostics distinguish a valid file with the wrong suffix from damaged or unsupported formats',()=>{
 assert.match(audioProblem(song,'wav'),/MP3.*\.wav.*\.mp3/)
 assert.match(audioProblem(song.subarray(0,-1),'mp3'),/MP3.*不完整/)
 assert.match(audioProblem(Buffer.from('OggS'),'ogg'),/Ogg.*Vorbis/)
 assert.match(audioProblem(Buffer.from('fLaC'),'mp3'),/FLAC.*导出/)
 assert.match(audioProblem(Buffer.from('0000ftypM4A '),'mp3'),/M4A.*导出/)
 assert.match(audioProblem(Buffer.alloc(0),'mp3'),/空/)
 assert.match(audioProblem(Buffer.from('noise'),'mp3'),/无法识别/)
})

test('tagged MP3 survives import, preview, scene binding and audio code generation preview',async()=>{
 const {project,host}=await workflowFixture('base',true)
 const call=async(op,args={})=>(await host.dispatch('b2-'+op,{projectRoot:project,...args})).body
 const content=Buffer.concat([song,Buffer.alloc(1),v1]).toString('base64')
 const files=[{filename:'Theme.mp3',content,category:'music'}]
 const {revision}=await call('resource-list')
 const plan=await call('resource-preview',{files,revision})
 assert.ok(plan.stamp,JSON.stringify(plan.error))
 assert.ok((await call('resource-import',{files,revision,stamp:plan.stamp,confirm:true})).ok)
 const path='ExampleMod/audio/music/Theme.mp3'
 const resources=await call('resource-list')
 const detail=await call('resource-detail',{path,revision:resources.revision})
 assert.equal(detail.audio,'data:audio/mpeg;base64,'+content)
 const cue={path,digest:detail.audioInfo.digest,kind:'music',itemId:'',target:'战斗',volume:50,loop:true,start:0,end:0.05}
 const input={cue,revision:(await call('cues-list')).revision}
 const preview=await call('cues-save',input)
 assert.ok(preview.stamp,JSON.stringify(preview.error))
 assert.ok((await call('cues-save',{...input,stamp:preview.stamp,confirm:true})).saved)
 assert.ok((await call('sound-output')).text.includes('res://'+path))
})
