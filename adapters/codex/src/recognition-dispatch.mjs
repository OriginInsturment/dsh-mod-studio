import {randomUUID} from 'node:crypto'
import {partitioned} from './recognition-batches.mjs'
import {deepStage,teamRoles,teamStage,validateTeam,attachAudit} from './recognition-stages.mjs'
import {hash,stale} from './review-store.mjs'
import {AiRunnerError} from './ai-contract.mjs'

export function dispatchFor(req){
  if(partitioned(req.parallel)){
    const roles=req.parallel==='category'?req.stages:[req.mode]
    return {owner:randomUUID(),paused:false,deadline:Date.now()+30*60000,singleChat:true,
      tasks:req.sendIds.flatMap(docId=>roles.map(role=>({role,docId,jobId:randomUUID(),taskId:randomUUID(),status:'pending'})))}
  }
  const roles=req.mode==='team'?[...teamRoles,'audit']:[req.mode]
  return {owner:randomUUID(),paused:false,deadline:Date.now()+30*60000,
    ...(req.automatic?{automatic:true}:{singleChat:true}),
    tasks:roles.map(role=>({role,jobId:req.mode==='team'?randomUUID():req.requestId,taskId:randomUUID(),
      ...(req.automatic?{dispatchKey:randomUUID()}:{}),status:'pending'}))}
}
export function scopeOf(req){
  const d=req.dispatch
  return hash([req.requestId,req.modId,req.mode,req.stages,req.docIds,req.designDigest,req.inputs,req.groups,req.reuse,req.settings,
    req.planId,req.optionsHash,req.transport,req.replaceBusy,req.textReceipt,req.desktop,
    d?.deadline,d?.tasks.map(({role,jobId,taskId,docId})=>[role,jobId,taskId,...(docId?[docId]:[])]),
    ...(d?.singleChat?['single-chat-v1']:[]),
    ...(d?.priorChats?['prior-chats-v1',d.priorChats]:[]),
    ...(req.parallel?['joint-v1',req.parallel,req.requestCount,req.concurrency,req.chatCount]:[]),
    ...(req.panelOnly?['panel-only-v1']:[]),
    ...(req.transport==='cli'?['cli-v1',req.sendIds,req.reuseIds]:[]),
    ...(req.automatic||d?.automatic?[req.automatic,d?.automatic,d?.tasks.map(t=>t.dispatchKey)]:[])])
}
export function snapshot(req,active){
  const d=req.dispatch
  if(!d||req.jobStatus!=='running')return {}
  const tasks=d.tasks.map(({jobId,role,status,docId,taskId})=>({jobId,role,
    status:req.parallel&&active?.recover&&status==='running'&&!active.attached.has(taskId)?'pending':status,
    ...(docId?{docId}:{}),
    phase:status==='complete'?'complete':active?.owner===d.owner&&active.phases?.get(jobId)||'waiting'}))
  return {paused:d.paused,recoverable:!d.paused&&active?.owner!==d.owner,
    ...(d.automatic?{automatic:true}:{}),tasks,phase:overallPhase(tasks)}
}
function overallPhase(tasks){
  if(tasks.every(t=>t.phase==='complete'))return 'complete'
  // While workers run in parallel, surface the next action the author can take.
  return ['requested','bound','waiting','released'].find(p=>tasks.some(t=>t.status==='running'&&t.phase===p))||'waiting'
}
export async function desktopProgress(desktop,root,req,info){
  if(!desktop?.recognitionPhase||!info.tasks)return
  const observations=await Promise.all(req.dispatch.tasks.map(async({jobId,taskId,status},i)=>{
    if(status!=='running')return
    const state=await desktop.recognitionPhase({root,modId:req.modId,jobId,taskId})
    if(state)info.tasks[i].phase=state.phase
    return state
  }))
  info.phase=overallPhase(info.tasks)
  return observations
}

// Only wait for the dispatcher's response. A human reviewing a material
// request and a worker already processing its input have no short timeout.
export async function stalledHandoff(desktop,job,req){
  const info=snapshot(req,job)
  const states=await desktopProgress(desktop,job.root,req,info)
  if(!states||!info.tasks.some(t=>t.status==='running'))return false
  const now=Date.now()
  const signature=info.tasks.map(t=>t.status+'-'+t.phase).join(',')
  const open=states.some(s=>s?.openedAt||s?.phase==='bound')
  if(!req.automatic&&!open||states.some(s=>s&&['requested','released'].includes(s.phase))){
    job.waiting=undefined
    return false
  }
  if(!info.tasks.some(t=>t.status==='running'&&['waiting','bound'].includes(t.phase)))return false
  if(job.waiting?.signature!==signature){
    const start=req.automatic&&info.tasks.every(t=>t.phase==='waiting')&&!job.recover
      ? Date.parse(req.createdAt):now
    job.waiting={signature,since:start}
  }
  return now-job.waiting.since>=120000
}

