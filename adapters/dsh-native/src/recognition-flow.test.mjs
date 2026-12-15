import test from 'node:test'
import assert from 'node:assert/strict'
import {readdir} from 'node:fs/promises'
import {join} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {workflowFixture} from '../../codex/test/fixtures.mjs'
import {designDigest} from '../../codex/src/shell/design-model.mjs'
import {createHost,recognitionProviders} from './native-host.mjs'

const doc={id:'virtual-card',title:'虚拟稿',category:'设计',content:'## 卡牌\n### 雾灯\n白卡 1费 技能\n获得5点格挡。'}
const card={kind:'cards',name:'雾灯',line:2,end:4,parts:[],fields:[
  {key:'englishName',line:2,value:'Mist Lantern'},
  {key:'rarity',line:3,value:'白卡'},{key:'cost',line:3,value:'1'},{key:'type',line:3,value:'技能'},
  {key:'block',line:4,value:'5'},{key:'description',line:4,value:'获得5点格挡。'}
]}
const record={kind:'design',name:'workspace'}
const native='dsh-native', cli='gpt-6.1-sol'

function reply(schema) {
  const p=schema.properties
  if(p.terms)return ['index',{terms:[],categories:[],dependencies:[],themes:[]}]
  if(p.add)return ['audit',{remove:[],replace:[],add:[]}]
  const fields=p.items.items.properties, kinds=fields.kind.enum
  const role=kinds.includes('cards')?kinds.includes('mechanism')?'extract':'cards':
    kinds.includes('mechanism')?'mechanics':'other'
  return [role,{items:kinds.includes('cards')?[fields.behaviors?{...card,behaviors:[]}:card]:[]}]
}

