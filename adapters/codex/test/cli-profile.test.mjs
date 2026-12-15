import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync,readdirSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {EventEmitter} from 'node:events'
import {PassThrough} from 'node:stream'
import {createAiRunner} from '../src/ai-runner.mjs'
import {cliProfile,mcpOverrides} from '../src/cli-profile.mjs'
import {selection,currentPageKey,pageKey} from '../src/recognition-cache.mjs'
import {verifyCliSources} from '../src/cli-workflow.mjs'
import {designDigest} from '../src/shell/design-model.mjs'
import {empty,mcpList} from './cli-profile-fixture.mjs'

function local(t){
  const prev=process.env.CODEX_HOME
  const home=mkdtempSync(join(tmpdir(),'studio-virtual-service-'))
  process.env.CODEX_HOME=home
  t.after(()=>{if(prev===undefined)delete process.env.CODEX_HOME;else process.env.CODEX_HOME=prev})
  const service=id=>writeFileSync(join(home,'config.toml'),'model_provider="'+id+'"\n')
  service('example')
  return {home,service}
}

const table=status=>[
  'Name       Command  Args   Env  Cwd  Status    Auth',
  'trial      echo     sample -    -    '+status+'  Unsupported',
  'inactive   echo     -      -    -    disabled  Unsupported',
  '',
  'Name       Url                        Bearer Token Env Var  Status    Auth',
  'remote-1   http://127.0.0.1:1234/mcp  -                     '+status+'  Unknown',
].join('\r\n')
const request={prompt:'虚拟样例',schema:{type:'object'}}
test('CLI 自行选服务，逐项关停 MCP 并复核后才交给 exec，保留沙箱和工具限制',async t=>{
  const {home}=local(t)
  const calls=[]
  const run=createAiRunner({executable:()=> 'fake',launch(binary,args,opts){
    calls.push(args)
    assert.equal(opts.env.CODEX_HOME,home)
    assert.equal(opts.shell,false)
    assert.deepEqual(readdirSync(opts.cwd),[])
    if(calls.length<=2){
      assert.deepEqual(args.slice(-2),['mcp','list'])
      assert.deepEqual(args.slice(0,2),['--disable','plugins'])
      assert.deepEqual(opts.stdio,['ignore','pipe','ignore'])
      return mcpList(table(calls.length===1?'enabled':'disabled'))
    }
    const child=new EventEmitter()
    for(const name of ['stdout','stdin','stderr'])child[name]=new PassThrough()
    setImmediate(()=>{
      assert.equal(child.stdin.read().toString(),request.prompt)
      child.stdout.end('{}')
      child.emit('close',0)
    })
    return child
  }})
  assert.deepEqual(await run(request),{})
  assert.equal(calls.length,3)
  for(const args of calls){
    assert.doesNotMatch(args.join(' '),/--ignore-user-config|model_provider=|--json|虚拟样例|127\.0\.0\.1/)
  }
  for(const args of calls.slice(1))for(const name of ['trial','inactive','remote-1']){
    const i=args.indexOf('mcp_servers.'+name+'.enabled=false')
    assert.equal(args[i-1],'-c')
  }
  const args=calls[2]
  assert.equal(args[args.indexOf('--sandbox')+1],'read-only')
  for(const flag of ['--ephemeral','--strict-config','web_search="disabled"','notify=[]','otel.log_user_prompt=false'])
    assert.ok(args.includes(flag))
  for(const feature of ['plugins','hooks','apps','shell_tool','multi_agent','unified_exec'])
    assert.equal(args[args.indexOf(feature)-1],'--disable')
})

test('列表不可解析、状态未关、清单漂移、配置更换和非零退出均不发送或泄露诊断',async t=>{
  const {service}=local(t)
  for(const problem of ['unknown','exit','dotted','still-on','changed','profile']){
    const calls=[]
    const run=createAiRunner({executable:()=> 'fake',launch(binary,args){
      calls.push(args)
      if(problem==='unknown')return mcpList('sample-private-content')
      if(problem==='exit')return mcpList(empty,1)
      if(problem==='dotted')return mcpList(table('enabled').replace('trial','a.b  '))
      if(calls.length===1)return mcpList(table('enabled'))
      if(problem==='profile')service('another-example')
      return mcpList(problem==='changed'?empty:table(problem==='still-on'?'enabled':'disabled'))
    }})
    await assert.rejects(run(request),error=>/MCP|配置已变化/.test(error.message)&&
      !/private|127\.0\.0\.1|another-example|虚拟样例/.test(error.message))
    assert.ok(calls.length<=2&&calls.every(args=>args.at(-1)==='list'))
  }
})

test('中止 CLI 清单核对后停止进程，不继续复查',async t=>{
  local(t)
  const controller=new AbortController(),child=mcpList()
  const pending=mcpOverrides({binary:'fake',launch:()=>child,signal:controller.signal,profile:cliProfile()})
  controller.abort()
  await assert.rejects(pending,/已取消/)
  assert.equal(child.stopped,true)
})

test('修改本地配置隔离新缓存、原计划和断点，旧结果仍可复核，DSH 会话不受影响',async t=>{
  const {home,service}=local(t)
  const root='fixture',modId='Test',doc={id:'a',title:'示例',category:'设计',content:'卡牌'}
  const w={docs:[doc]},docIds=[doc.id],digest=await designDigest(w,docIds)
  const plan=model=>selection({root,project:{modId}},{modId,docIds,mode:'deep',transport:'cli',
    cliAvailable:true,designDigest:digest,settings:{model,effort:'medium',instruction:''}},w,{root,requests:[]})
  const before=await plan('gpt-6.1-sol'),dsh=await plan('dsh-native')
  const req={...before.options,inputs:before.inputs}
  assert.match(req.settings.profile,/^[a-f0-9]{64}$/)
  assert.ok(!JSON.stringify(req).includes(JSON.stringify(home).slice(1,-1)))
  assert.deepEqual(verifyCliSources(root,req,w),[doc])
  const {profile,...legacy}=req.settings
  const old={...req,settings:legacy}
  assert.notEqual(currentPageKey(root,modId,doc,old,w),before.inputs[0].key)
  assert.equal(currentPageKey(root,modId,doc,old,w),pageKey(root,modId,doc,legacy,req.mode,digest))
  assert.throws(()=>verifyCliSources(root,old,w),/配置已变化/)
  service('different-example')
  const after=await plan('gpt-6.1-sol')
  assert.notEqual(before.signature,after.signature)
  assert.notEqual(before.inputs[0].key,after.inputs[0].key)
  assert.equal(currentPageKey(root,modId,doc,req,w),before.inputs[0].key)
  assert.throws(()=>verifyCliSources(root,req,w),/配置已变化/)
  assert.equal(dsh.signature,(await plan('dsh-native')).signature)
})