// Only the owning panel server can use the original confirmation. The model
// reports the destination, but cannot invoke release through the task tool.
export async function advanceAutomatic(desktop,job,req){
  if(!req.automatic||!req.dispatch?.automatic||!desktop.automaticReady)stale()
  const {root,modId,phases}=job
  for(const child of req.dispatch.tasks){
    if(child.status!=='running'||!job.attached.has(child.taskId)||phases.get(child.jobId)==='released')continue
    const {jobId,taskId,role}=child
    const target=await desktop.next({root,modId,jobId,taskId})
    // A committed result may be visible before the host records completion.
    if(!target)continue
    if(!target.automatic||target.kind!=='recognition'||target.id!==taskId||target.launchMode!=='dispatch'||
       !target.projectId||target.settings?.model!==req.settings.model||target.settings?.effort!==req.settings.effort||
       req.mode==='team'&&target.role!==role)stale()
    const {threadId,projectId}=target
    if(!threadId){
      if(target.requested||target.released)stale()
      continue
    }
    phases.set(jobId,'bound')
    if(!target.requested)continue
    if(!target.released){
      phases.set(jobId,'requested')
      const result=await desktop.release({root,modId,jobId,id:taskId,threadId,projectId,
        settings:target.settings,automatic:true,confirm:true})
      if(result?.released!==true)stale()
    }
    phases.set(jobId,'released')
  }
}

export async function controlTasks(desktop,root,req,action){
  const tasks=req.dispatch?.tasks
  if(!tasks)return
  const call=(t,op)=>desktop.recognitionControl({root,modId:req.modId,jobId:t.jobId,taskId:t.taskId,
    ...(op==='cancel'&&t.status!=='pending'?{published:true}:{})},op)
  if(action==='resume'){
    for(const t of tasks){
      const prior=await call(t,'inspect')
      if(!prior?t.status!=='pending':prior.id!==t.taskId||!['pending','complete'].includes(prior.status)||
        (req.mode==='team'&&prior.role!==t.role)||t.status==='complete'&&prior.status!=='complete')
        stale('原识别任务已失效或缺少记录，请取消后重新确认。')
    }
  }
  const results=await Promise.allSettled(tasks.map(t=>call(t,action)))
  if(results.some((r,i)=>{
    if(r.status==='rejected')return true
    const t=tasks[i],live=r.value
    if(!live)return t.status!=='pending'
    if(live.id!==t.taskId)return true
    if(action==='cancel')return live.status!=='cancelled'
    return !['pending','complete'].includes(live.status)||live.paused!==(action==='pause')
  })){
    if(action==='resume')await controlTasks(desktop,root,req,'pause').catch(()=>{})
    stale('未能逐组核实任务状态，请重新检查。')
  }
}

// A task ID is reserved under the workspace lock, before any draft is visible.
// On reconnect the desktop runner reads the existing committed outputs locally.
export async function runDispatch(job,args,run,checkpoint){
  const {dispatch,info}=job
  const docId=partitioned(info.parallel)?args.docs[0].id:undefined
  async function launch(role,payload){
    const child=dispatch.tasks.find(t=>t.role===role&&t.docId===docId)
    const priorChat=dispatch.priorChats?.[docId?info.docIds.indexOf(docId)+'.'+role:role]
    const mark=status=>checkpoint(job,req=>{
      const record=req.dispatch.tasks.find(t=>t.taskId===child.taskId)
      if(record.status!=='complete')record.status=status
    })
    const raw=await run({...args,...payload,mode:info.mode,jobId:child.jobId,
      ...(info.panelOnly?{panelOnly:true}:{}),
      ...(dispatch.singleChat?{singleBatch:info.jobId}:{}),
      ...(priorChat?{priorChat}:{}),
      ...(info.parallel?{parallel:info.parallel,...(docId?{part:role}:{})}:{}),
      ...(dispatch.automatic?{automatic:{dispatchKey:child.dispatchKey,batchId:info.jobId,
        ...(role==='mechanics'?{auditId:dispatch.tasks.at(-1).taskId}:{})}}:{}),
      taskId:child.taskId,deadline:dispatch.deadline,recover:job.recover,role:info.mode==='team'?role:undefined,
      publishTask:write=>checkpoint(job,async req=>{
        const record=req.dispatch.tasks.find(t=>t.taskId===child.taskId)
        if(record.status!=='pending')stale('原任务文件缺失，未新建替代任务。')
        await write()
        record.status='running'
      }),
      onStarted:async()=>{
        await mark('running')
        job.attached.add(child.taskId)
      }})
    if(info.mode==='team')validateTeam(raw,role,args.docs.length)
    await mark('complete')
    return raw
  }
  if(info.parallel==='category'){
    const quick=info.mode==='quick'
    const index=quick?undefined:await launch('understand',deepStage(args))
    const results=await Promise.allSettled(teamRoles.map(role=>launch(role,teamStage(args,role,{},quick,index))))
    const failed=results.find(r=>r.status==='rejected')
    if(failed)throw failed.reason
    const draft={items:results.flatMap(r=>r.value.items).sort((a,b)=>a.line-b.line)}
    if(quick)return draft
    const previous=[index,draft]
    const audited=await launch('audit',deepStage(args,previous))
    return attachAudit(audited,args,previous)
  }
  if(info.mode!=='team')return launch(info.mode,{})
  try{
    const replies=await Promise.all(teamRoles.map(async role=>[role,await launch(role,teamStage(args,role))]))
    const previous=Object.fromEntries(replies)
    const result=await launch('audit',teamStage(args,'audit',previous))
    return attachAudit(result,args,previous)
  }catch(error){
    if(error instanceof AiRunnerError)throw error
    throw new AiRunnerError('分组任务中断或交回内容不完整，未合并本轮结果。')
  }
}
