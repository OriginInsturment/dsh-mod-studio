import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdir,readFile,writeFile,rm,readdir,link} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import path from 'node:path'
import {workflowFixture} from './fixtures.mjs'
import {createHost} from '../src/host.mjs'

const modId='ExampleMod'
const output='.godot/mono/temp/obj/Debug/'+modId+'.dll'

// Keep the real engine's state, scan and selection. Only the compile request
// terminates here, before the upstream route can invoke an external compiler.
function withMockCompile(load,compile){
  return async()=>{
    const engine=await load()
    return {...engine,apply(ctx){
      let wrapped=false
      engine.apply({...ctx,inject(services,install){
        ctx.inject(services,scope=>{
          if(!services.includes('connection'))return install(scope)
          const register=route=>{
            const api=scope.connection.fetch
            if(route.path!=='/api/mod-studio')return api.register(route)
            wrapped=true
            return api.register({...route,async fetch(request){
              const args=await request.clone().json()
              if(args.action==='compile-project')return compile(args)
              return route.fetch(request)
            }})
          }
          return install({...scope,connection:{fetch:{register}}})
        })
      }})
      assert.ok(wrapped,'Mock compiler must be installed before any request')
    }}
  }
}

// Synthetic file headers only. Nothing in this fixture is executable.
function mockOutputs(){
  const dll=Buffer.alloc(1024),pack=Buffer.alloc(256)
  dll.write('MZ')
  dll.writeUInt32LE(128,60)
  dll.write('PE\0\0',128)
  dll.writeUInt16LE(240,148)
  dll.writeUInt16LE(0x2000,150)
  dll.writeUInt16LE(0x20b,152)
  dll.writeUInt32LE(16,260)
  dll.writeUInt32LE(8192,376)
  dll.writeUInt32LE(72,380)
  pack.write('GDPC')
  pack.writeUInt32LE(3,4)
  pack.writeUInt32LE(4,8)
  return {dll,pack}
}

async function fixture(t,pck=true){
  const f=await workflowFixture()
  t.after(()=>rm(f.home,{recursive:true,force:true,maxRetries:3}))
  const game=path.join(f.home,'mock-game')
  const target=path.join(game,'mods',modId)
  const installed=ext=>path.join(target,modId+'.'+ext)
  const bundle=path.join(f.project,'test-export',modId)
  const exported=ext=>path.join(bundle,modId+'.'+ext)
  const project={modId,csproj:modId+'.csproj',modJsonFile:modId+'.json'}
  const manifest=JSON.stringify({id:modId,name:'Example',version:'1.2.3',has_dll:true,has_pck:pck})
  const csproj=path.join(f.project,project.csproj)
  const source=path.join(f.project,'Scripts','Spark.cs')
  const original=await readFile(csproj,'utf8')
  await writeFile(csproj,original.replace('</PropertyGroup>','<Sts2Dir>'+game.replaceAll('&','&amp;')+'</Sts2Dir></PropertyGroup>'))
  await writeFile(path.join(f.project,project.modJsonFile),manifest)
  await writeFile(source,'class Spark {}')
  await mkdir(game)
  const {dll,pack}=mockOutputs()
  const launches=[]
  const runtime={
    async checkGame(gameRoot){
      assert.equal(gameRoot,game)
      return 'mock-key'
    },
    async launch({gameRoot,runId,root,modId:id,log}){
      assert.equal(gameRoot,game)
      assert.equal(root,f.project)
      assert.equal(id,modId)
      assert.deepEqual(await readFile(installed('dll')),dll)
      if(pck)assert.deepEqual(await readFile(installed('pck')),pack)
      assert.ok(path.resolve(log).startsWith(f.home+path.sep))
      await mkdir(path.dirname(log),{recursive:true})
      await writeFile(log,'fixture launch '+(launches.length+1)+'\n',{flag:'a'})
      launches.push({runId,log})
    },
  }
  const load=withMockCompile(f.load,async args=>{
    assert.equal(args.projectRoot,f.project)
    assert.ok(['mock-pass','mock-fail'].includes(args.compileId))
    const passed=args.compileId==='mock-pass'
    if(passed){
      const file=path.join(f.project,output)
      await mkdir(path.dirname(file),{recursive:true})
      await writeFile(file,dll)
    }
    return Response.json({ok:true,passed,exitCode:passed?0:1,errors:passed?[]:[{message:'mock error'}]})
  })
  const open=()=>createHost({...f.config,testRuntime:runtime},load)
  let host=await open()
  const reopen=async()=>{host=await open()}
  const send=async(action,body={})=>(await host.dispatch('entry-test-'+action,{projectRoot:f.project,modId,...body})).body
  const ok=async(...args)=>{
    const result=await send(...args)
    assert.equal(result.ok,true,result.error?.message)
    return result
  }
  async function record(passed=true){
    const compileId=passed?'mock-pass':'mock-fail'
    const result=await host.dispatch('compile-project',{projectRoot:f.project,compileId})
    assert.equal(result.body.ok,true,result.body.error?.message)
    assert.equal(result.body.passed,passed)
    const {body}=await host.dispatch('compile-record',{projectRoot:f.project})
    assert.equal(body.ok,true,body.error?.message)
    assert.equal(body.record.compileId,compileId)
    assert.equal(body.record.passed,passed)
    assert.equal(body.record.at,result.body.recordedAt)
    if(passed&&pck){
      await mkdir(bundle,{recursive:true})
      await writeFile(exported('dll'),dll)
      await writeFile(exported('json'),manifest)
      await writeFile(exported('pck'),pack)
    }
    return body.record
  }
  return {record,send,ok,reopen,launches,target,installed,game,source,exported,pack,runtime}
}

