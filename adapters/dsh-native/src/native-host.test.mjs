import test from 'node:test'
import assert from 'node:assert/strict'
import {setTimeout as delay} from 'node:timers/promises'
import {workflowFixture} from '../../codex/test/fixtures.mjs'
import {docs,answer} from '../../codex/test/public-rule-fixture.mjs'
import {designDigest} from '../../codex/src/shell/design-model.mjs'
import {createHost,recognitionProviders,implementationProvider} from './native-host.mjs'

test('DSH confirms before sending, uses isolated session, returns a review without importing',async()=>{
  const f=await workflowFixture()
  let sent=0,rpcId
  const api={
    create({cwd}){assert.notEqual(cwd,f.project);return {sessionId:'session1'}},
    prompt(req){
      sent++
      assert.ok(req.content[0].text.includes('JSON Schema'))
      rpcId=req.requestId
      return {accepted:true}
    },
    wait:()=>({reason:'idle',state:{cursor:4}}),
    events:()=>({cursor:4,hasMore:false,records:[
      {event:{type:'user/message',seq:1,data:{source:{kind:'user',rpcId}}}},
      {event:{type:'assistant/message',surfaceOp:'append',seq:2,data:{turn:1,message:{content:[
        {type:'text',text:JSON.stringify({items:answer.documents[1].items.slice(0,1).map(({behaviors,...item})=>item)})}
      ]}}}},
      {event:{type:'turn/end',seq:3,data:{turn:1,reason:{kind:'completed'}}}}
    ]}),cancel(){}
  }
  const agent={id:'session1',ctx:{tools:{restrict:()=>()=>{},guard:()=>()=>{}}},whenIdle(){},cancel(){}}
  const providers=recognitionProviders({sessionController:api,agents:{get:()=>agent}})
  const reject=()=>assert.fail('unexpected CLI')
  const host=await createHost({...f.config,setDataRoot:()=>{},recognitionCli:{native:providers.native,login:reject,run:reject}},f.load)
  await host.agent({action:'open',project:f.project})
  async function call(action,args={}){
    const {body}=await host.dispatch(action,{projectRoot:f.project,modId:'ExampleMod',...args})
    assert.ok(body.ok,JSON.stringify(body.error))
    return body
  }
  const value={version:1,items:[],docs:[docs[1]]},docIds=[docs[1].id]
  const record={kind:'design',name:'workspace'}
  const {revision}=await call('project-record-read',record)
  await call('project-design-save',{...record,value,revision})
  const opts={mode:'quick',docIds,designDigest:await designDigest(value,docIds),transport:'cli',
    settings:{model:'dsh-native',effort:'medium',instruction:''},force:false,combine:false}
  const {planId}=await call('review-ai-plan',opts)
  assert.equal(sent,0)
  await call('review-ai-start',{...opts,planId,confirm:true})
  let job
  for(let i=0;i<150;i++){
    job=await call('review-ai-read')
    if(job.status!=='running')break
    await delay(20)
  }
  assert.equal(job.status,'ready',JSON.stringify(job))
  assert.equal(job.count,1)
  assert.equal(sent,1)
  assert.deepEqual((await call('project-record-read',record)).value.items,[])
})

test('DSH 原生写入收取隔离会话 JSON，发前复验且不复用桌面聊天',async()=>{
  const {implementationSchema}=await import('../../codex/src/implementation-diff.mjs')
  const controller=new AbortController()
  const calls=[]
  const reply={replacements:[{before:'return false;',after:'return true;'}],explanation:'示例',notes:[]}
  let rpcId
  const api={
    create({cwd}){assert.notEqual(cwd,process.cwd());calls.push('create');return {sessionId:'new'}},
    prompt({sessionId,requestId,content}){
      assert.equal(sessionId,'new')
      assert.match(content[0].text,/提出 C# 代码建议/)
      assert.doesNotMatch(content[0].text,/privateThread|privatePath|creation_studio_ai_task/)
      calls.push('prompt')
      rpcId=requestId
      return {accepted:true}
    },
    wait:()=>({reason:'idle',state:{cursor:4}}),
    events:()=>({cursor:4,hasMore:false,records:[
      {event:{type:'user/message',seq:1,data:{source:{kind:'user',rpcId}}}},
      {event:{type:'assistant/message',surfaceOp:'append',seq:2,data:{turn:1,message:{content:[
        {type:'text',text:JSON.stringify(reply)}
      ]}}}},
      {event:{type:'turn/end',seq:3,data:{turn:1,reason:{kind:'completed'}}}}
    ]})
  }
  const agent={id:'new',ctx:{tools:{restrict:({allow})=>{assert.deepEqual(allow,[]);calls.push('restrict');return ()=>{}},
    guard:()=>()=>{}}},whenIdle(){},cancel(){}}
  const runner=implementationProvider({...recognitionProviders({sessionController:api,agents:{get:()=>agent}}),
    login:()=>assert.fail('unexpected CLI login'),run:()=>assert.fail('unexpected CLI run')})
  runner.check('dsh')
  const result=await runner({executor:'dsh',settings:{model:'dsh-native',effort:'medium'},schema:implementationSchema,
    signal:controller.signal,prompt:'仅本次材料',threadId:'privateThread',root:'privatePath',beforeSend:()=>calls.push('verify')})
  assert.deepEqual(result,reply)
  assert.deepEqual(calls,['verify','create','restrict','verify','prompt'])
  const selection={provider:'fixture',model:'one',reasoningEffort:'high'}
  agent.model={current:()=>({...selection,model:'two'})}
  const bound=implementationProvider(recognitionProviders({sessionController:api,agents:{get:()=>agent},agentDefaultModel:{currentSelection:()=>selection}}))
  await assert.rejects(bound({executor:'dsh',nativeSelection:selection,settings:{model:'dsh-native',effort:'medium'},
    schema:implementationSchema,signal:controller.signal,prompt:'仅本次材料',beforeSend:()=>{}}),/模型或推理强度已变化/)
  assert.equal(calls.filter(x=>x==='prompt').length,1)
  assert.throws(()=>implementationProvider(recognitionProviders({})).check('dsh'),/普通 DSH 会话接口不可用/)
})
