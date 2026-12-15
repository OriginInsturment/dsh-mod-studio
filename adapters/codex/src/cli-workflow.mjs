import {scheduledDocuments} from './recognition-batches.mjs'
import {AiRunnerError} from './ai-contract.mjs'
import {recognizeCliDoc,cliDraft,InvalidStage} from './cli-stages.mjs'
import {checkAnswers} from './ai-document.mjs'
import {selectedDesignDocs} from './shell/design-model.mjs'
import {currentPageKey} from './recognition-cache.mjs'
import {scopeOf} from './recognition-dispatch.mjs'
import {stale,hash} from './review-store.mjs'
import {checkProfile,CliProfileError} from './cli-profile.mjs'

export const cliScope=(root,req)=>hash([root,scopeOf(req),'cli-v1'])
// Multiple panels can point to one project. Never re-dispatch a live
// generation merely because the current connection did not start it.
const liveOwners=new Set()
export function trackCli(owner){
  liveOwners.add(owner)
  return ()=>liveOwners.delete(owner)
}
export function cliBusy(req){
  if(req.cli.paused||req.jobStatus!=='running'||req.expiresAt<=Date.now())return false
  if(req.cli.pid===process.pid)return liveOwners.has(req.cli.owner)
  if(!Number.isSafeInteger(req.cli.pid)||req.cli.pid<=0)return false
  try{process.kill(req.cli.pid,0);return true}catch(e){return e.code!=='ESRCH'}
}
export function nativeRoute(runner){
  try{
    const value=runner?.selection?.()
    if(![value?.provider,value?.model,value?.reasoningEffort].every(s=>typeof s==='string'&&s.trim()))return null
    const {provider,model,reasoningEffort}=value
    return {provider,model,reasoningEffort}
  }catch{return null}
}
export function verifyNativeRoute(runner,expected,resume=false){
  if(resume&&!expected)stale('无法核对原 DSH 模型和推理强度，不能复用断点，请重新预览。')
  if(hash(nativeRoute(runner))!==hash(expected??null))
    stale('DSH 默认模型或推理强度已变化，请重新核对。')
}

export function verifyCliSources(root,req,w){
  if(req.settings?.model!=='dsh-native'){
    try{checkProfile(req.settings?.profile)}
    catch(error){throw Object.assign(error,{status:409,code:'studio-codex/review-stale'})}
  }
  const docs=selectedDesignDocs(w,req.docIds),digests=new Map()
  if(req.inputs.length!==docs.length||docs.some((doc,i)=>req.inputs[i].docId!==doc.id||
     currentPageKey(root,req.modId,doc,req,w,digests)!==req.inputs[i].key))
    stale('原稿已变化，请重新核对。')
  return docs
}
export function verifyCliMemo(root,req,memo){
  if(!memo||memo.key!==cliScope(root,req)||typeof memo.instruction!=='string'||
    (memo.instruction?hash(memo.instruction):'')!==req.settings.instructionHash||!Array.isArray(memo.steps)||
    memo.steps.some(s=>!s||!req.sendIds.includes(s.docId)||
      req.parallel&&(!req.stages.includes(s.key)||!/^[0-9a-f]{64}$/.test(s.inputHash))||
      s.signature!==hash([memo.key,s.docId,s.key,s.value,...(req.parallel?[s.inputHash]:[])]))||
    new Set(memo.steps.map(s=>JSON.stringify([s.docId,s.key]))).size!==memo.steps.length)
    stale('识别断点已变化，请重新选择。')
}