test('宿主捕获编译前后快照，下一次编译失败即使旧 DLL 在场也拒绝部署',async t=>{
  const {record,ok,send,launches,game}=await fixture(t,false)
  const {beforeBuild,afterBuild}=await record()
  assert.ok(beforeBuild.revision)
  assert.equal(beforeBuild.revision,afterBuild.revision)
  assert.equal(beforeBuild.outputs[output],null)
  const digest=createHash('sha256').update(mockOutputs().dll).digest('hex')
  assert.equal(afterBuild.outputs[output].hash,digest)
  const preview=await ok('preview')
  assert.equal(preview.state,'preview',preview.reason)
  assert.equal(preview.revision,afterBuild.revision)
  const failed=await record(false)
  assert.equal(failed.beforeBuild.outputs[output].hash,digest)
  assert.equal(failed.afterBuild.outputs[output].hash,digest)
  assert.equal((await send('deploy',{token:preview.token,confirm:true})).ok,false)
  assert.equal((await ok('preview')).state,'manual')
  assert.equal(launches.length,0)
  assert.deepEqual(await readdir(game),[])
})

test('宿主在没有编译或编译失败时保留手动反馈，不创建部署目录',async t=>{
  const {record,send,ok,game,launches,reopen}=await fixture(t,false)
  for(const failed of [false,true]){
    if(failed)await record(false)
    const preview=await ok('preview')
    assert.equal(preview.state,'manual')
    assert.ok(preview.reason)
    assert.ok(!preview.token)
    assert.equal((await send('deploy',{token:'invalid',confirm:true})).ok,false)
    const {revision,issuesRevision}=await ok('read')
    const issue={title:failed?'编译失败后记录':'未编译时记录',steps:'打开工程',expected:'可以测试',actual:'无法启动'}
    await ok('save',{revision,issuesRevision,issue})
    await reopen()
    const state=await ok('read')
    assert.equal(state.issues[0].title,issue.title)
    assert.equal(state.issues[0].runId,null)
    assert.deepEqual(await readdir(game),[])
    assert.equal(launches.length,0)
  }
})

test('作者确认独立 PCK 后才可启动，改包或动源使旧预览失效',async t=>{
  const {record,send,ok,exported,pack,source,game,launches}=await fixture(t)
  await record()
  const first=await ok('preview')
  assert.equal(first.state,'preview',first.reason)
  assert.ok(first.exportNotice)
  assert.equal((await send('deploy',{token:first.token,confirm:true})).ok,false)
  const second=await ok('preview')
  assert.equal(second.state,'preview',second.reason)
  pack[158]=1
  await writeFile(exported('pck'),pack)
  assert.equal((await send('deploy',{token:second.token,confirm:true,confirmExport:true})).ok,false)
  const third=await ok('preview')
  assert.equal(third.state,'preview',third.reason)
  await writeFile(source,'class Spark { int count; }')
  assert.equal((await send('deploy',{token:third.token,confirm:true,confirmExport:true})).ok,false)
  assert.equal((await ok('preview')).state,'manual')
  assert.deepEqual(await readdir(game),[])
  assert.equal(launches.length,0)
})

