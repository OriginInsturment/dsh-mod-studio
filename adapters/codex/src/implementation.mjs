import {randomUUID} from 'node:crypto'
import {matchesCliProfile} from './cli-profile.mjs'
import {hash,stale,withWorkspaceLock} from './review-store.mjs'
import {AiRunnerError} from './ai-contract.mjs'
import {normalizeOptions,normalizeDesktopSettings,normalizeCliSettings} from './shell/recognition-options.mjs'
import {codeDiff,implementationSchema,proposeChanges} from './implementation-diff.mjs'
import {captureImplementation,implementationShape} from './implementation-scope.mjs'
import {implementationFiles} from './implementation-files.mjs'
import {fingerprint} from './entry-transaction.mjs'
import {createBatchImplementation} from './implementation-batch.mjs'

const changed=()=>stale('本次 AI 建议或文件已失效，请重新核对。')
const expiry=()=>Date.now()+10*60_000
const signature=({root,modId,threadId})=>hash(['implementation',root,modId,threadId])
const same=(a,b)=>a.root===b.root&&a.modId===b.modId
const check=(x,identity)=>{if(!x||!same(x,identity)||x.expires<=Date.now())changed()}
const result=({jobId,status,proposal,message})=>({jobId,status,message,...(status==='ready'?{proposal}:{})})
function remember(map,id,value){
  for(const [k,x] of map)if(x.expires<=Date.now())map.delete(k)
  if(map.size>=16){
    const old=[...map].find(([,x])=>x.status!=='running')
    if(!old)throw Error('当前 AI 任务过多，请稍后再试。')
    map.delete(old[0])
  }
  map.set(id,value)
}

