import assert from 'node:assert/strict'
import test from 'node:test'
import {mkdtemp,realpath,readFile,writeFile} from 'node:fs/promises'
import path from 'node:path'
import {tmpdir} from 'node:os'
import {implementationFile,implementationFiles,currentCode} from '../src/implementation-files.mjs'
import {implementationShape} from '../src/implementation-scope.mjs'
import {createLocalData} from '../src/local-data.mjs'
import {textExporter,recognitionText} from '../src/recognition-text.mjs'
import {validateReceipt} from '../src/recognition-thread.mjs'

const scratch=async()=>realpath(await mkdtemp(path.join(tmpdir(),'studio-diff-')))
const checked=async file=>file
test('AI code targets reject protected paths, old generated pools and traversal',()=>{
  for(const file of ['../Scripts/Foo.cs','Scripts/../Other.cs','Scripts/.hidden/Foo.cs',
    'Scripts/NUL.cs','Scripts/ModStudio/Generated/Characters/CatCardPool.cs',
    'Scripts/ModStudio/Generated/Pools/Foo.cs','Scripts/Pools/Foo.cs','Scripts/Thing.cs:side',
    'Scripts/file.json','Scripts//Bad.cs'])assert.throws(()=>implementationFile(file))
})
test('new files are exclusive; existing writes and undo protect concurrent edits and separate Mod IDs',async()=>{
  const root=await scratch(),file='Scripts/Cards/A.cs'
  const local=createLocalData(path.join(root,'private'),checked)
  const files=implementationFiles(local.implementationBackups)
  const before='\uFEFFclass A { }\r\n',after='class A { public int B; }\n'
  const key={root,modId:'A'},values={...key,file}
  const created=await files.apply({...values,before:null,after:before},checked)
  assert.equal(await currentCode(root,file),before)
  await assert.rejects(files.undo({...key,modId:'B'},created.undoId,checked))
  assert.equal(await local.implementationBackups.get(root,'B'),null)
  await files.undo(key,created.undoId,checked)
  assert.equal(await currentCode(root,file),null)
  const disk=path.join(root,file)
  await assert.rejects(files.apply({...values,before:null,after},()=>writeFile(disk,before)))
  assert.equal(await readFile(disk,'utf8'),before)
  const changed=await files.apply({...values,before,after},checked)
  assert.equal(await readFile(disk,'utf8'),after)
  await files.undo(key,changed.undoId,checked)
  assert.equal(await readFile(disk,'utf8'),before)
  const next=await files.apply({...values,before,after},checked)
  await writeFile(disk,after+'// manual')
  await assert.rejects(files.undo(key,next.undoId,checked))
  assert.equal(await readFile(disk,'utf8'),after+'// manual')
})
test('Roslyn separates numeric-only changes from new code, without compiling user code',{skip:process.platform!=='win32'},async()=>{
  const a=await implementationShape('namespace Sample; class A { decimal N=>6m; }')
  const b=await implementationShape('namespace Sample; class A { /* guard */ decimal N=>8M; }')
  const c=await implementationShape('namespace Sample; class A { decimal N=>GetValue(); }')
  assert.deepEqual(a,b)
  assert.equal(a.identity,c.identity)
  assert.notEqual(b.structure,c.structure)
  await assert.rejects(implementationShape('namespace Sample; class A {'))
})
test('one document per TXT, no JSON, no overwrites, exact ordered links',async()=>{
  const dir=await scratch(),save=textExporter(dir,checked)
  const page=title=>({title,items:[{line:1,name:title,kind:'cards',excerpt:title,modelEvidence:{fields:[]}}]})
  const a=page('雾灯'),b=page('铜铃')
  assert.throws(()=>recognitionText([a,b]))
  const x=await save(a),y=await save(b),z=await save(a)
  assert.notEqual(x.path,z.path)
  assert.equal(await readFile(x.path,'utf8'),recognitionText([a]))
  assert.doesNotMatch(await readFile(y.path,'utf8'),/雾灯|modelEvidence/)
  const links=x.link+'\n\n'+y.link
  assert.equal(validateReceipt(links,links),links)
  assert.throws(()=>validateReceipt(links,x.link))
  const key='1'.repeat(64)
  const restored=await Promise.all([save(a,'雾灯',key),save(a,'雾灯',key)])
  assert.deepEqual(restored[0],restored[1])
  await assert.rejects(save(b,'雾灯',key))
  assert.equal(await readFile(restored[0].path,'utf8'),recognitionText([a]))
})