test('部署后工程无法计算修订时仍可重开并恢复',async t=>{
  const {record,ok,source,reopen,game}=await fixture(t,false)
  await record()
  const {token}=await ok('preview')
  const {run}=await ok('deploy',{token,confirm:true})
  await link(source,source+'.link')
  await reopen()
  const next=await ok('read')
  assert.equal(next.restricted,true)
  assert.equal(next.run.runId,run.runId)
  const done=await ok('restore',{runId:run.runId,confirm:true})
  assert.equal(done.run.status,'restored')
  assert.deepEqual(await readdir(game),[])
})

test('无需 PCK 时仍要核对 Mod 身份并确认部署，恢复时移除临时目录',async t=>{
  const {record,send,ok,launches,game}=await fixture(t,false)
  await record()
  const preview=await ok('preview')
  assert.equal(preview.state,'preview',preview.reason)
  assert.ok(!preview.exportNotice)
  assert.equal((await send('deploy',{modId:'AnotherMod',token:preview.token,confirm:true})).ok,false)
  assert.equal((await send('deploy',{token:preview.token})).ok,false)
  assert.equal(launches.length,0)
  assert.deepEqual(await readdir(game),[])
  const {token}=await ok('preview')
  const {run,message}=await ok('deploy',{token,confirm:true})
  assert.equal(run.status,'running',message)
  assert.equal(launches.length,1)
  const restored=await ok('restore',{runId:run.runId,confirm:true})
  assert.equal(restored.run.status,'restored',restored.message)
  assert.deepEqual(await readdir(game),[])
  assert.equal((await send('deploy',{token,confirm:true})).ok,false)
})

test('宿主核实不到游戏时降级，模拟启动失败时回退本轮写入',async t=>{
  const {record,ok,reopen,game,runtime}=await fixture(t,false)
  await record()
  const checkGame=runtime.checkGame
  runtime.checkGame=async()=>{throw Error('missing simulated game')}
  await reopen()
  const unavailable=await ok('preview')
  assert.equal(unavailable.state,'manual')
  assert.ok(unavailable.reason)
  assert.deepEqual(await readdir(game),[])
  runtime.checkGame=checkGame
  let attempts=0
  runtime.launch=async()=>{attempts++;throw Error('mock launch failure')}
  await reopen()
  const preview=await ok('preview')
  assert.equal(preview.state,'preview',preview.reason)
  const {run,message}=await ok('deploy',{token:preview.token,confirm:true})
  assert.equal(attempts,1)
  assert.equal(run.status,'rolled-back',message)
  assert.deepEqual(await readdir(game),[])
  await reopen()
  assert.equal((await ok('read')).run.status,'rolled-back')
})

test('部署、重开宿主和恢复均绑定本次运行，日志不混入上次记录',async t=>{
  const {record,send,ok,reopen,target,installed,launches}=await fixture(t)
  await record()
  const previous=JSON.stringify({id:modId,version:'0.1.0'})
  await mkdir(target,{recursive:true})
  await writeFile(installed('json'),previous)
  await writeFile(installed('dll'),'prior dll')
  for(const index of [1,2]){
    const preview=await ok('preview')
    assert.equal(preview.state,'preview',preview.reason)
    assert.equal(preview.target,target)
    assert.equal(await readFile(installed('dll'),'utf8'),'prior dll')
    const result=await ok('deploy',{token:preview.token,confirm:true,confirmExport:true})
    assert.equal(result.run.status,'running',result.message)
    assert.equal(result.run.revision,preview.revision)
    assert.ok(!Object.hasOwn(result.run,'log'))
    const {runId}=result.run
    assert.equal(launches[index-1].runId,runId)
    await reopen()
    const log=await ok('log',{runId})
    assert.equal(log.text.trim(),'fixture launch '+index,log.message)
    const other=index===2?launches[0].runId:'unrelated'
    assert.equal((await send('log',{runId:other})).ok,false)
    assert.equal((await send('restore',{runId:other,confirm:true})).ok,false)
    assert.equal((await send('restore',{runId})).ok,false)
    const restored=await ok('restore',{runId,confirm:true})
    assert.equal(restored.run.status,'restored',restored.message)
    assert.equal((await send('log',{runId})).ok,false)
    assert.equal(await readFile(installed('dll'),'utf8'),'prior dll')
    assert.equal(await readFile(installed('json'),'utf8'),previous)
    await assert.rejects(readFile(installed('pck')),{code:'ENOENT'})
  }
  assert.notEqual(launches[0].runId,launches[1].runId)
  assert.notEqual(launches[0].log,launches[1].log)
})