// Plans bind the exact materials. A proposal is a second, single-use receipt
// for the output, never an instruction for the filesystem from the renderer.
export function createImplementation({local,runner,serial,verify,inspect,projectPath,checkpoint,refresh,feedback}){
  const store=local.implementation,files=implementationFiles(local.implementationBackups)
  const plans=new Map(),jobs=new Map(),undos=new Map()
  async function locked(identity,work){
    await verify(identity)
    return withWorkspaceLock(identity.root,async()=>{
      await verify(identity)
      return work()
    })
  }
  async function ledger(identity){
    const {root,modId}=identity
    const row=await store.get(root,modId)
    if(!row)return {root,modId}
    if(!same(row,identity)||row.threadId&&(
      typeof row.threadId!=='string'||row.threadKey!==signature(row))||!row.threadId&&row.threadKey)
      stale('无法核对本工程的实现聊天。请检查项目身份。')
    return row
  }
  const ensureActive=job=>{
    if(job.status!=='running'||jobs.get(job.jobId)!==job||job.controller.signal.aborted)changed()
  }
  async function lease(job){
    const row=await ledger(job)
    if(row.jobId!==job.jobId||row.until<=Date.now()||row.threadId!==job.threadId)changed()
    return row
  }
  async function release(job){
    if(await projectPath(job.root)!==job.root)return
    await withWorkspaceLock(job.root,async()=>{
      const row=await ledger(job)
      if(row.jobId===job.jobId){
        delete row.jobId
        delete row.until
        await store.save(job.root,row)
      }
    })
  }
  async function capture(p){
    const {current,...tools}=await inspect(p)
    const snap=await captureImplementation(current,{...p,desktop:runner.desktop===true},tools)
    if(!matchesCliProfile(p,runner)||p.stamp&&p.stamp!==snap.stamp)changed()
    return snap
  }
  function route({executor,settings},batch=false){
    if(!runner.nativeDsh){
      if(executor!==undefined)throw Error('此宿主未接入所选执行方。')
      if(batch)return {settings:normalizeDesktopSettings(settings)}
      const options=normalizeOptions(settings)
      if(runner.desktop)normalizeDesktopSettings(options)
      return {settings:options}
    }
    if(!settings||Object.keys(settings).some(k=>!['model','effort','instruction'].includes(k))||
       Object.hasOwn(settings,'instruction')&&settings.instruction!=='')throw Error('请核对本次模型设置。')
    const choice=normalizeCliSettings(settings)
    if(!['dsh','cli'].includes(executor)||(executor==='dsh')!==(choice.model==='dsh-native'))
      throw Error('请核对 AI 写入执行方及模型，未发送。')
    runner.check?.(executor)
    return {executor,settings:choice,...(executor==='cli'?{profile:runner.cliProfile()}:{nativeSelection:runner.nativeSelection?.()??null})}
  }
  async function plan(identity,args){
    const channel=route(args)
    const {settings}=channel
    if(settings.instruction||typeof args.instruction!=='string'||args.instruction.length>4000||
       !args.instruction.isWellFormed()||args.instruction.includes('\0'))throw Error('请核对本次要求，最多 4000 字。')
    const p={...identity,...channel,instruction:args.instruction.trim(),target:structuredClone(args.target)}
    if(JSON.stringify(p.target??null).length>60000)throw Error('选择范围过大，请缩小后再核对。')
    const snap=await capture(p)
    const shape=await implementationShape(snap.base)
    const planId=randomUUID()
    remember(plans,planId,{...p,shape,stamp:snap.stamp,expires:expiry()})
    return {planId,executor:p.executor,nativeSelection:p.nativeSelection,file:snap.file,materials:snap.materials,model:settings.model,effort:settings.effort,creating:snap.before===null}
  }
  async function work(job,prompt){
    let selected=job.threadId
    const beforeRelease=async()=>{
      ensureActive(job)
      await locked(job,async()=>{
        await lease(job)
        await capture(job)
        ensureActive(job)
      })
    }
    const beforeSend=()=>serial(beforeRelease)
    const onThread=async(id,replaced)=>{
      ensureActive(job)
      if(typeof id!=='string'||!id.trim()||id.length>512||selected!==job.threadId||
         replaced!==job.threadId||id===replaced)changed()
      selected=id
    }
    // Empty threads have no durable rollout. Keep the prior binding until
    // the server has actually begun a turn for the replacement.
    const onStarted=id=>serial(()=>locked(job,async()=>{
      if(!selected||selected!==id)changed()
      const row=await lease(job)
      row.threadId=id
      row.threadKey=signature(row)
      await store.save(job.root,row)
      job.threadId=id
      job.started=true
    }))
    try{
      ensureActive(job)
      const raw=await runner({executor:job.executor,nativeSelection:job.nativeSelection,profile:job.profile,root:job.root,modId:job.modId,jobId:job.jobId,threadId:job.threadId,replaceBusy:true,
        settings:job.settings,signal:job.controller.signal,prompt,schema:implementationSchema,
        ...(!runner.desktop&&!runner.nativeDsh?{onThread,onStarted}:{beforeRelease,deadline:job.expires}),beforeSend})
      await serial(()=>locked(job,async()=>{
        ensureActive(job)
        if(!runner.desktop&&!runner.nativeDsh&&(!job.started||job.threadId!==selected))changed()
        job.started=true
        await lease(job)
        const {file,base,before,ownedHash}=await capture(job)
        const proposal=proposeChanges(base,raw)
        if(proposal.after===before)throw Error('建议和磁盘内容相同，无需写入。')
        const shape=await implementationShape(proposal.after,base)
        if(shape.structure===job.shape.structure)throw Error('建议只涉及普通数值或排版，请使用本地编辑，不通过 AI 写入。')
        if(ownedHash===fingerprint(proposal.after))throw Error('该建议会把手写文件还原为生成基线，请在本地核对，不通过 AI 覆盖。')
        if(shape.identity!==job.shape.identity)
          throw Error('AI 建议改变了类型声明、基类或命名空间，已拦截，请缩小范围。')
        ensureActive(job)
        if(!matchesCliProfile(job,runner))changed()
        job.proposal={...proposal,file,creating:before===null,token:randomUUID(),
          before:before??'',diff:codeDiff(before??'',proposal.after)}
        job.expires=expiry()
        job.status='ready'
      }))
    }catch(error){
      if(job.status==='running'){
        job.status=error.status===409?'stale':'error'
        job.message=error instanceof AiRunnerError||error.status===409||job.started&&!error.code?
          error.message:'无法完成 AI 写入，请检查工程和所选执行方。'
      }
    }finally{
      await serial(()=>release(job)).catch(()=>{}) // bounded lease on a lost workspace
    }
  }
  async function start(identity,args){
    const p=plans.get(args.planId)
    check(p,identity)
    if(p.executor!==args.executor||args.confirm!==true)throw Error('请先核对材料并确认发送。')
    plans.delete(args.planId)
    const job={...p,jobId:randomUUID(),status:'running',controller:new AbortController(),expires:Date.now()+20*60_000}
    const prompt=await locked(job,async()=>{
      const row=await ledger(job)
      if(row.jobId&&row.until>Date.now())throw Error('本工程已有 AI 实现任务在运行，请勿重复发送。')
      const snap=await capture(job)
      job.threadId=row.threadId
      await store.save(job.root,{...row,jobId:job.jobId,until:job.expires})
      return snap.prompt
    })
    remember(jobs,job.jobId,job)
    setImmediate(()=>void work(job,prompt))
    return result(job)
  }
  const batch=createBatchImplementation({local,runner,route,serial,inspect,locked,ledger,lease,release,remember,check,verify,checkpoint,refresh,feedback})
  async function run(current,args){
    const {action,jobId,token,undoId}=args
    const identity={root:current.root,modId:current.project.modId}
    if(action.startsWith('entry-impl-batch-'))return batch.run(identity,args)
    if(!runner)throw Error('此宿主未接入 AI 写入。')
    if(action==='entry-impl-capability'&&runner.nativeDsh){
      if(!['dsh','cli'].includes(args.executor))throw Error('请先选择执行方。')
      runner.check?.(args.executor)
      return {executor:args.executor}
    }
    if(action==='entry-impl-plan')return plan(identity,args)
    if(action==='entry-impl-start')return start(identity,args)
    if(action==='entry-impl-undo'){
      const item=undos.get(undoId)
      check(item,identity)
      if(args.confirm!==true)throw Error('请确认撤销本次 AI 写入。')
      const restored=await locked(identity,()=>files.undo(identity,undoId,()=>verify(identity)))
      undos.delete(undoId)
      return restored
    }
    const job=jobs.get(jobId)
    check(job,identity)
    if(action==='entry-impl-cancel'){
      if(job.status==='running'||job.status==='ready'){
        job.status='cancelled'
        job.controller.abort()
        delete job.proposal
      }
      return result(job)
    }
    if(action==='entry-impl-read'){
      if(job.status==='ready'){
        try{await capture(job)}
        catch{job.status='stale';delete job.proposal}
      }
      return result(job)
    }
    if(action!=='entry-impl-apply'||args.confirm!==true||job.status!=='ready'||!token||job.proposal.token!==token)changed()
    // Never accept a patch body or path from the confirmation payload.
    if(Object.keys(args).some(k=>!['projectRoot','modId','action','jobId','token','confirm'].includes(k)))changed()
    const {after}=job.proposal
    delete job.proposal
    job.status='stale'
    const written=await locked(identity,async()=>{
      const {file,before}=await capture(job)
      return files.apply({...identity,file,before,after},async()=>{await capture(job)})
    })
    remember(undos,written.undoId,{...identity,expires:expiry()})
    return written
  }
  async function reset(){
    await batch.reset()
    for(const job of jobs.values())if(job.status==='running'){
      job.controller.abort()
      job.status='cancelled'
    }
    jobs.clear();plans.clear();undos.clear()
  }
  return {run,reset}
}