// Only the DSH event source and CLI runner are simulated. Keep the host,
// stage validation, private ledger and review actions on the real path.
async function setup(t,{hold=false,codex=false}={}) {
  const f=await workflowFixture()
  const sessions=new Map(),calls=[],aborted=[],released=[],completed=[]
  const late=Promise.withResolvers()
  const api={
    create({cwd}){
      assert.notEqual(cwd,f.project)
      const sessionId='isolated-'+sessions.size
      sessions.set(sessionId,{cwd})
      return {sessionId}
    },
    prompt({sessionId,requestId,content}){
      const text=content[0].text
      assert.match(text,/雾灯/)
      const schema=JSON.parse(text.split('\n').find(line=>line.startsWith('{"type":"object"')))
      const [role,answer]=reply(schema)
      if(role==='audit')assert.equal(completed.length,calls.includes('index')?2:3)
      Object.assign(sessions.get(sessionId),{requestId,role,answer})
      calls.push(role)
      return {accepted:true}
    },
    async wait(){
      if(hold)await late.promise
      return {reason:'idle',state:{cursor:3}}
    },
    events({address:{sessionId}}){
      const {requestId,role,answer}=sessions.get(sessionId)
      completed.push(role)
      return {cursor:3,hasMore:false,records:[
        {event:{type:'user/message',seq:1,data:{source:{kind:'user',rpcId:requestId}}}},
        {event:{type:'assistant/message',surfaceOp:'append',seq:2,data:{turn:1,message:{
          content:[{type:'text',text:JSON.stringify(answer)}]}}}},
        {event:{type:'turn/end',seq:3,data:{turn:1,reason:{kind:'completed'}}}}
      ]}
    }
  }
  const agents={get:id=>({id,ctx:{tools:{
    restrict:()=>()=>released.push(id),guard:()=>()=>{}
  }},whenIdle(){},cancel(reason,opts){aborted.push({id,opts})}})}
  const runner={login:()=>calls.push('login'),run:({settings,schema})=>{
    assert.equal(settings.model,cli)
    calls.push('cli')
    return reply(schema)[1]
  }}
  if(!codex)runner.native=recognitionProviders({sessionController:api,agents}).native
  const host=await createHost({...f.config,recognitionCli:runner},f.load)
  await host.agent({action:'open',project:f.project})
  const dispatch=async(action,args={})=>(await host.dispatch(action,
    {projectRoot:f.project,modId:'ExampleMod',...args})).body
  const call=async(action,args)=>{
    const body=await dispatch(action,args)
    assert.ok(body.ok,action+' '+body.error?.message)
    return body
  }
  const value={version:1,items:[],docs:[doc]},docIds=[doc.id]
  await call('project-design-save',{...record,value,revision:(await call('project-record-read',record)).revision})
  const digest=await designDigest(value,docIds)
  const options=(mode,model=native)=>({mode,docIds,designDigest:digest,transport:'cli',
    settings:{model,effort:'medium',instruction:''},force:false,combine:false})
  async function start(mode,model){
    const opts=options(mode,model)
    const before=calls.length
    const {planId}=await call('review-ai-plan',opts)
    assert.equal(calls.length,before)
    const {jobId}=await call('review-ai-start',{...opts,planId,confirm:true})
    return {jobId,planId,confirm:true}
  }
  t.after(()=>{late.resolve()})
  const design=async()=>(await call('project-record-read',record)).value
  return {call,dispatch,start,design,options,late,calls,sessions,completed,released,aborted,project:f.project}
}
async function until(read){
  for(let i=0;i<250;i++){
    const result=await read()
    if(result)return result
    await delay(20)
  }
  assert.fail('模拟识别超时')
}
async function ready(f){
  return until(async()=>{
    const job=await f.call('review-ai-read')
    if(job.status==='running')return
    assert.equal(job.status,'ready',JSON.stringify(job))
    assert.equal(job.count,1)
    return job
  })
}
for(const mode of ['deep','team'])test('DSH '+mode+' 独立阶段、终审、确认导入和防重复',async t=>{
  const f=await setup(t)
  await f.start(mode)
  const {batchId}=await ready(f)
  if(mode==='deep')assert.deepEqual(f.calls,['index','extract','audit'])
  else {
    assert.deepEqual(f.calls.slice(0,-1).sort(),['cards','mechanics','other'])
    assert.equal(f.calls.at(-1),'audit')
  }
  assert.equal(new Set([...f.sessions.values()].map(s=>s.cwd)).size,f.calls.length)
  assert.deepEqual(f.released.sort(),[...f.sessions.keys()].sort())
  const view=await f.call('review-inspect',{batchId})
  assert.equal(view.rows.length,1)
  const args={token:view.token,decisions:[{id:view.rows[0].id}]}
  assert.equal((await f.dispatch('review-apply',{...args,confirm:false})).ok,false)
  assert.deepEqual((await f.design()).items,[])
  const applied=await f.call('review-apply',{...args,confirm:true})
  assert.equal(applied.drafts.cards.length,1,JSON.stringify(applied.report))
  const [saved]=applied.drafts.cards
  assert.equal(saved.title,'雾灯')
  assert.equal(saved.cost,1)
  assert.equal(saved.block,5)
  assert.equal((await f.design()).items.length,1)
  assert.equal((await f.dispatch('review-apply',{...args,confirm:true})).ok,false)
  assert.equal((await f.call('state')).drafts.cards.length,1)
  assert.deepEqual(await readdir(join(f.project,'Scripts')),[])
})
test('DSH 原生和 CLI 各自复用最近识别，切换渠道时不串用缓存',async t=>{
  const f=await setup(t)
  for(const model of [native,native,cli,cli,native]){
    await f.start('quick',model)
    await ready(f)
  }
  assert.deepEqual(f.calls,['extract','login','cli','extract'])
  assert.equal(f.sessions.size,2)
})
test('Codex 不接收 DSH 会话保留值',async t=>{
  const f=await setup(t,{codex:true})
  const result=await f.dispatch('review-ai-plan',f.options('quick'))
  assert.equal(result.ok,false)
  assert.match(result.error.message,/不支持 DSH/)
  assert.deepEqual(f.calls,[])
})
test('DSH 并行三组取消后拒收迟到结果、清空队列并解除隔离',async t=>{
  const f=await setup(t,{hold:true})
  const id=await f.start('team')
  await until(()=>f.calls.length===3)
  assert.equal((await f.call('review-ai-cancel',id)).status,'cancelled')
  f.late.resolve()
  await until(()=>f.released.length===3)
  assert.deepEqual(f.aborted.map(row=>row.id).sort(),[...f.sessions.keys()].sort())
  assert.ok(f.aborted.every(row=>row.opts.keepInbox===false))
  assert.deepEqual(f.completed,[])
  assert.equal((await f.call('review-ai-read')).status,'cancelled')
  assert.deepEqual((await f.call('review-state')).batches,[])
  assert.deepEqual((await f.design()).items,[])
})
