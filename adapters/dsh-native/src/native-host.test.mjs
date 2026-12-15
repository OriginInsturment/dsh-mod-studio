import test from 'node:test'
import assert from 'node:assert/strict'
import {setTimeout as delay} from 'node:timers/promises'
import {workflowFixture} from '../../codex/test/fixtures.mjs'
import {docs,answer} from '../../codex/test/public-rule-fixture.mjs'
import {designDigest} from '../../codex/src/shell/design-model.mjs'
import {createHost,recognitionProviders} from './native-host.mjs'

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
