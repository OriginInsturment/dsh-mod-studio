import {randomUUID} from 'node:crypto'
import {matchesCliProfile} from './cli-profile.mjs'
import {hash,readWorkspace,stale} from './review-store.mjs'
import {ruleDecisions} from './rule-decisions.mjs'
import {mechanismLibrary} from './mechanism-library.mjs'
import {captureBatch} from './implementation-batch-scope.mjs'
import {planGroups} from './implementation-plan.mjs'
import {batchDiff,batchPrompt,schema} from './implementation-batch-diff.mjs'
import {implementationShape} from './implementation-scope.mjs'
import {isolatedTemp} from './proposal-workspace.mjs'
import {applyGroup,undoGroup,recoverGroup,groupState} from './proposal-transaction.mjs'

const expire=()=>Date.now()+600000
const changed=()=>stale('实现计划、文件或规则已变化，请重新核对。')
const result=({jobId,status,stageIndex,attempt,repairUsed,plan,proposal,message,expires,retryDigest})=>
  ({jobId,status,stageIndex,attempt,repairUsed,plan,proposal,message,expires,retryable:!!retryDigest,retryDigest})

function createStages({groups,stops,edges,tiers},snapshot){
  const items=new Map(snapshot.items.map(i=>[i.id,i]))
  const files=new Map(snapshot.sources.map(({file,base,before})=>[file,{file,base,before}]))
  const sources=ids=>[...new Set(ids.flatMap(id=>items.get(id).files))]
  const parents=new Map()
  for(const [from,to] of edges){
    if(!parents.has(to))parents.set(to,[])
    parents.get(to).push(from)
  }
  return stops.map((stop,index)=>{
    const ids=groups.slice(stops[index-1]??0,stop).flat()
    const ancestors=new Set(ids)
    for(const id of ancestors)for(const parent of parents.get(id)??[])ancestors.add(parent)
    const references=sources([...ancestors].filter(id=>!ids.includes(id)))
    const targets=sources(ids)
    const common=new Map()
    const materials=ids.flatMap(id=>{
      const item=items.get(id)
      const numbers=item.files.map(f=>'#'+(targets.indexOf(f)+1)).join('、')
      return item.materials.flatMap(({label,text,kind})=>{
        if(['工程信息','本次实现要求'].includes(label)){
          common.set(label,{label,text})
          return []
        }
        return [{label:numbers+' · '+item.name+' · '+label,text,...(kind?{kind}:{})}]
      })
    })
    const label=ids.every(id=>tiers[id]==='base')?'底层规则':ids.every(id=>tiers[id]==='content')?'内容实现':'联动实现'
    return {label,ids,references,materials:[...common.values(),...materials],files:targets.map(f=>files.get(f))}
  })
}