export function cliStatus(req,active,expired){
  const {paused,owner,label,completedSteps,resumable}=req.cli
  return {transport:'cli',cli:true,paused:!!paused,
    recoverable:req.jobStatus==='running'&&!paused&&active?.owner!==owner&&!cliBusy(req),
    resumable:!!(expired||resumable),progress:{label,completedSteps,...(req.cli.stages?{stages:req.cli.stages}:{}),draftCount:req.cli.draftCount??0}}
}
// Keep raw stage data only in the private, project-scoped sidecar. Every
// step rechecks the saved manuscript before sending and again before saving.
export async function executeCli({job,docs,settings,store,runner,checkpoint,recordAnswer,finalize,deliver}){
  const {root,info,controller:{signal}}=job
  const detailed=info.mode!=='quick'
  const native=settings.model==='dsh-native'
  const current=op=>checkpoint(job,async(req,w,ledger)=>{
    verifyCliSources(root,req,w)
    if(native)verifyNativeRoute(runner,req.settings.nativeSelection)
    return op(req,w,ledger)
  })
  let login,memo,failedDoc
  function progress(req,docId,key,label,status){
    if(!info.parallel)return
    const stages=req.cli.stages??=[]
    const old=stages.find(s=>s.docId===docId&&s.key===key)
    if(old)old.status=status
    else stages.push({docId,key,label,status})
    req.currentTitles=docs.filter(d=>stages.some(s=>s.docId===d.id&&s.status==='running')).map(d=>d.title)
  }
  function stepsFor(docId){
    return Object.fromEntries(memo.steps.filter(s=>s.docId===docId).map(s=>[s.key,s.value]))
  }
  // One invalid document cannot turn its draft into an accepted page or
  // prevent independent, already authorized manuscripts from being checked.
  // Transport, login, cancellation and checkpoint failures still stop the job.
  async function recognize(doc){
    try{
      const result=await recognizeCliDoc({doc,mode:info.mode,parallel:info.parallel,settings,signal,run:args=>run(doc,args),step:(...params)=>step(doc,...params),enhanced:job.enhanced,insights:job.insights})
      return checkAnswers([doc],result,detailed,job.enhanced)[0]
    }catch(error){
      if(signal.aborted||info.parallel||!job.insights||info.sendIds.length<2||!(error instanceof InvalidStage))throw error
      const draft=cliDraft(stepsFor(doc.id),job.enhanced,job.insights)
      const items=draft&&checkAnswers([doc],draft,detailed,job.enhanced)[0].parsed?.items
      if(!items?.length)return {message:error.message}
      const reason='本篇识别未完成，仅保留已核对出处的草稿。'
      const changes=items.map(previous=>({name:previous.name,line:previous.line,reason,previous}))
      return {message:error.message,diagnostics:{items:[],warnings:[reason],
        issues:changes.map(({line,name,reason})=>({line,name,reason})),audit:{version:1,changes}}}
    }
  }
  async function step(doc,key,label,produce,inputHash){
    const docId=doc.id
    const prev=memo.steps.find(s=>s.key===key&&s.docId===docId)
    if(prev){
      if(inputHash&&prev.inputHash!==inputHash)stale('识别阶段输入已变化，请重新确认。')
      return prev.value
    }
    await current(req=>{
      req.cli.label=(info.sendIds.length>1?(info.sendIds.indexOf(docId)+1)+'/'+info.sendIds.length+' · ':'')+label
      req.currentTitles=[doc.title]
      progress(req,docId,key,label,'running')
    })
    signal.throwIfAborted()
    let value
    try{value=await produce()}catch(error){
      if(info.parallel&&!signal.aborted)await current(req=>progress(req,docId,key,label,'failed'))
      throw error
    }
    signal.throwIfAborted()
    await current(async req=>{
      const saved={docId,key,value,...(inputHash?{inputHash}:{}),signature:hash([memo.key,docId,key,value,...(inputHash?[inputHash]:[])])}
      progress(req,docId,key,label,'complete')
      const next={...memo,steps:[...memo.steps,saved]}
      await store.remember(root,next)
      memo=next
      req.cli.completedSteps=memo.steps.length
    })
    return value
  }
  async function run(doc,args){
    login??=(async()=>{
      await runner.login({signal})
      await runner.verify?.(settings)
      const usage=await runner.usage?.({signal})
      signal.throwIfAborted()
      if(usage?.available&&usage.exhausted){
        const resets=Math.max(...usage.windows.filter(w=>w.usedPercent>=100).map(w=>w.resetsAt))
        if(resets>Date.now()/1000){
          const when=new Date(resets*1000).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false})
          throw new AiRunnerError('CLI 额度已达上限，预计北京时间 '+when+' 重置。本次未发送材料。')
        }
      }
    })()
    await login
    await current(req=>{
      if(!req.startedIds.includes(doc.id))req.startedIds.push(doc.id)
    })
    signal.throwIfAborted()
    return runner.run({...args,profile:job.profile,...(native?{nativeSelection:info.settings.nativeSelection}:{}),beforeSend:()=>current(()=>signal.throwIfAborted())})
  }
  async function loadMemo(req){
    const m=await store.checkpoint(root)
    verifyCliMemo(root,req,m)
    if(m.instruction!==settings.instruction)stale('识别要求已变化，请重新选择。')
    // A pre-upgrade partial extraction and its audit cannot stand in for a
    // full-document pass. Preserve the verified index and completed pages.
    if(info.mode==='deep'){
      const legacy=new Set(m.steps.filter(s=>/^extract-\d+$/.test(s.key)).map(s=>s.docId))
      if(legacy.size)m.steps=m.steps.filter(s=>!legacy.has(s.docId)||s.key==='understand'||
        req.pages.some(p=>p.docId===s.docId)||req.failures.some(f=>f.docId===s.docId))
    }
    req.cli.completedSteps=m.steps.length
    return m
  }
  try{
    memo=await current(loadMemo)
    await scheduledDocuments(info.sendIds,info.parallel,signal,async id=>{
      const doc=docs.find(d=>d.id===id)
      if(await current(req=>req.pages.some(p=>p.docId===id)||req.failures.some(f=>f.docId===id)))return
      let answer
      try{answer=await recognize(doc)}
      catch(error){failedDoc??=doc;throw error}
      await current(async req=>{
        const input=req.inputs.find(i=>i.docId===id)
        const group=req.groups.find(g=>g.docIds.includes(id))
        recordAnswer(req,input,group.groupId,answer)
      })
    })
    if(info.parallel||info.mode==='deep')await deliver(job,docs,settings,signal)
    await current(async(req,w,ledger)=>{
      req.cli.label='已完成'
      await finalize(ledger,req,w)
    })
    info.status='complete'
  }catch(error){
    if(signal.aborted)return
    await checkpoint(job,async(req,w,ledger)=>{
      let valid=true,profileIssue
      try{verifyCliSources(root,req,w)}catch(issue){
        valid=false
        if(issue instanceof CliProfileError)profileIssue=issue.message
      }
      if(native)try{verifyNativeRoute(runner,req.settings.nativeSelection)}
      catch{valid=false;profileIssue='DSH 默认模型或推理强度已变化，已停止识别，请重新核对。'}
      const settingsError=['modelNotFound','unsupportedEffort'].includes(error?.reason)
      if(valid&&!memo){
        try{memo=await loadMemo(req)}catch{valid=false}
      }
      const canResume=valid&&!!memo&&!settingsError&&(!native||!!req.settings.nativeSelection&&error?.reason!=='nativeModelChanged')
      req.cli.resumable=canResume
      req.currentTitles=[]
      req.message=profileIssue??(!valid?'文档已变化，已停止后台识别，请重新核对。':
        error instanceof AiRunnerError?error.message:canResume?'后台识别中断，已保留完成的步骤。':'断点无法核对，请重新选择。')
      if(settingsError&&valid){
        for(const docId of req.sendIds)if(!req.pages.some(p=>p.docId===docId)&&!req.failures.some(f=>f.docId===docId))
          req.failures.push({docId,message:req.message,reason:error.reason})
        await finalize(ledger,req,w)
      }else req.jobStatus='error'
      if(canResume&&failedDoc){
        const draft=cliDraft(stepsFor(failedDoc.id),job.enhanced,job.insights,info.mode==='quick')
        req.cli.draftCount=draft?.items.length??0
      }
    }).catch(()=>{}) // A lost project or lease cannot commit to a new owner.
    info.status='error'
  }
}
