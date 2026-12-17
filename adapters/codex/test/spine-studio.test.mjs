import test from 'node:test'
import assert from 'node:assert/strict'
import {writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {workflowFixture} from './fixtures.mjs'
import {spineRead,parseAtlas} from '../src/spine-read.mjs'
import {fingerprint} from '../src/entry-transaction.mjs'
import {inspectResource} from '../src/resource-inspection.mjs'

const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64')
const atlas='arm.png\nsize:1,1\nshoulder.png\nbounds:0,0,1,1\n\nlost.png\nleg\n rotate: true\n xy: 5,7\n size: 6,10'
const path='hero/test.atlas'
test('Spine external fixture reads atlas and digest-pinned texture via host dispatch',async()=>{
 const {host,project}=await workflowFixture('base',true)
 await writeFile(join(project,'test.atlas'),atlas)
 await writeFile(join(project,'test.spine-json'),'{"bones":[{"name":"root"}],"animations":{"attack":{}}}')
 await writeFile(join(project,'arm.png'),png)
 const read=async args=>(await host.dispatch('b2-spine-read',{projectRoot:project,path:'test.spine-json',digest:fingerprint('{"bones":[{"name":"root"}],"animations":{"attack":{}}}'),...args})).body
 const info=await read()
 assert.deepEqual(info.skeleton?.names,['attack'],JSON.stringify(info))
 const image=await read({atlasDigest:info.atlasDigest,page:0,offset:0,pageDigest:fingerprint(png)})
 assert.equal(image.content,png.toString('base64'))
})
function fixture(){
 const files=new Map([[path,Buffer.from(atlas)],['hero/arm.png',png],['hero/test.json',Buffer.from(JSON.stringify({skeleton:{spine:'4.2'},bones:[{name:'root'}],animations:{idle:{},attack:{}},secret:'omit-me'}))]])
 const reads={bytes:async p=>{
  assert(!p.includes('..'))
  if(!files.has(p))throw Object.assign(Error(),{code:'ENOENT'})
  return files.get(p)
 },text:async p=>({text:files.get(p).toString()})}
 const digest=fingerprint(files.get(path))
 const call=args=>spineRead({reads,guard:async()=>{},args:{path,digest,...args}})
 return {files,reads,call,digest}
}
test('Spine reads page blocks and both region formats, notes only check page headers',async()=>{
 const {reads,call,digest}=fixture()
 const info=await call()
 assert.equal(info.pages.length,2)
 assert.deepEqual(info.pages[1].regions[0],{name:'leg',x:5,y:7,width:10,height:6,angle:90})
 assert.equal(info.pages[0].regions[0].width,1)
 assert.deepEqual(info.skeleton.names,['idle','attack'])
 assert.equal(info.skeleton.version,'4.2')
 assert.doesNotMatch(JSON.stringify(info),/omit-me/)
 const notes=(await inspectResource({path,digest},new Map([['hero/arm.png',{}]]),[],reads)).join('\n')
 assert.match(notes,/缺少贴图.*lost.png/)
 assert.doesNotMatch(notes,/shoulder.png/)
})
test('Spine pins page, atlas and source to digests and only reads safe paths',async()=>{
 const {files,call,digest}=fixture()
 const args={page:0,offset:0,pageDigest:fingerprint(png),atlasDigest:digest}
 const image=await call(args)
 assert.equal(image.content,png.toString('base64'))
 for(const change of [{pageDigest:'x'},{atlasDigest:'x'},{digest:'x'},{page:-1},{offset:7},{path:'../arm.atlas'},{path:'hero/test.json'}])await assert.rejects(call({...args,...change}))
 for(const p of ['../x.png','file://private.png','C:\\files.png','/root.png','.modstudio/x.png','x.svg'])assert.equal(parseAtlas(path,p)[0].path,null)
 files.set('hero/arm.png',Buffer.from('oops'))
 await assert.rejects(call({...args,pageDigest:fingerprint('oops')}),/损坏/)
})
test('Spine binary and missing or malformed sidecars do not pretend to play animations',async()=>{
 const {files,call}=fixture()
 files.set('hero/test.skel',Buffer.from('binary'))
 files.set('hero/test.json',Buffer.from('[]'))
 files.delete(path)
 const result=await call({path:'hero/test.skel',digest:fingerprint('binary')})
 assert.match(result.message,/未找到/)
 assert.match(result.notes.join(''),/二进制/)
 assert.equal(result.skeleton,undefined)
})
