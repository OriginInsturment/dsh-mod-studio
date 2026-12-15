import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import os from 'node:os'
import {createHash} from 'node:crypto'
import {mkdtemp, mkdir, writeFile, link, rm, symlink, utimes} from 'node:fs/promises'
import {inspectArtifacts, inspectExport, observeBuild, testRevision} from '../src/test-artifacts.mjs'

// Only synthetic file headers. Tests never invoke a compiler, loader or exporter.
function dll(byte=1){
  const data=Buffer.alloc(1024)
  data.write('MZ')
  data.writeUInt32LE(128,60)
  data.write('PE\0\0',128)
  data.writeUInt16LE(240,148)
  data.writeUInt16LE(0x2000,150)
  data.writeUInt16LE(0x20b,152)
  data.writeUInt32LE(16,260)
  data.writeUInt32LE(8192,376)
  data.writeUInt32LE(72,380)
  data[900]=byte
  return data
}
const output='.godot/mono/temp/obj/Debug/Glow.dll'
const bundle='test-export/Glow/'
const sha=data=>createHash('sha256').update(data).digest('hex')

async function fixture(t,pck=false){
  const tmp=await mkdtemp(path.join(os.tmpdir(),'studio-artifacts-'))
  t.after(()=>rm(tmp,{recursive:true,force:true}))
  const root=path.join(tmp,'project'), game=path.join(tmp,'absent & game')
  const project={modId:'Glow',csproj:'Glow.csproj',modJsonFile:'Glow.json'}
  const current={root,project}
  const put=async(name,data='x')=>{
    const file=path.join(root,name)
    await mkdir(path.dirname(file),{recursive:true})
    await writeFile(file,data)
  }
  const manifest=JSON.stringify({id:'Glow',version:'1.2.3',has_pck:pck,has_dll:true})
  const config='<Project><PropertyGroup><AssemblyName>Glow</AssemblyName><TargetFramework>net9.0</TargetFramework><Sts2Dir>'+game.replaceAll('&','&amp;')+'</Sts2Dir></PropertyGroup></Project>'
  await put('Glow.csproj',config)
  await put('Glow.json',manifest)
  await put('MainFile.cs')
  async function compile(write=()=>put(output,dll())){
    const beforeBuild=await observeBuild(current)
    await write()
    const afterBuild=await observeBuild(current)
    return JSON.parse(JSON.stringify({passed:true,projectRoot:root,beforeBuild,afterBuild}))
  }
  return {root,game,current,manifest,config,put,compile}
}

test('测试版本按工程内容和路径计算，忽略输出与工作流状态，不要求存在工程配置',async t=>{
  const {root,put}=await fixture(t)
  const revision=()=>testRevision({root,modId:'Glow'})
  const initial=await revision()
  for(const f of ['.git/index','.modstudio/records/issues.json','obj/generated.cs','bin/Glow.dll',output,bundle+'Glow.pck'])await put(f)
  await utimes(path.join(root,'MainFile.cs'),new Date(0),new Date(0))
  assert.equal(await revision(),initial)
  for(const f of ['MainFile.cs','Glow.json','Glow.csproj','project.godot','Glow/localization/zhs/cards.json','Glow/images/a.png','Scripts/Card.cs']){
    const old=await revision()
    await put(f,'updated')
    assert.notEqual(await revision(),old)
  }
  await rm(path.join(root,'Glow.csproj'))
  assert.match(await revision(),/^[0-9a-f]{64}$/)
})

test('Godot Compile 新 DLL 与工程清单绑定，游戏路径仅取字面值',async t=>{
  const {root,current,game,compile,manifest,put}=await fixture(t)
  const record=await compile()
  const result=await inspectArtifacts(current,record)
  assert.equal(result.artifactCurrent,true,result.reason)
  assert.equal(result.gameRoot,game)
  assert.equal(result.version,'1.2.3')
  assert.equal(result.revision,await testRevision({root,modId:'Glow'}))
  assert.deepEqual(result.files,[
    {name:'Glow.dll',path:path.join(root,output),hash:sha(dll())},
    {name:'Glow.json',path:path.join(root,'Glow.json'),hash:sha(manifest)},
  ])
  const incomplete=structuredClone(record.beforeBuild)
  incomplete.outputs[output]={}
  for(const patch of [{passed:false},{beforeBuild:null},{projectRoot:game},{exitCode:1},{beforeBuild:incomplete},{errors:[{}]}]){
    assert.equal((await inspectArtifacts(current,{...record,...patch})).artifactCurrent,false)
  }
  await put(output,dll(2))
  assert.equal((await inspectArtifacts(current,record)).artifactCurrent,false)
  await put(output,dll())
  await put('Glow/images/a.png')
  assert.equal((await inspectArtifacts(current,record)).artifactCurrent,false)
})

