import assert from 'node:assert/strict'
import test from 'node:test'
import {mkdir,readFile} from 'node:fs/promises'
import path from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {workflowFixture} from './fixtures.mjs'
import {docs,answer} from './public-rule-fixture.mjs'
import {createHost} from '../src/host.mjs'
import {designDigest} from '../src/shell/design-model.mjs'
import {createDesktopTasks} from '../src/desktop-tasks.mjs'

for(const parallel of ['off','document','category'])for(const mode of ['quick','deep']){
  test('桌面聊天 '+mode+' '+parallel+' 手动放行、独立聊天、每篇一份 TXT',async t=>{
    const f=await workflowFixture()
    const config={...f.config,recognitionArea:path.join(f.workspace,'识别区'),recognitionProjectId:crypto.randomUUID()}
    await mkdir(config.recognitionArea)
    const tasks=createDesktopTasks(config,{pollMs:5})
    const host=await createHost({...config,desktopTasks:tasks,chatRunner:tasks.runner('recognition'),
      recognitionCli:{run:()=>assert.fail('不允许换端'),login:()=>assert.fail()}},f.load)
    await host.agent({action:'open',project:f.project})
    const call=async(action,args={})=>{
      const result=await host.dispatch(action,{projectRoot:f.project,modId:'ExampleMod',...args})
      assert.equal(result.body.ok,true,result.body.error?.message)
      return result.body
    }
    const value={version:1,items:[],docs},docIds=docs.map(d=>d.id)
    await call('project-design-save',{kind:'design',name:'workspace',value})
    const options={mode,parallel,docIds,designDigest:await designDigest(value,docIds),transport:'chat',desktop:true,
      replaceBusy:true,textReceipt:true,combine:false,force:false,settings:{model:'gpt-6.3-astra',effort:'max',instruction:''}}
    const plan=await call('review-ai-plan',options)
    const expected=parallel==='off'?1:parallel==='document'?2:mode==='quick'?6:10
    assert.equal(plan.chatCount,expected)
    const job=await call('review-ai-start',{...options,planId:plan.planId,confirm:true})
    t.after(()=>call('review-ai-cancel',{jobId:job.jobId}))
    let firstThread,outputs=0,resumed=false,polled=false
    const done=new Set(),receipts=[]
    async function worker(child){
      const {jobId}=child
      const {handoff}=await call('desktop-ai-next',{jobId})
      const draft=new URL(handoff.url).searchParams.get('prompt')
      const firstLine=draft.split('\n')[0],projectId=config.recognitionProjectId
      const bind=threadId=>{
        const meta={id:threadId,hostId:'local',cwd:handoff.area,model:options.settings.model,reasoningEffort:options.settings.effort}
        return tasks.handoff(handoff.id,draft.match(/token=([\w-]+)/)[1],{threadId,detail:{...meta,firstLine},listed:{...meta,projectId}})
      }
      const threadId=crypto.randomUUID()
      if(firstThread)await assert.rejects(bind(firstThread),/不能重复/)
      const {nextRead:{id,token}}=await bind(threadId)
      firstThread??=threadId
      assert.equal((await tasks.read(id,token)).status,'waiting')
      await call('desktop-ai-release',{jobId,id,settings:handoff.settings,confirm:true,projectId,threadId})
      while(true){
        const {prompt,schema,stage}=await tasks.read(id,token)
        outputs++
        const i=docIds.indexOf(child.docId)
        if(parallel!=='off'){
          assert.ok(i>=0)
          assert.ok(prompt.includes(docs[i].title))
          assert.ok(!prompt.includes(docs[1-i].title))
        }
        const props=schema.properties
        const fields=(props.documents?.items??schema).properties.items?.items.properties
        const items=j=>answer.documents[j].items.filter(row=>fields.kind.enum.includes(row.kind))
          .map(({behaviors,...rest})=>fields.behaviors?{...rest,behaviors}:rest)
        const reply=props.terms?{terms:[],categories:[],dependencies:[],themes:[]}:
          props.documents?{documents:docs.map((_,j)=>({number:j+1,items:items(j)}))}:{items:items(i)}
        if(parallel==='category'&&mode==='quick'&&child.role==='cards'&&i===0){
          await delay(10500)
          assert.equal(polled,true,'慢组尚未完成时须继续等候，不得提前结束回执')
        }
        const response=tasks.complete(id,token,reply,stage)
        if(stage==='understand'||stage==='extract'){assert.equal((await response).status,'continue');continue}
        receipts.push(response.then(async result=>{
          if(result.status==='waiting'){
            polled=true
            assert.ok(!result.finalReply)
            assert.match(result.instructions,/complete/)
            for(let attempts=0;attempts<130&&result.status==='waiting';attempts++){
              await delay(100)
              result=await tasks.complete(id,token)
            }
          }
          return result
        }))
        return
      }
    }
    let state
    for(let i=0;i<200;i++){
      state=await call('review-ai-read')
      if(state.status!=='running')break
      if(!resumed&&parallel==='category'&&mode==='deep'&&state.tasks.some(c=>c.status==='complete')){
        const id={jobId:job.jobId,planId:plan.planId,confirm:true}
        assert.equal((await call('review-ai-pause',id)).paused,true)
        await call('review-ai-resume',id)
        resumed=true
        continue
      }
      for(const child of state.tasks){
        if(child.status!=='running'||done.has(child.jobId))continue
        done.add(child.jobId)
        await worker(child)
      }
      await delay(12)
    }
    assert.equal(state.status,'ready',JSON.stringify(state))
    assert.equal(state.count,3)
    assert.equal(done.size,expected)
    assert.equal(outputs,plan.requestCount)
    assert.equal(state.receipt.files.length,2)
    const messages=(await Promise.all(receipts)).filter(x=>x.links)
    assert.equal(messages.length,parallel==='off'?1:2)
    for(const message of messages){
      assert.equal(message.finalReply,message.links.join('\n\n'))
      assert.equal(message.links.length,parallel==='off'?2:1)
    }
    for(const file of state.receipt.files){
      const txt=await readFile(file.path,'utf8')
      assert.ok(txt.includes(docs.find(d=>d.id===file.docId).title))
      assert.ok(!txt.includes(docs.find(d=>d.id!==file.docId).title))
    }
    const cached=await call('review-ai-plan',options)
    assert.equal(cached.chatCount,0)
    assert.equal(cached.requestCount,0)
    const forced=await call('review-ai-plan',{...options,force:true})
    assert.equal(Object.keys(forced.priorChats).length,expected)
    if(parallel!=='off'){
      const request={...options,force:true,planId:forced.planId,confirm:true}
      await assert.rejects(call('review-ai-start',{...request,newChat:true}),/聊天/)
      await assert.rejects(call('review-ai-start',{...request,busyChatKeys:['wrong']}),/聊天/)
    }
  })
}
