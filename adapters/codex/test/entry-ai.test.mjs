import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,writeFile,mkdir,rm} from 'node:fs/promises'
import path from 'node:path'
import {tmpdir} from 'node:os'
import {createEntryAI} from '../src/entry-ai.mjs'
import {Client} from '@modelcontextprotocol/sdk/client/index.js'
import {InMemoryTransport} from '@modelcontextprotocol/sdk/inMemory.js'
import {createServer} from '../src/server.mjs'
import {createHost} from '../src/host.mjs'
import {app,callStudio} from '../src/client-bridge.mjs'
import {entryCall} from '../src/shell/entry-editor.mjs'
import {workflowFixture} from './fixtures.mjs'

const file='Scripts/Mist.cs',dep='Scripts/Glow.cs',other='Scripts/Hidden.cs'
const source='class Mist {\n  int Points => Glow.Value;\n}\n'
const ref={kind:'cards',name:'雾气',className:'Mist',file}
const cite={id:'src',line:2,quote:'Glow.Value'}
const reply={effects:[{text:'读取亮度',evidence:[cite]}],comparison:[],related:[]}
async function fixture(t,runner=async()=>reply){
  const root=await mkdtemp(path.join(tmpdir(),'entry-ai-'))
  t.after(()=>rm(root,{recursive:true,force:true}))
  await mkdir(path.join(root,'Scripts'))
  await mkdir(path.join(root,'.modstudio/design'),{recursive:true})
  const write=(file,text)=>writeFile(path.join(root,file),text)
  const design=(ids=['a'])=>write('.modstudio/design/workspace.json',JSON.stringify({version:1,
    docs:ids.map(id=>({id,title:'设定'+id,category:'设计',content:'不相关资料\n雾气 3 点\n未选段落'})),
    items:ids.map(id=>({id:'item-'+id,kind:'cards',docId:id,name:'雾气',files:[file],excerpt:'雾气 3 点',line:2}))}))
  await write(file,source)
  await write(dep,'class Glow { public const int Value = 3; }')
  await write(other,'class Hidden {}')
  const current={root,project:{modId:'MistDemo'},scan:{items:[{file,className:'Mist',kind:'card'},
    {file:dep,className:'Glow',kind:'power'},{file:other,className:'Hidden',kind:'power'}]}}
  const reads={fileList:async()=>({files:current.scan.items.map(i=>({path:i.file}))})}
  const calls=[],cache=new Map()
  let queue=Promise.resolve()
  const serial=fn=>queue=queue.catch(()=>{}).then(fn)
  const hooks={}
  const aiRunner=async request=>{calls.push(request);return runner(request)}
  aiRunner.desktop=runner.desktop===true
  const ai=createEntryAI({verifyProject:async()=>{await hooks.beforeVerify?.();return current},serial,aiRunner,
    store:{get:k=>cache.get(k),save:(k,v)=>cache.set(k,v)}})
  const call=(op,body={})=>serial(()=>ai.run(current,{action:'entry-ai-'+op,ref,...body},reads))
  const start=(plan,body)=>call('start',{planId:plan.planId,confirm:true,...body})
  async function result({jobId},entry=ref){
    for(let n=0;n<200;n++){
      const info=await call('read',{jobId,ref:entry})
      if(info.status!=='running')return info
      await new Promise(resolve=>setTimeout(resolve,5))
    }
    assert.fail('任务没有完成')
  }
  return {calls,write,design,call,start,result,ai,cache,current,hooks}
}
test('未确认、无主实现、伪造依赖、换条目、确认前修改均为零发送',async t=>{
  const {call,start,calls,write}=await fixture(t)
  await assert.rejects(call('plan',{ref:{...ref,file:undefined}}),/证据不足/)
  await assert.rejects(call('plan',{dependencies:[other]}))
  const plan=await call('plan')
  await assert.rejects(start(plan,{confirm:false}))
  await assert.rejects(start(plan,{ref:{...ref,className:'Glow'}}))
  await write(file,source+'// changed')
  await assert.rejects(start(plan))
  assert.equal(calls.length,0)
})
test('只发送选定文件和逐字摘录；缓存、证据白名单、取消设计、来源失效',async t=>{
  const {call,start,result,design,calls,write}=await fixture(t,async({prompt})=>{
    const d=JSON.parse(prompt.split('\n').at(-1)).materials.find(m=>m.role==='design')
    const row={name:'亮度',design:'雾气 3 点',actual:'读取亮度',status:'一致',
      evidence:[cite,{id:d?.id,line:2,quote:'雾气 3 点'}]}
    return {...reply,comparison:[row,{...row,evidence:[cite]}],
      related:[{name:'假',text:'不可证实',evidence:[{id:'evil',file:'fake',line:1,quote:'x'}]}],
      effects:[...reply.effects,...[{line:20},{quote:'伪造'}].map(data=>({text:'假',evidence:[{...cite,...data}]}))]}
  })
  await design()
  const plan=await call('plan')
  assert.deepEqual(plan.materials.map(m=>m.role),['source','design'])
  assert.equal(plan.materials[1].text,'雾气 3 点')
  assert.equal(Object.hasOwn(plan.materials[0],'text'),false)
  assert.ok(plan.available.every(m=>!Object.hasOwn(m,'text')))
  assert.equal(plan.available.filter(m=>m.role==='dependency').length,1)
  const job=await start(plan)
  const first=await result(job)
  assert.equal(first.status,'ready')
  const {effects,comparison,related}=first.report
  assert.equal(effects[0].evidence[0].file,file)
  for(const row of [...effects.slice(1),related[0]]){
    assert.match(row.text,/待核实/)
    assert.deepEqual(row.evidence,[])
  }
  assert.equal(comparison[0].status,'一致')
  assert.equal(comparison[0].evidence[1].docId,'a')
  assert.equal(comparison[1].status,'待核实')
  assert.doesNotMatch(calls[0].prompt,/不相关资料|未选段落|Hidden|public const|MistDemo|Scripts\//)
  const hit=await call('plan')
  assert.equal(hit.cached,true)
  assert.deepEqual((await result(await start(hit))).report,first.report)
  assert.equal(calls.length,1)
  const only=await result(await start(await call('plan',{designId:''})))
  assert.deepEqual(only.report.comparison,[])
  await design(['a','b'])
  const multiple=await call('plan')
  assert.equal(multiple.materials.length,1)
  const choice=multiple.available.find(m=>m.role==='design')
  const dependency=multiple.available.find(m=>m.role==='dependency')
  const selected=await call('plan',{designId:choice.id,dependencies:[dependency.id]})
  await result(await start(selected))
  assert.match(calls.at(-1).prompt,/public const/)
  const withDep=await call('plan',{dependencies:[dependency.id]})
  await write(dep,'class Glow{}')
  await assert.rejects(start(withDep))
  await write(file,source+'// edit')
  assert.equal((await result(job)).status,'stale')
})
test('取消、重复确认、迟到回执和切换工程不得复用或串线',async t=>{
  let finish,begin
  const pending=new Promise(resolve=>{finish=resolve}),sent=new Promise(resolve=>{begin=resolve})
  const {call,start,result,calls,cache,ai}=await fixture(t,()=>{begin();return pending})
  const plan=await call('plan')
  const job=await start(plan)
  await assert.rejects(start(plan))
  await sent
  await call('cancel',{jobId:job.jobId})
  assert.equal(calls[0].signal.aborted,true)
  finish(reply)
  assert.equal((await result(job)).status,'cancelled')
  assert.equal(cache.size,0)
  await ai.reset()
  await assert.rejects(call('read',{jobId:job.jobId}))
})
test('确认后发前二次检查，模型回执前再核对，变化时零发送或零缓存',async t=>{
  const f=await fixture(t)
  f.hooks.beforeVerify=()=>f.write(file,source+'// replaced before dispatch')
  const first=await f.result(await f.start(await f.call('plan')))
  assert.equal(first.status,'stale')
  assert.equal(f.calls.length,0)
  delete f.hooks.beforeVerify
  let count=0
  f.hooks.beforeVerify=async()=>{if(++count===2)await f.write(file,source+'// changed in flight')}
  const second=await f.result(await f.start(await f.call('plan')))
  assert.equal(second.status,'stale')
  assert.equal(f.calls.length,1)
  assert.equal(f.cache.size,0)
})

async function switchCli(t,f){
  const home=process.env.CODEX_HOME
  const dir=path.join(f.current.root,'mock-service')
  await mkdir(dir)
  process.env.CODEX_HOME=dir
  t.after(()=>{if(home===undefined)delete process.env.CODEX_HOME;else process.env.CODEX_HOME=home})
  return name=>writeFile(path.join(dir,'config.toml'),'model_provider="'+name+'"')
}
test('DSH 条目分析绑定 CLI 配置，审批、发送及回写时重验，切换后不复用报告',async t=>{
  const f=await fixture(t)
  const update=await switchCli(t,f)
  await update('initial')
  const planned=await f.call('plan')
  assert.equal(Object.hasOwn(planned,'profile'),false)
  await update('changed-before-approval')
  await assert.rejects(f.start(planned),/分析范围已失效/)
  f.hooks.beforeVerify=()=>update('changed-before-send')
  const blocked=await f.result(await f.start(await f.call('plan')))
  assert.equal(blocked.status,'stale')
  assert.equal(f.calls.length,0)
  let count=0
  f.hooks.beforeVerify=async()=>{if(++count===2)await update('changed-before-write')}
  const late=await f.result(await f.start(await f.call('plan')))
  assert.equal(late.status,'stale')
  assert.equal(f.cache.size,0)
  assert.match(f.calls[0].profile,/^[a-f0-9]{64}$/)
  delete f.hooks.beforeVerify
  const accepted=await f.start(await f.call('plan'))
  assert.equal((await f.result(accepted)).status,'ready')
  const hit=await f.call('plan')
  assert.equal(hit.cached,true)
  await update('another-service')
  await assert.rejects(f.start(hit),/分析范围已失效/)
  assert.equal((await f.result(accepted)).status,'stale')
  assert.equal((await f.call('plan')).cached,false)
  assert.equal(f.calls.length,2)
})
test('desktop detail analysis binds the selected model and effort to the task runner',async t=>{
  let captured
  const runner=async input=>{captured=input;return reply}
  runner.desktop=true
  const f=await fixture(t,runner)
  const {call,start,result,calls}=f
  const update=await switchCli(t,f)
  await update('first')
  const settings={model:'gpt-6.1-terra',effort:'xhigh',instruction:''}
  const plan=await call('plan',{settings})
  assert.equal(plan.model,settings.model)
  assert.equal(plan.effort,settings.effort)
  await update('second')
  const job=await start(plan)
  const done=await result(job)
  assert.equal(done.status,'ready')
  assert.equal(captured.settings.model,settings.model)
  assert.equal(captured.settings.effort,settings.effort)
  assert.equal(Object.hasOwn(captured,'profile'),false)
  await update('third')
  assert.equal(calls.length,1)
  assert.equal((await call('plan',{settings:{model:'gpt-6.2-astra',effort:'high'}})).cached,false)
  assert.equal((await call('plan',{settings})).cached,true)
})
test('绝对路径、疑似凭据、替换成无关类不得进入预览；资源 URI 不是磁盘路径',async t=>{
  const {call,write,calls}=await fixture(t)
  for(const suffix of ['C:\\Users\\Example','/home/sample/private','apiKey = "dummy-value"',
    'https://name:pass@example.invalid/path','http://user:part%40rest@example.invalid',
    'Basic dXNlcjpwYXNz','basic dTp4','HTTP BASIC c2FtcGxlOg==']){
    await write(file,source+'// '+suffix)
    await assert.rejects(call('plan'),/凭据/)
  }
  await write(file,'class Unrelated {}')
  await assert.rejects(call('plan'),/证据不足/)
  await write(file,source+'// res://demo/test.png · https://example.invalid/demo · Basic attack')
  assert.ok((await call('plan')).planId)
  await write(dep,'class Glow {} // Basic dXNlcjpwYXNz')
  const excerpt='雾气 https://demo:pass@example.invalid'
  await write('.modstudio/design/workspace.json',JSON.stringify({version:1,
    docs:[{id:'d',category:'设计',title:'设置',content:excerpt}],
    items:[{id:'i',docId:'d',name:'雾气',kind:'cards',files:[file],excerpt}]}))
  await assert.rejects(call('plan'),/凭据/)
  const only=await call('plan',{designId:''})
  const dependency=only.available.find(m=>m.role==='dependency')
  assert.doesNotMatch(JSON.stringify(only),/example\.invalid|dXNlcjpwYXNz/)
  await assert.rejects(call('plan',{designId:'',dependencies:[dependency.id]}),/凭据/)
  assert.equal(calls.length,0)
})
for(const kind of ['mechanism','monsterRule'])test(kind+'：共用文件不共享设计或依赖，其他条目的有效编号也不得串用',async t=>{
  const {write,call,start,result,calls}=await fixture(t)
  const a={kind,name:'白雾',file,docId:'a',designId:'mist',files:[file,other]}
  const b={kind,name:'微光',file,docId:'b',designId:'glow',files:[file,dep]}
  await write('.modstudio/design/workspace.json',JSON.stringify({version:1,
    docs:[a,b].map(m=>({id:m.docId,title:m.name,category:'设计',content:m.name+'示例'})),
    items:[a,b].map(m=>({id:m.designId,docId:m.docId,kind,name:m.name,excerpt:m.name+'示例',files:m.files}))}))
  const second=await call('plan',{ref:b})
  const foreign=second.available.find(m=>m.role==='design'&&m.label.includes(b.name))
  const otherDep=second.available.find(m=>m.role==='dependency'&&m.label===dep)
  assert.ok(foreign&&otherDep)
  await assert.rejects(call('plan',{ref:a,designId:foreign.id}))
  await assert.rejects(call('plan',{ref:a,dependencies:[otherDep.id]}))
  await assert.rejects(call('plan',{ref:{...a,docId:b.docId}}))
  const selected=await call('plan',{ref:a})
  assert.deepEqual(selected.available.filter(m=>m.role==='dependency').map(m=>m.label),[other])
  assert.equal(selected.materials[1].text,'白雾示例')
  assert.doesNotMatch(JSON.stringify(selected),/微光|Glow\.cs/)
  const only=await call('plan',{ref:a,designId:''})
  assert.ok(only.materials.every(m=>m.role==='source'&&!Object.hasOwn(m,'text')))
  const finished=await result(await start(only,{ref:a}),a)
  assert.equal(finished.status,'ready')
  assert.equal(calls.length,1)
  assert.doesNotMatch(calls[0].prompt,/微光|白雾|public const|class Hidden/)
})
test('UI entryCall 经 MCP 界面桥和真实隔离宿主：核对设计，取消对照后只发主实现，可读取和取消',async t=>{
  const f=await workflowFixture()
  t.after(()=>rm(f.home,{recursive:true,force:true}))
  const sent=[]
  const aiRunner=async({prompt,signal})=>{
    sent.push(JSON.parse(prompt.split('\n').at(-1)))
    if(sent.length===1)return reply
    return new Promise(resolve=>signal.addEventListener('abort',()=>resolve(reply),{once:true}))
  }
  await writeFile(path.join(f.project,file),source.replace('class Mist','public class Mist : CustomCardModel'))
  const studio=await createHost({...f.config,aiRunner},f.load)
  const server=createServer({studio,html:''}),client=new Client({name:'fixture',version:'1.0.0'})
  const [back,front]=InMemoryTransport.createLinkedPair()
  await server.connect(back)
  await client.connect(front)
  t.after(async()=>{await client.close();await server.close()})
  t.mock.method(app,'callServerTool',args=>client.callTool(args))
  const api=async(action,payload)=>{
    const data=await (await callStudio(action,payload)).json()
    assert.ok(data.ok,data.error?.message)
    return data
  }
  const ctx={api,state:await api('state',{})}
  const linked={...ref,docId:'one',designId:'item'}
  const act=(action,payload)=>entryCall(ctx,linked,action,payload)
  const record={kind:'design',name:'workspace'}
  const {revision}=await act('project-record-read',record)
  await act('project-design-save',{...record,revision,value:{version:1,
    docs:[{id:'one',category:'设计',title:'测试',content:'雾气 3 点\n机密段落'}],
    items:[{id:'item',docId:'one',name:'雾气',kind:'cards',files:[file],excerpt:'雾气 3 点'}]}})
  const options={dependencies:[],primary:file}
  const initial=await act('entry-ai-plan',options)
  assert.equal(initial.materials[1].text,'雾气 3 点')
  const plan=await act('entry-ai-plan',{...options,designId:''})
  assert.equal(plan.materials.length,1)
  assert.doesNotMatch(JSON.stringify(plan),/机密段落|雾气 3 点|class Mist/)
  const start=({planId})=>act('entry-ai-start',{planId,confirm:true})
  const {jobId}=await start(plan)
  let info
  for(let i=0;i<100;i++){
    info=await act('entry-ai-read',{jobId})
    if(info.status!=='running')break
    await new Promise(resolve=>setTimeout(resolve,10))
  }
  assert.equal(info.status,'ready',info.message)
  assert.equal(info.report.effects[0].evidence[0].file,file)
  assert.deepEqual(info.report.comparison,[])
  assert.deepEqual(sent[0].materials.map(m=>m.role),['source'])
  assert.doesNotMatch(JSON.stringify(sent),/机密段落|雾气 3 点/)
  const again=await start(await act('entry-ai-plan',{...options,designId:'',force:true}))
  assert.equal((await act('entry-ai-cancel',{jobId:again.jobId})).status,'cancelled')
})
test('机制：只允许已关联的主实现与单独勾选的辅助文件',async t=>{
  const {write,call,start,result,calls}=await fixture(t)
  const linked={kind:'mechanism',name:'气流',file,docId:'one',designId:'wind',files:[file,dep]}
  await write('.modstudio/design/workspace.json',JSON.stringify({version:1,
    docs:[{id:'one',title:'测试',category:'设计',content:'气流 3'}],
    items:[{id:'wind',docId:'one',kind:'mechanism',name:'气流',excerpt:'气流 3',files:[file,dep]}]}))
  await assert.rejects(call('plan',{ref:{...linked,file:other}}))
  await assert.rejects(call('plan',{ref:linked,primary:dep}))
  const plan=await call('plan',{ref:linked,primary:file,designId:''})
  assert.equal(plan.available.filter(m=>m.role==='dependency').length,1)
  const {jobId}=await start(plan,{ref:linked})
  await assert.rejects(call('read',{jobId}))
  assert.equal((await result({jobId},linked)).status,'ready')
  assert.doesNotMatch(calls[0].prompt,/public const|气流 3/)
})
test('重新核对作废旧计划，强制刷新仍需确认；异常不携带工程或提示词',async t=>{
  let fail=false
  const f=await fixture(t,async()=>{
    if(fail)throw Error('private content')
    return reply
  })
  const first=await f.call('plan')
  const fresh=await f.call('plan')
  await assert.rejects(f.start(first))
  assert.equal(f.calls.length,0)
  assert.equal((await f.result(await f.start(fresh))).status,'ready')
  const force=await f.call('plan',{force:true})
  assert.equal(force.cached,false)
  assert.equal(f.calls.length,1)
  fail=true
  const failed=await f.result(await f.start(force))
  assert.equal(failed.status,'error')
  assert.doesNotMatch(failed.message,/private content/)
  assert.equal(f.calls.length,2)
})

test('工程结构的未关联源码可以只读预览，禁止夹带设计或其他路径',async t=>{
  const {call,calls}=await fixture(t)
  const ref={kind:'file',name:'Mist.cs',file}
  const plan=await call('plan',{ref})
  assert.ok(plan.planId)
  await assert.rejects(call('plan',{ref:{...ref,file:'Missing.cs'}}))
  await assert.rejects(call('plan',{ref:{...ref,designId:'forged'}}))
  assert.equal(calls.length,0)
})

test('DSH 条目解析在 CLI 启动前再次核对材料，过期后不发送、不缓存',async t=>{
  let sent=0
  const f=await fixture(t,async args=>{
    await f.write(file,source+'// edited during preflight')
    await args.beforeSend()
    sent++
    return reply
  })
  const result=await f.result(await f.start(await f.call('plan')))
  assert.equal(result.status,'stale')
  assert.equal(f.calls[0].purpose,'analysis')
  assert.equal(sent,0)
  assert.equal(f.cache.size,0)
})