// A stage receipt is usable once, only in the originating host session.
// Never accept a path, replacement or copy of a previous proposal from the UI.
export function createBatchImplementation({local,runner,route,serial,inspect,locked,ledger,lease,release,remember,check,verify,checkpoint,refresh,feedback}){
  const plans=new Map(),jobs=new Map()
  async function capture(p){
    if(p.options.repair){
      const ref=p.options.repair
      if(!ref.token||!p.options.selected.includes(ref.designId))changed()
      await feedback().repairContext({root:p.root,modId:p.modId},ref)
    }
    const tools=await inspect(p,true)
    const value=await readWorkspace(p.root)
    if(!value)changed()
    const decisions=await ruleDecisions(local.ruleDecisions,p.root,p.modId,tools.ledger,value,{action:'desktop-rules-read'})
    if(p.options.mechanismRevision){
      const latest=await mechanismLibrary(p.root,p.modId,{action:'mechanism-library-read'},tools.reads,async()=>{})
      if(latest.revision!==p.options.mechanismRevision)throw Error('当前机制材料已变化，请从机制管理重新发起。')
    }
    const snapshot=await captureBatch(tools,value,decisions,p.options)
    const stamp=hash([snapshot.stamp,p.options,p.settings,p.executor,p.profile,p.nativeSelection])
    if(!matchesCliProfile(p,runner)||p.stamp&&p.stamp!==stamp)changed()
    return {...snapshot,stamp}
  }
  async function plan(identity,{executor,selected,policy,mechanismRevision,required,classes={},instruction='',settings,repairLimit,repair}){
    if(!Array.isArray(selected)||!selected.length||new Set(selected).size!==selected.length||
      !['item','phase','final'].includes(policy)||![0,1,2].includes(repairLimit)||!settings||
      JSON.stringify([selected,classes]).length>60000)throw Error('请核对所选条目、审阅方式和修复上限。')
    if(mechanismRevision&&(policy!=='final'||!Array.isArray(required)||!required.length||required.some(id=>!selected.includes(id))))changed()
    const options=structuredClone({selected,classes,instruction,policy,repairLimit,repair,...(mechanismRevision?{mechanismRevision,required}:{})})
    const p={...identity,options,...route({executor,settings},true)}
    const snapshot=await locked(identity,()=>capture(p))
    const {items,stamp,presetRevisions,sources}=snapshot
    const shapes=new Map()
    let order=planGroups({items,selected,policy})
    if(order.groups.length){
      if(!await isolatedTemp(p.root))throw Error('无法隔离 C# 语法检查，请核对临时目录。')
      const eligible=new Set(order.groups.flat())
      for(const {file,base} of sources){
        const owners=items.filter(i=>eligible.has(i.id)&&i.files.includes(file))
        if(!owners.length)continue
        try{shapes.set(file,await implementationShape(base))}
        catch(error){for(const item of owners)item.blocked='无法核对 '+file+' 的 C# 类型。'+error.message}
      }
      order=planGroups({items,selected,policy})
    }
    if(repair&&!order.groups.flat().includes(repair.designId)){
      order.blocked.push(...order.groups.flat().map(id=>({id,reason:'本次修复目标受阻，暂不派发其他条目。'})))
      order.groups=[]
      order.stops=[]
    }
    const stages=createStages(order,snapshot)
    if(mechanismRevision){
      const actual=new Set(stages.flatMap(stage=>stage.ids))
      if(required.some(id=>!actual.has(id)))throw Error('所选依赖组有受阻条目，未建立部分任务。请先核对来源、代码绑定与规则。')
    }
    const planId=randomUUID()
    const view={...order,...p.settings,executor:p.executor,nativeSelection:p.nativeSelection,planId,policy,repairLimit,stages,repairIssue:repair?.id,
      items:items.filter(i=>selected.includes(i.id)||order.missing.includes(i.id))
        .map(({id,name,kind,files,ruleIds,fields,excerpt})=>({id,name,kind,files,ruleIds,fields,excerpt}))}
    if(stages.length){
      const owned=new Map(sources.map(s=>[s.file,s.ownedHash]))
      remember(plans,planId,{...p,stamp,presetRevisions,owned,shapes,plan:view,expires:expire()})
    }
    return view
  }
  function active(job){
    if(jobs.get(job.jobId)!==job||job.status!=='running'||job.controller.signal.aborted)changed()
  }
  async function validate(job){
    active(job)
    await lease(job)
    await capture(job)
    active(job)
  }
  async function work(job,prompt){
    const beforeRelease=()=>locked(job,()=>validate(job))
    try{
      active(job)
      const raw=await runner({executor:job.executor,nativeSelection:job.nativeSelection,profile:job.profile,root:job.root,modId:job.modId,settings:job.settings,jobId:job.jobId,
        prompt,schema,signal:job.controller.signal,deadline:job.expires,beforeRelease,beforeSend:()=>serial(beforeRelease)})
      active(job)
      if(!matchesCliProfile(job,runner))changed()
      const {receipt,view}=await batchDiff(job,raw)
      await serial(async()=>{
        await beforeRelease()
        await release(job)
        active(job)
        job.receipt=receipt
        job.proposal=view
        job.status=job.plan.stages[job.stageIndex+1]?'review':'ready'
        job.expires=expire()
      })
    }catch(error){
      await serial(async()=>{
        await release(job).catch(()=>{})
        if(job.status!=='running')return
        job.status=error.status===409?'stale':'error'
        job.message=error.status===409?error.message:error.code?'无法核对本轮文件或编译环境，请重新检查工程。':error.message
        job.expires=expire()
        if(job.status==='error'&&!job.attempt)job.retryDigest=randomUUID()
      })
    }finally{if(!job.retryDigest)delete job.previous}
  }
  async function launch(identity,args,action){
    if(args.confirm!==true)throw Error('请先确认本阶段材料和设置。')
    const first=action==='start',repair=action==='repair',retry=action==='retry'
    const p=first?plans.get(args.planId):jobs.get(args.jobId)
    check(p,identity)
    if(p.executor!==args.executor)changed()
    if(retry){
      if(p.status!=='error'||!p.retryDigest||p.retryDigest!==args.digest)changed()
    }else if(!first){
      if(!['ready','review'].includes(p.status)||!p.proposal||p.proposal.digest!==args.digest)changed()
      const failed=p.proposal.compileStatus==='failed'
      if(repair?(!failed||!p.proposal.repairable||p.repairUsed>=p.plan.repairLimit):(failed||p.status!=='review'))changed()
    }
    const job={...p,jobId:randomUUID(),stageIndex:first?0:p.stageIndex+(action==='resume'?1:0),attempt:repair?p.attempt+1:0,
      repairUsed:(p.repairUsed??0)+Number(repair),retryDigest:undefined,message:undefined,
      previous:retry?p.previous:p.proposal,proposal:undefined,status:'running',controller:new AbortController(),expires:Date.now()+1200000}
    const prompt=batchPrompt(job)
    await locked(identity,async()=>{
      const row=await ledger(identity)
      if(row.jobId&&row.until>Date.now())throw Error('本工程已有 AI 实现任务在运行，请勿重复发送。')
      await capture(job)
      job.threadId=row.threadId
      remember(jobs,job.jobId,job)
      try{await local.implementation.save(job.root,{...row,jobId:job.jobId,until:job.expires})}
      catch(error){jobs.delete(job.jobId);throw error}
    })
    if(first)plans.delete(args.planId)
    else jobs.delete(args.jobId)
    setImmediate(()=>void work(job,prompt))
    return result(job)
  }
  const history=identity=>groupState(identity,{store:local.implementationGroups})
  async function commit(identity,action,args){
    const allowed={apply:['jobId','digest'],undo:['undoId'],recover:['groupId']}[action]
    if(args.confirm!==true||Object.keys(args).some(k=>!['confirm','projectRoot','modId','action',...allowed].includes(k)))changed()
    return locked(identity,async()=>{
      const {root}=identity
      const row=await ledger(identity)
      if(row.jobId&&row.until>Date.now())throw Error('请先结束正在运行的 AI 实现任务。')
      const job=action==='apply'?jobs.get(args.jobId):null
      if(action==='apply'){
        check(job,identity)
        if(job.status!=='ready'||job.proposal?.canApply!==true||!job.receipt||
           job.receipt.scope.planId!==job.plan.planId||job.receipt.digest!==args.digest||
           job.receipt.groupId!==job.jobId||job.proposal.digest!==args.digest)changed()
      }
      const {pending}=await history(identity)
      if(action==='recover'&&(!pending||pending.groupId!==args.groupId))changed()
      if(action!=='recover'&&pending)stale('请先在写入历史中恢复中断的操作。')
      const io={store:local.implementationGroups,checkpoint,
        verify:async full=>{
          await verify(identity)
          if(full)await capture(job)
        },
        consume:()=>{
          check(job,identity)
          if(jobs.get(job.jobId)!==job)changed()
          jobs.delete(job.jobId)
        }}
      // The old full-project build must not remain current after a crash.
      // Invalidate only after a valid receipt has reached the write journal.
      const save=io.store.save
      let invalidated=false
      io.store={...io.store,save:async (path,data)=>{
        if(!invalidated){await local.compile.save(root,null);invalidated=true}
        await save(path,data)
      }}
      const result=action==='apply'?await applyGroup(job.receipt,{groupId:job.jobId,digest:args.digest,confirm:true},io):
        action==='undo'?await undoGroup(identity,args.undoId,io):await recoverGroup(identity,io)
      try{await refresh(identity)}
      catch{result.refreshWarning='操作已记录，扫描未完成，请重新打开工程核对。'}
      if(result.status==='applied'&&job?.options.repair){
        try{await feedback().repaired(identity,job.options.repair,result.groupId);result.retest=true}
        catch{result.refreshWarning='代码已写入，反馈状态未能更新，请到游戏测试与反馈核对后转为待复测。'}
      }
      return result
    })
  }
  async function run(identity,args){
    const action=args.action.slice('entry-impl-batch-'.length)
    if(action==='history')return history(identity)
    if(['undo','recover'].includes(action))return commit(identity,action,args)
    if(!runner?.desktop&&!runner?.nativeDsh)throw Error('此宿主未接入多文件实现。')
    if(action==='apply')return commit(identity,action,args)
    if(action==='plan')return plan(identity,args)
    if(['start','resume','repair','retry'].includes(action))return launch(identity,args,action)
    const job=jobs.get(args.jobId)
    check(job,identity)
    if(action==='cancel'){
      job.status='cancelled'
      job.controller.abort()
      delete job.proposal
      delete job.retryDigest
      delete job.previous
      await release(job)
    }else if(action==='read'){
      if(job.proposal||job.retryDigest){
        try{await locked(identity,()=>capture(job))}
        catch{job.status='stale';delete job.proposal;delete job.retryDigest;job.message='原文件、规则或执行配置已变化，请重新核对。'}
      }
    }else changed()
    return result(job)
  }
  async function reset(){
    for(const job of jobs.values())if(job.status==='running'){
      job.status='cancelled'
      job.controller.abort()
      await release(job).catch(()=>{})
    }
    jobs.clear()
    plans.clear()
  }
  return {run,reset}
}
