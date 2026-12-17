import {test} from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {workflowFixture} from './fixtures.mjs'
import {mergeBlocks,replaceLiteral} from '../src/shell/source-tools.mjs'
import {fingerprint} from '../src/entry-transaction.mjs'
async function setup(){
 const {host,project}=await workflowFixture('base',true)
 await mkdir(join(project,'Scripts/Core'))
 const read=f=>readFile(join(project,f),'utf8')
 const put=(f,t)=>writeFile(join(project,f),t)
 const call=async(op,params)=>(await host.dispatch('source-ops-'+op,{projectRoot:project,...params})).body
 const preview=args=>call('refactor',args)
 const apply=(args,p)=>preview({...args,confirm:true,preview:p.stamp})
 const undo=async()=>call('revert',{confirm:true,stamp:(await call('refactor-status')).stamp})
 return {read,put,preview,apply,undo}
}
test('B3-06-D whole word, Cyrillic, metacharacters and literal replacement',()=>{
 assert.equal(replaceLiteral('花 花儿 画花 花',{query:'花',words:true,replacement:'$&'}),'$& 花儿 画花 $&')
 assert.equal(replaceLiteral('ОК.*ок',{query:'.*',replacement:' + '}),'ОК + ок')
 assert.throws(()=>replaceLiteral('abc',{query:'',replacement:'x'}))
})
test('B3-06-C three way runs maintain exact byte order',()=>{
 const source='a\r\nb\r\nc\n',other='e\r\nb\r\nd\n',mine='x\r\nq\r\nc\n'
 const blocks=mergeBlocks(source,other,mine)
 assert.deepEqual(blocks.map(b=>b.kind),['conflict','draft','disk'])
 assert.equal(blocks.map(b=>b.draft).join(''),mine)
 assert.equal(mergeBlocks('a','a\nb','b')[0].kind,'conflict')
})
test('B3-06-D two-file replacement, late changes and undo',async()=>{
 const {read,put,preview,apply,undo}=await setup()
 const files=['Scripts/A.cs','Scripts/B.cs']
 const source=f=>'\uFEFFclass '+f[8]+' { int x; }\r\n'
 for(const f of files)await put(f,source(f))
 const args={operation:'replace',query:'x',replacement:'y',targets:files.map(file=>({file,hash:fingerprint(source(file))}))}
 const p=await preview(args)
 assert.ok(p.ok,JSON.stringify(p.error))
 await put(files[1],'//changed')
 assert.equal((await apply(args,p)).ok,false)
 assert.equal(await read(files[0]),source(files[0]))
 await put(files[1],source(files[1]))
 assert.ok((await apply(args,p)).ok)
 for(const f of files)assert.equal(await read(f),source(f).replace('x','y'))
 assert.ok((await undo()).ok)
 for(const f of files)assert.equal(await read(f),source(f))
})
test('B3-06-A new interface, directory merge, UID, scene and conflict',async()=>{
 const {read,put,preview,apply,undo}=await setup()
 const file='Scripts/IGear.cs',other='Scripts/Equip.cs'
 const args={operation:'new',kind:'接口',folder:'Scripts',namespace:'Night',name:'IGear'}
 const p=await preview(args)
 assert.ok(p.ok,JSON.stringify(p.error))
 assert.ok((await apply(args,p)).ok)
 assert.match(await read(file),/interface IGear/)
 assert.equal((await preview({...args,folder:'Scripts/Core'})).ok,false)
 await put(other,'class Equip {}')
 await put(file+'.uid','uid://gear')
 await put('Night.tscn','"res://'+file+'"')
 const move={operation:'move',targets:[file,other].map(file=>({file,destination:file.replace('Scripts/','Scripts/Core/')}))}
 const plan=await preview(move)
 assert.ok(plan.ok,JSON.stringify(plan.error))
 assert.equal((await preview({...move,targets:move.targets.map(x=>({...x,destination:'Scripts/Core/X.cs'}))})).ok,false)
 assert.ok((await apply(move,plan)).ok)
 assert.equal(await read('Night.tscn'),'"res://Scripts/Core/IGear.cs"')
 assert.equal(await read('Scripts/Core/IGear.cs.uid'),'uid://gear')
 assert.ok((await undo()).ok)
 assert.equal(await read('Night.tscn'),'"res://'+file+'"')
})
