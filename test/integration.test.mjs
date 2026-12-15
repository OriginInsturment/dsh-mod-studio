import {test} from 'node:test'
import assert from 'node:assert/strict'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {readFile,writeFile,realpath,mkdtemp,rm} from 'node:fs/promises'
import {start} from '../server.mjs'
import {callBridge} from '../client.mjs'
import {broker} from '../broker.mjs'
import {routes} from '../routes.mjs'
import {apply} from '../index.mjs'
import {serveMcp} from '../mcp.mjs'
import {PassThrough,Readable} from 'node:stream'

const inspect=async()=>({codex:{available:true,models:[]},dsh:{available:true,background:true,models:[]}})
async function local(t){
  const root=await realpath(await mkdtemp(join(tmpdir(),'bridge-integration-')))
  t.after(()=>rm(root,{recursive:true,force:true}))
  return root
}
const submit={action:'submit',id:'request-001',request:'示例文本',project:'example',mode:'text',display:'background',layer:'chat'}
test('MCP → 本机 HTTP → 逐项审批 → 虚拟模型，跨工程和跨来源查询拒绝',async t=>{
  const root=await local(t)
  let count=0
  const service=await start({},{root,overrides:{inspect,run:async (host,opts)=>{
    assert.equal(host,'dsh');count++;return opts.prompt
  }}})
  try{
    const url='http://127.0.0.1:'+service.port
    const panel=(await readFile(join(root,'panel.html'),'utf8')).match(/#([a-f0-9]{64})/)[1]
    const headers={'X-Bridge-Panel':panel,'Content-Type':'application/json','X-Bridge':'panel'}
    const state=()=>fetch(url+'/api/state',{headers}).then(r=>r.json())
    const action=body=>fetch(url+'/api/action',{method:'POST',headers,body:JSON.stringify(body)})
    assert.equal((await fetch(url+'/api/state')).status,403)
    assert.equal((await fetch(url+'/api/state',{headers:{...headers,origin:'https://example.org'}})).status,403)
    const mcp=async input=>{
      const request=[{jsonrpc:'2.0',method:'initialize',id:1,params:{protocolVersion:'2025-06-18'}},
        {jsonrpc:'2.0',method:'tools/call',id:2,params:{name:'bridge_to_dsh',arguments:input}}]
      const out=new PassThrough()
      let data=''
      out.on('data',c=>data+=c)
      await serveMcp(Readable.from(request.map(m=>JSON.stringify(m)+'\n')),out,a=>callBridge(a,root))
      const response=JSON.parse(data.trim().split('\n').at(-1)).result
      assert.equal(response.isError,false,JSON.stringify(response))
      return JSON.parse(response.content[0].text)
    }
    assert.equal((await mcp(submit)).status,'pending')
    assert.equal(count,0)
    const [task]=(await state()).tasks
    const {id,revision}=task
    await assert.rejects(service.queue.rpc('dsh',{action:'get',id,project:'example'}))
    await assert.rejects(callBridge({action:'cancel',id,project:'wrong'},root))
    assert.equal((await action({action:'approve',id})).status,400)
    assert.ok((await action({action:'approve',id,revision})).ok)
    assert.equal((await mcp({action:'wait',id,project:'example'})).result,'示例文本')
    assert.equal((await mcp(submit)).status,'completed')
    assert.equal(count,1)
    assert.ok(!(await readFile(join(root,'tasks.json'),'utf8')).includes('示例文本'))
  }finally{await service.close()}
})
test('反向技能与改动提案需要两次不同的批准，保存前复核基线',async t=>{
  const root=await local(t)
  const file=join(root,'note.txt'),skill=join(root,'SKILL.md')
  await writeFile(file,'old')
  await writeFile(skill,'---\nname: summary\n---\n摘录关键点')
  const cfg={projects:{example:{root,files:['note.txt']}},codex:{skills:{summary:skill}}}
  const b=broker(routes({},cfg,{inspect,run:async(to,{prompt,mode})=>{
    assert.equal(to,'codex');assert.match(prompt,/摘录关键点/);assert.equal(mode,'text')
    return JSON.stringify({summary:'更新',change:{file:'note.txt',content:'new'}})
  }}),join(root,'data.json'))
  const args={...submit,layer:'skill',target:'summary',mode:'agent'}
  await b.rpc('dsh',args,'a')
  const [first]=(await b.state()).tasks
  await assert.rejects(b.action({...first,action:'approve'}))
  await b.action({action:'settings',settings:{...(await b.state()).settings,allowAgent:true}})
  await b.action({...first,action:'approve'})
  const query={id:first.id,action:'wait',project:'example'}
  await assert.rejects(b.rpc('dsh',query,'b'))
  assert.equal((await b.rpc('dsh',query,'a')).status,'preview')
  assert.equal(await readFile(file,'utf8'),'old')
  const [preview]=(await b.state()).tasks
  assert.match(preview.preview,/old/);assert.match(preview.preview,/new/)
  await assert.rejects(b.action({...first,action:'apply'}))
  await b.action({...preview,action:'apply'})
  assert.equal(await readFile(file,'utf8'),'new')
  const reload=broker(routes({},cfg,{inspect}),join(root,'data.json'))
  assert.equal((await reload.rpc('dsh',query,'a')).applied,true)
})
test('直接工具不调用模型且不可越过开关',async()=>{
  const b=broker(routes({},{},{inspect,run:()=>assert.fail()}))
  await b.rpc('dsh',{...submit,layer:'tool',mode:'agent',display:'direct',target:'bridge_status',request:'{}'})
  const [task]=(await b.state()).tasks
  await assert.rejects(b.action({...task,action:'approve'}))
  await b.action({action:'settings',settings:{...(await b.state()).settings,allowTools:true}})
  await b.action({...task,action:'approve'})
  const job=await b.rpc('dsh',{id:task.id,project:'example',action:'wait'})
  assert.equal(JSON.parse(job.result).available,true)
})
test('DSH 生命周期注册入口存在',()=>assert.equal(typeof apply,'function'))
test('同一数据目录不能同时运行两个服务',async t=>{
  const root=await local(t)
  const first=await start({},{root,overrides:{inspect}})
  try {
    await assert.rejects(async()=>{
      const extra=await start({},{root,overrides:{inspect}})
      await extra.close()
    })
  }finally{await first.close()}
})
test('仅按已配置的 DSH Skill 来源读取，不能加载其他来源',async()=>{
  const row={provider:'demo',source:'runtime',name:'sample',invocation:{modelInvocable:true},content:'仅提炼要点'}
  const skills={list:async()=>[row],get:async()=>row}
  const config={dsh:{skills:{extract:{provider:'demo',source:'runtime',name:'sample',textOnly:true}}}}
  const r=routes({skills},config,{inspect,run:async(_,args)=>args.prompt})
  const task={...submit,layer:'skill',target:'extract',to:'dsh'}
  const signal=new AbortController().signal
  assert.match((await r.execute(task,signal)).text,/仅提炼要点/)
  row.provider='different'
  await assert.rejects(r.execute(task,signal),/不可用/)
})
test('写入中断恢复为未知，不再允许再次提交写入',async t=>{
  const file=join(await local(t),'tasks.json')
  await writeFile(file,JSON.stringify({settings:{enabled:true},tasks:[{id:'testing_3',status:'applying'}]}))
  const b=broker(routes({},{},{inspect}),file)
  assert.equal((await b.state()).tasks[0].status,'unknown')
})