test('不接受只刷新时间的旧 DLL、变化中的工程、伪装 DLL 和歧义产物',async t=>{
  const {current,root,compile,put}=await fixture(t)
  await put(output,dll())
  for(const write of [
    ()=>utimes(path.join(root,output),new Date(),new Date()),
    async()=>{await put('MainFile.cs','change');await put(output,dll(2))},
    ()=>put(output,'invalid'),
    async()=>{await put(output,dll(3));await put('obj/Debug/net9.0/Glow.dll',dll(4))},
  ]){
    const result=await inspectArtifacts(current,await compile(write))
    assert.equal(result.artifactCurrent,false)
    assert.deepEqual(result.files,[])
  }
})

test('独立导出需核对 DLL、清单、PCK，忽略包内自报回执',async t=>{
  const {current,put,compile,manifest}=await fixture(t,true)
  const record=await compile()
  const inspect=()=>inspectExport(current,record)
  assert.equal((await inspectArtifacts(current,record)).artifactCurrent,false)
  await put(bundle+'Glow.dll',dll())
  await put(bundle+'Glow.json',manifest)
  await put(bundle+'receipt.json','{"artifactCurrent":true}')
  assert.equal((await inspect()).artifactCurrent,false)
  await put(bundle+'Glow.pck','GDPC')
  assert.equal((await inspect()).artifactCurrent,false)
  const pack=Buffer.alloc(256)
  pack.write('GDPC')
  pack.writeUInt32LE(3,4)
  pack.writeUInt32LE(4,8)
  await put(bundle+'Glow.pck',pack)
  const result=await inspect()
  assert.equal(result.artifactCurrent,true,result.reason)
  assert.deepEqual(result.files.map(f=>f.hash),[sha(dll()),sha(manifest),sha(pack)])
  assert.deepEqual(result.files.map(f=>f.path),result.files.map(f=>path.join(current.root,bundle,f.name)))
  pack[200]=1
  await put(bundle+'Glow.pck',pack)
  assert.notEqual((await inspect()).files[2].hash,result.files[2].hash)
  await put(bundle+'Glow.dll',dll(2))
  assert.equal((await inspect()).artifactCurrent,false)
  await put(bundle+'Glow.dll',dll())
  await put(bundle+'Glow.json',manifest.replace('1.2.3','2.0.0'))
  assert.equal((await inspect()).artifactCurrent,false)
})

test('拒绝外链输出、硬链接输入以及越界标识',async t=>{
  const {root,current,compile,put}=await fixture(t)
  const sibling=path.join(root,'..','sibling')
  await mkdir(sibling)
  await symlink(sibling,path.join(root,'obj'),'junction')
  assert.equal((await inspectArtifacts(current,await compile())).artifactCurrent,false)
  await link(path.join(root,'MainFile.cs'),path.join(root,'Other.cs'))
  await assert.rejects(testRevision({root,modId:'Glow'}))
  assert.equal((await inspectArtifacts({...current,project:{modId:'../sibling'}},null)).artifactCurrent,false)
})

test('拒绝独立导出目录的链接替换，编译输出与工程内容不受影响',async t=>{
  const {current,root,compile}=await fixture(t)
  const record=await compile()
  await symlink(root,path.join(root,'test-export'),'junction')
  assert.equal((await inspectExport(current,record)).artifactCurrent,false)
  assert.equal((await inspectArtifacts(current,record)).artifactCurrent,true)
})

test('支持普通 .NET 项目输出，含变量的游戏路径留空，错配清单阻止部署',async t=>{
  const {current,put,compile,config,game,manifest}=await fixture(t)
  await put('Glow.csproj',config.replace(game.replaceAll('&','&amp;'),game+'/$(Game)'))
  const record=await compile(()=>put('obj/Debug/net9.0/Glow.dll',dll()))
  const result=await inspectArtifacts(current,record)
  assert.equal(result.artifactCurrent,true,result.reason)
  assert.equal(result.gameRoot,null)
  await put('Glow.json',manifest.replace('Glow','Other'))
  assert.equal((await inspectArtifacts(current,await compile())).artifactCurrent,false)
})
