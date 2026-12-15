import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,mkdir,writeFile,rm,link,symlink} from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import {allowRelease,inspectRelease,requireRelease,withReleaseTargets,debugCapabilities} from '../src/debug-capabilities.mjs'
import {createLocalData} from '../src/local-data.mjs'
import {hash} from '../src/review-store.mjs'
import {readProjectTargets} from '../src/version-check.mjs'

test('拒绝已启用调试、调试残留、不能核实的清单和类型错误',()=>{
  const ok={debugFiles:[],debugEnabled:false,verified:true}
  assert.equal(allowRelease(ok),true)
  for(const patch of [{debugFiles:['TestTools.dll']},{debugEnabled:true},{verified:false},
    {verified:'true'},{debugEnabled:null},{debugFiles:'none'}])
    assert.equal(allowRelease({...ok,...patch}),false)
})
async function setup(t){
  const root=await mkdtemp(path.join(os.tmpdir(),'studio-isolation-'))
  t.after(()=>rm(root,{recursive:true,force:true}))
  const folder=path.join(root,'dist'),project={modId:'Glow',version:'0.1.0'}
  const manifest={id:'Glow',version:'0.1.0',has_dll:true,has_pck:true}
  async function put(name,content){
    const file=path.join(folder,name)
    await mkdir(path.dirname(file),{recursive:true})
    await writeFile(file,content)
    return file
  }
  await put('Glow.json',JSON.stringify(manifest))
  await put('Glow.dll','fixture')
  await put('Glow.pck','fixture resource')
  return {root,folder,project,manifest,put,read:overrides=>inspectRelease({root,project,folder,...overrides})}
}
test('当前清单与包内文件一一核对，资源按内容计入摘要',async t=>{
  const {read,put}=await setup(t)
  const first=await read()
  requireRelease(first)
  assert.equal(first.files.length,3)
  await put('images/icon.png','image')
  const next=await read()
  requireRelease(next)
  assert.notEqual(next.digest,first.digest)
  await put('Glow.dll','changed')
  assert.notEqual((await read()).digest,next.digest)
})
test('递归识别调试文件、测试导出目录和显式调试开关',async t=>{
  const {read,put,folder,manifest}=await setup(t)
  for(const name of ['TestTools.dll','nested/DebugTools.DLL','ui/Glow.pdb','scratch/test-export/old.pck','Debug/settings.json','test-run.log']){
    const file=await put(name,'test')
    const report=await read()
    assert.equal(report.allowed,false,name)
    assert.ok(report.debugFiles.includes(name),name)
    await rm(file)
  }
  await put('Glow.json',JSON.stringify({...manifest,debugEnabled:true}))
  assert.equal((await read()).debugEnabled,true)
  assert.throws(()=>requireRelease({allowed:true}))
  assert.equal((await read({activeTargets:[folder]})).allowed,false)
})
test('清单身份、版本、必需文件、链接、归属和打包目录均须可核实',async t=>{
  const {read,root,folder,put,manifest}=await setup(t)
  for(const patch of [{id:'Other'},{version:'9.0'},{has_dll:'true'},{has_pck:false},{debugFiles:['Debug.dll']}]){
    await put('Glow.json',JSON.stringify({...manifest,...patch}))
    assert.equal((await read()).allowed,false)
  }
  await put('Glow.json',JSON.stringify(manifest))
  const dll=path.join(folder,'Glow.dll')
  await link(dll,path.join(folder,'copy.dll'))
  assert.equal((await read()).allowed,false)
  await rm(path.join(folder,'copy.dll'))
  const alias=path.join(root,'alias')
  await symlink(folder,alias,'junction')
  assert.equal((await read({folder:alias})).allowed,false)
  assert.equal((await read({folder:root})).allowed,false)
  await rm(dll)
  assert.equal((await read()).allowed,false)
})

test('目标版本优先读取工程声明，最低版本不能代替目标版本',async t=>{
  const {root,project}=await setup(t)
  project.modJson={min_game_version:'0.111.1'}
  assert.equal(debugCapabilities(project).targetVersion,'')
  await writeFile(path.join(root,'Glow.csproj'),'<Project><Sts2GameVersion>0.113.0</Sts2GameVersion></Project>')
  const flags=debugCapabilities(project,await readProjectTargets(root,project))
  assert.equal(flags.targetVersion,'0.113.0')
  assert.equal(flags.minimumVersion,'0.111.1')
  assert.equal(flags.automatic,false)
  assert.match(flags.reason,/不同/)
})

test('首次核对、缺失占用标记和跨工程同名测试程序集均使用持久化部署记录',async t=>{
  const {root,folder,read,put}=await setup(t)
  const dataRoot=path.join(root,'private')
  const guardData=async file=>file
  const local=createLocalData(dataRoot,guardData)
  const inspect=()=>withReleaseTargets({root,local,guardData,dataRoot},(activeTargets,debugHashes)=>read({activeTargets,debugHashes}))
  const initial=await inspect()
  requireRelease(initial)
  const run={root:path.join(root,'Other'),modId:'Glow',files:[{name:'Glow.dll',hash:initial.files.find(f=>f.path==='Glow.dll').hash}],
    target:folder,runId:'other',status:'running'}
  const save=()=>local.testDeployments.save(run.root,{...run,signature:hash(run)})
  await save()
  assert.match((await inspect()).reason,/部署/)
  run.status='restored'
  await save()
  assert.deepEqual((await inspect()).debugFiles,['Glow.dll'])
  await put('Glow.dll','new build')
  requireRelease(await inspect())
  await put('assets/.env','fixture')
  assert.equal((await inspect()).allowed,false)
})
