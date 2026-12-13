import assert from 'node:assert/strict'
import {setTimeout as delay} from 'node:timers/promises'
import {workflowFixture} from './fixtures.mjs'
import {createHost} from '../src/host.mjs'
import {designDigest} from '../src/shell/design-model.mjs'
import {createLocalData} from '../src/local-data.mjs'

export const sample=(d,kind='mechanism')=>({items:[{kind,name:d.lines[0][1],line:1,end:1,parts:[],fields:[]}]})
export const respond=d=>d.documents?{documents:d.documents.map(part=>({number:part.number,...sample(part)}))}:sample(d)

export async function make(count,runner=respond){
  const f=await workflowFixture()
  const calls=[],metrics=[]
  const aiRunner=async({prompt})=>{
    metrics.push({time:performance.now(),chars:prompt.length})
    const input=JSON.parse(prompt.split('\n').at(-1))
    calls.push(input)
    return runner(input,calls.length)
  }
  const open=()=>createHost({...f.config,aiRunner},f.load)
  const host=await open()
  const store=createLocalData(f.config.data,async()=>{}).review
  const call=async(action,args={},h=host)=>(await h.dispatch(action,{projectRoot:f.project,modId:'ExampleMod',...args})).body
  const ok=async(...args)=>{
    const reply=await call(...args)
    assert.ok(reply.ok,reply.error?.message)
    return reply
  }
  const ids=Array.from({length:count},(_,i)=>'d'+i)
  const docs=ids.map(id=>({id,title:'样稿'+id,category:'设计',content:'设定'+id,status:'草稿'}))
  const w={version:1,docs,items:[]}
  const save=async()=>{
    const {revision}=await ok('project-record-read',{name:'workspace',kind:'design'})
    await ok('project-design-save',{name:'workspace',kind:'design',value:w,revision})
  }
  await save()
  const plan=async(docIds=ids,opts={},h=host)=>{
    const args={docIds,designDigest:await designDigest(w,docIds),...opts}
    return {...args,...await ok('review-ai-plan',args,h),confirm:true}
  }
  const start=async(...args)=>ok('review-ai-start',await plan(...args))
  const wait=async job=>{
    for(let i=0;i<200;i++){
      const current=await ok('review-ai-read',{jobId:job.jobId})
      if(current.status!=='running')return current
      await delay(15)
    }
    assert.fail('识别超时')
  }
  const run=async(...args)=>wait(await start(...args))
  const inspect=({batchId},sources=[])=>ok('review-inspect',{batchId,sources})
  const apply=(view,...rows)=>ok('review-apply',{token:view.token,confirm:true,decisions:rows.map(r=>({id:r.id}))})
  return {docs,w,ids,calls,metrics,ok,call,save,open,plan,start,wait,run,inspect,apply,store,root:f.project}
}
