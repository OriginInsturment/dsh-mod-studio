import {randomUUID} from 'node:crypto'
import {AiRunnerError,unavailableRunner} from './ai-contract.mjs'
const runAi=typeof __STUDIO_DESKTOP_AI__!=='undefined'&&__STUDIO_DESKTOP_AI__?
  unavailableRunner:async args=>(await import('./ai-runner.mjs')).runAi(args)
import {schema,groupSchema,deepSchema,deepGroupSchema,checkAnswers,noItems,modelSource,withEnglishHints} from './ai-document.mjs'
import {withInsights} from './insight-protocol.mjs'
import {partitioned,scheduledDocuments} from './recognition-batches.mjs'
import {recognitionPrompt} from './recognition-stages.mjs'
import {assertCurrent,workspace,selectedDesignDocs,designDigest} from './shell/design-model.mjs'
import {hash,readWorkspace,withWorkspaceLock,stale} from './review-store.mjs'
import {selection,recognitionIndex,latest,running,currentPageKey,savePage,auditOnly} from './recognition-cache.mjs'
import {executeCli,cliStatus,cliScope,nativeRoute,verifyNativeRoute,verifyCliMemo,verifyCliSources,trackCli,cliBusy} from './cli-workflow.mjs'

import {dispatchFor,scopeOf as jobScope,snapshot,controlTasks,runDispatch,advanceAutomatic,desktopProgress,stalledHandoff} from './recognition-dispatch.mjs'
const changed='文档、工程或识别批次已变化，请检查后重新识别。'
const lease=()=>Date.now()+330000
const threadError='无法核实原工程对话，未新建对话。请检查对话记录。'
const threadKey=(root,req)=>hash([root,req.modId,req.requestId,req.threadId,...(req.replacedThreads?[req.replacedThreads]:[])])
export function projectThread(ledger,modId){
  let threadId
  const retired=new Set()
  for(const req of ledger.requests){
    if(req.source!=='model'||req.transport!=='chat'||req.modId!==modId||!req.threadKey&&!req.threadId&&!req.replacedThreads)continue
    if(typeof req.threadId!=='string'||!req.threadId.trim()||req.threadId.length>512||req.threadKey!==threadKey(ledger.root,req))stale(threadError)
    if(req.replacedThreads!==undefined){
      const chain=req.replacedThreads
      if(req.replaceBusy!==true||!Array.isArray(chain)||!chain.length||threadId&&chain[0]!==threadId)stale(threadError)
      for(const old of chain){
        if(typeof old!=='string'||!old||retired.has(old))stale(threadError)
        retired.add(old)
      }
    }else if(threadId&&threadId!==req.threadId)stale(threadError)
    if(retired.has(req.threadId))stale(threadError)
    threadId=req.threadId
  }
  return threadId
}
async function defaultChat(args){
  const {runChat}=typeof __STUDIO_DESKTOP_AI__!=='undefined'&&__STUDIO_DESKTOP_AI__?
    {runChat:unavailableRunner}:await import('./recognition-thread.mjs')
  return runChat(args)
}
function modeSnapshot(req){
  if(!req.settings)return {}
  const {model,effort,instructionHash}=req.settings
  return {...(req.parallel?{parallel:req.parallel,requestCount:req.requestCount,concurrency:req.concurrency,
    ...(req.chatCount!==undefined?{chatCount:req.chatCount}:{})}:{}),...(req.mode===undefined?{}:{mode:req.mode,stages:req.stages}),settings:{model,effort,instructionHash,...(model==='dsh-native'?{nativeSelection:req.settings.nativeSelection??null}:{})}}
}
function project(req,active){
  if(!req)return {status:'idle'}
  const {requestId:jobId,planId,docIds,designDigest,batchId,done=0,jobStatus,message,
    sendIds=[],reuseIds=[],failures=[],currentTitles=[],pages=[]}=req
  const interrupted=jobStatus==='running'&&!running(req)
  return {...modeSnapshot(req),jobId,planId,docIds,designDigest,done,total:docIds.length,batchId,...(req.desktop?{desktop:true}:{}),
    ...(req.cli?cliStatus(req,active,interrupted):{}),
    ...(req.panelOnly?{panelOnly:true}:{}),
    ...(!interrupted?snapshot(req,active):{}),
    ...(req.receipt?{receipt:req.receipt}:{}),
    ...(req.auditCount?{auditCount:req.auditCount}:{}),
    ...(req.transport==='chat'?{transport:'chat',threadId:req.threadId,replaceBusy:req.replaceBusy===true}:{}),
    sendIds,reuseIds,failures,currentTitles:interrupted?[]:currentTitles,
    failedIds:failures.map(f=>f.docId),completedIds:pages.filter(p=>p.parsed?.items?.length).map(p=>p.docId),
    message:interrupted?'上次识别已中断，请重新确认。':message,
    status:interrupted?'error':jobStatus||'idle'}
}
function fail(req,docId,message,empty=false,reason){
  if(!req.failures.some(f=>f.docId===docId))req.failures.push({docId,message,...(empty?{empty:true}:{}),...(reason==='modelNotFound'?{reason}:{})})
}
function update(req){
  req.expiresAt=req.dispatch?.deadline??(req.cli?Date.now()+15*60000:req.transport==='chat'?Date.now()+30*60000:lease())
  req.done=new Set([...req.reuseIds,...req.pages.map(p=>p.docId),...req.failures.map(f=>f.docId)]).size
}
function recordAnswer(req,input,groupId,{message,empty,parsed,diagnostics,reason}){
  if(message&&!auditOnly(req,parsed,{message,empty,reason}))fail(req,input.docId,message,empty,reason)
  if(parsed||diagnostics)savePage(req,input,groupId,parsed??diagnostics)
}
function matches(w,root,req,input){
  try{
    const [doc]=selectedDesignDocs(w,[input.docId])
    return currentPageKey(root,req.modId,doc,req,w)===input.key
  }catch{return false}
}
async function finalize(ledger,req,w){
  const {valid,staged}=recognitionIndex(ledger,req.modId,w)
  const refs=[]
  for(const input of req.inputs){
    const {docId}=input
    const expected=req.reuse.find(r=>r.docId===docId)
    const entry=(expected?valid:staged).get(docId)
    if(!entry||entry.key!==input.key||(expected?entry.ref.signature!==expected.signature:entry.ref.requestId!==req.requestId))
      fail(req,docId,changed)
    else{
      refs.push(entry.ref)
      if(entry.advisory)req.auditCount=(req.auditCount||0)+entry.issues.length
    }
  }
  if(refs.length){
    // A partially successful request reviews only the verified subset.
    const digest=await designDigest(w,refs.map(r=>r.docId))
    req.batchId='model-'+req.requestId
    req.view={refs,designDigest:digest}
    req.signature=hash([req.batchId,refs,digest])
  }
  req.jobStatus=req.failures.length?'error':'ready'
  req.currentTitles=[]
  if(req.failures.length)req.message=req.failures.length+' 份未完成。'+req.failures[0].message
  update(req)
}

// Lock only the short scheduling/checkpoint operations, never the model call.
export function backgroundRecognition({store,unlocked,serial,verifyProject,aiRunner=runAi,chatRunner,recognitionCli,receiptRunner,desktopTasks,exportText}){
  let active
  const plans=new Map()
  const managed=!!desktopTasks?.recognitionControl&&chatRunner?.desktop===true
  const canAutomate=mode=>!!mode&&managed&&desktopTasks.automaticReady===true&&typeof desktopTasks.automaticPrompt==='function'
  const owns=(job,req)=>req.cli?!req.cli.paused&&job?.owner===req.cli.owner:!req.dispatch||!req.dispatch.paused&&job?.owner===req.dispatch.owner
  function begin(root,req,docs,settings,recover=false){
    if(active)active.controller.abort(active.dispatch?'recognition-detach':undefined)
    const info=project(req,req.cli||req.dispatch)
    active={root,modId:req.modId,controller:new AbortController(),info,scope:jobScope(req),enhanced:req.settings?.evidence===2,
      insights:req.settings?.insights===1,profile:req.settings?.profile,dispatch:req.dispatch,owner:req.cli?.owner??req.dispatch?.owner,recover,phases:new Map(),attached:new Set()}
    if(recover&&req.dispatch&&req.parallel)Object.assign(info,snapshot(req,active))
    if(req.cli){
      const job=active,timer=watch(job),untrack=trackCli(req.cli.owner)
      void executeCli({job,docs,settings,store,runner:settings.model==='dsh-native'?recognitionCli.native:recognitionCli,checkpoint,recordAnswer,finalize,deliver})
        .finally(()=>{untrack();clearInterval(timer);if(active===job)active=undefined})
    }else void work(active,docs,req.groups,settings)
    return structuredClone(info)
  }
  function channel(args){
    if(args.transport==='cli'){
      if(!recognitionCli?.run||!recognitionCli?.login)stale('此宿主尚未提供后台识别。')
      if(args.settings?.model==='dsh-native'&&!recognitionCli.native)stale('当前宿主不支持 DSH 会话。')
      return {...args,cliAvailable:true,desktop:false,nativeSelection:args.settings?.model==='dsh-native'?nativeRoute(recognitionCli.native):undefined}
    }
    if(recognitionCli&&(!managed||args.transport!=='chat'||args.desktop!==true||!args.mode||
       args.automatic!==undefined||args.combine===true||args.replaceBusy!==true))
      stale('请重新选择识别方式并核对聊天范围。')
    if(args.mode!==undefined&&!desktopTasks)stale('请选择桌面识别方式。')
    if(desktopTasks){
      if(args.transport!=='chat'||args.textReceipt!==true)stale('请在新版创作台核对桌面新聊天后再发送。')
      args={...args,desktop:true,teamAvailable:managed}
    }
    return args
  }
  function replacesCliCheckpoint(previous,modId){
    return !!(recognitionCli&&previous?.modId===modId&&previous.cli&&project(previous,active).resumable)
  }
  async function plan(current,args,w,ledger){
    args=channel(args)
    const {signature,summary,options}=await selection(current,args,w,ledger)
    const planId=randomUUID()
    if(plans.size>=100)plans.delete(plans.keys().next().value)
    const replacesCheckpoint=replacesCliCheckpoint(latest(ledger),options.modId)
    const priorChats=recognitionCli&&options.transport==='chat'&&summary.sendIds.length?
      await desktopTasks.priorChats?.(current.root,options.modId,options.mode,ledger,{...options,...summary}):undefined
    plans.set(planId,{signature,replacesCheckpoint,priorChats})
    return {planId,...summary,...(priorChats?{priorChats:structuredClone(priorChats)}:{}),...(options.mode===undefined?{}:modeSnapshot(options)),...(options.transport!=='cli'&&(receiptRunner||desktopTasks)?{textReceipt:args.textReceipt===true}:{}),
      ...(replacesCheckpoint?{replacesCheckpoint:true}:{}),
      ...(options.transport==='cli'?{cli:true}:desktopTasks?{desktop:true,
        ...(recognitionCli?{panelOnly:true,automaticAvailable:false}:{automaticAvailable:!options.parallel&&canAutomate(options.mode)})}:{})}
  }
  async function read(current,{jobId,planId}){
    const ledger=await unlocked(current.root)
    const req=latest(ledger)
    if(!req||req.modId!==current.project.modId||jobId!==undefined&&jobId!==req.requestId||
      planId!==undefined&&planId!==req.planId)return {status:'idle'}
    const info=project(req,active)
    if(info.status==='running')await desktopProgress(desktopTasks,current.root,req,info)
    if(info.status==='running'&&!jobId&&!planId&&req.inputs){
      // A restored panel did not witness confirmation. Never attribute a
      // completed page to the newer text already on disk at reopen.
      const w=workspace(await readWorkspace(current.root))
      info.changedIds=req.inputs.filter(input=>!matches(w,current.root,req,input)).map(input=>input.docId)
    }
    if(info.status==='ready'||info.status==='error'&&req.batchId){
      try{
        const w=workspace(await readWorkspace(current.root))
        if(info.status==='ready')await assertCurrent(w,req)
        const index=req.inputs&&recognitionIndex(ledger,req.modId,w)
        const view=index?index.view(req):req.parsed
        if(!view||view.historyOnly)throw Error()
        const emptyIds=view.emptyIds??(!view.items.length?req.docIds:[])
        // t20 compatibility is strictly read-only. Derive advisory failures
        // from verified owners in this signed view, never from prose alone.
        if(index&&view.items.length&&!emptyIds.length&&req.settings?.insights===1){
          const notes=new Map()
          for(const id of view.docIds){
            const entry=index.currentEntry(req,id)
            if(entry?.advisory)notes.set(id,entry)
          }
          if(notes.size){
            info.auditCount=[...notes.values()].reduce((n,e)=>n+e.issues.length,0)
            const remaining=info.failures.filter(f=>notes.get(f.docId)?.ref.requestId!==req.requestId)
            if(info.status==='error'&&!info.resumable&&remaining.length<info.failures.length){
              await assertCurrent(w,req)
              if(!remaining.length&&(view.designDigest!==req.designDigest||req.docIds.length!==view.docIds.length||
                req.docIds.some((id,i)=>id!==view.docIds[i]||!index.currentEntry(req,id))))throw Error()
              info.failures=remaining
              info.failedIds=remaining.map(f=>f.docId)
              info.message=remaining.length?remaining.length+' 份未完成。'+remaining[0].message:undefined
              if(!remaining.length)info.status='ready'
            }
          }
        }
        if(emptyIds.length){
          // Read-only migration, including views which reused an older empty page.
          info.failures=[...info.failures,...emptyIds.map(docId=>({docId,message:noItems,empty:true}))]
          info.failedIds=info.failures.map(f=>f.docId)
          info.reuseIds=info.reuseIds.filter(id=>!emptyIds.includes(id))
          info.status='error'
          info.message=noItems
          if(!view.items.length)delete info.batchId
        }
        info.count=view.items.length
      }catch{
        if(info.status==='ready')return {status:'idle'}
        delete info.batchId
      }
    }
    return info
  }
  async function control(current,args){
    const {root,project:{modId}}=current
    const ledger=await unlocked(root)
    const req=latest(ledger)
    if(req?.cli){
      if(!recognitionCli||args.confirm!==true||req.modId!==modId||req.requestId!==args.jobId||
         req.planId!==args.planId||req.batchId||args.dispatchRejected||
         !(req.jobStatus==='running'||req.cli.resumable&&req.jobStatus==='error'))stale(changed)
      if(args.action==='review-ai-pause'){
        if(req.jobStatus!=='running')stale()
        req.cli.paused=true
        update(req)
        await store.save(root,ledger)
        if(active?.info.jobId===req.requestId){active.controller.abort();active=undefined}
        return project(req)
      }
      if(owns(active,req)&&running(req))return project(req,active)
      if(cliBusy(req))stale('后台任务仍在运行，请勿重复启动。')
      await verifyProject(root,modId)
      const w=workspace(await readWorkspace(root))
      const docs=verifyCliSources(root,req,w)
      if(req.settings.model==='dsh-native')verifyNativeRoute(recognitionCli.native,req.settings.nativeSelection,true)
      const memo=await store.checkpoint(root)
      if(req.parallel)verifyCliMemo(root,req,memo)
      else if(memo?.key!==cliScope(root,req)||typeof memo.instruction!=='string'||
         (memo.instruction?hash(memo.instruction):'')!==req.settings.instructionHash)stale(changed)
      Object.assign(req.cli,{owner:randomUUID(),pid:process.pid,paused:false,resumable:false,draftCount:0})
      req.jobStatus='running'
      delete req.message
      update(req)
      await store.save(root,ledger)
      const {model,effort}=req.settings
      return begin(root,req,docs,{model,effort,instruction:memo.instruction},true)
    }
    if(!managed||!req?.dispatch||args.confirm!==true||req.modId!==modId||!running(req)||
      req.requestId!==args.jobId||req.planId!==args.planId)stale(changed)
    await verifyProject(root,modId)
    const memo=await store.checkpoint(root)
    if(!memo||memo.key!==hash([root,jobScope(req)])||req.expiresAt!==req.dispatch.deadline||
      (memo.instruction?hash(memo.instruction):'')!==req.settings.instructionHash)stale(changed)
    if(args.action==='review-ai-pause'){
      if(args.dispatchRejected===true){
        if(!req.automatic||req.dispatch.paused||!owns(active,req)||active.recover)stale(changed)
        const progress=project(req,active)
        await desktopProgress(desktopTasks,root,req,progress)
        if(progress.tasks.some(t=>t.phase!=='waiting'))return progress
        req.message='桌面拒绝了调度请求，已暂停。请停止等待后检查权限，创作台不会重发。'
      }
      req.dispatch.paused=true
      await store.save(root,ledger)
      if(active?.info.jobId===req.requestId){
        active.controller.abort('recognition-detach')
        active=undefined
      }
      await controlTasks(desktopTasks,root,req,'pause')
      return project(req)
    }
    if(owns(active,req))return project(req,active)
    const w=workspace(await readWorkspace(root))
    const docs=selectedDesignDocs(w,req.docIds)
    if(req.designDigest!==await designDigest(w,req.docIds)||!req.inputs.every(i=>matches(w,root,req,i)))stale(changed)
    await controlTasks(desktopTasks,root,req,'resume')
    delete req.message
    req.dispatch.paused=false
    req.dispatch.owner=randomUUID()
    try{await store.save(root,ledger)}catch(e){
      await controlTasks(desktopTasks,root,req,'pause')
      throw e
    }
    const {model,effort}=req.settings
    return begin(root,req,docs,{model,effort,instruction:memo.instruction},true)
  }
  async function cancel(current,args){
    const ledger=await unlocked(current.root)
    const req=latest(ledger)
    if(!args.jobId||req?.requestId!==args.jobId||req.modId!==current.project.modId||
      args.planId!==undefined&&args.planId!==req.planId)stale('未找到本次识别，请刷新批次。')
    if(req.jobStatus==='running'||req.cli?.resumable){
      if(req.dispatch){
        req.dispatch.paused=true
        await store.save(current.root,ledger)
        if(active?.info.jobId===args.jobId){
          active.controller.abort('recognition-detach')
          active=undefined
        }
        await controlTasks(desktopTasks,current.root,req,'cancel')
      }
      req.jobStatus='cancelled'
      if(req.cli)req.cli.resumable=false
      req.currentTitles=[]
      await store.save(current.root,ledger)
      if(active?.info.jobId===args.jobId){
        active.info.status='cancelled'
        active.controller.abort()
      }
      if(req.dispatch||req.cli)await store.remember(current.root,null)
    }
    return project(req)
  }
  async function reset(projectPath){
    plans.clear()
    const job=active
    active=undefined
    if(!job||job.info.status!=='running')return
    job.controller.abort(job.dispatch?'recognition-detach':undefined)
    const {root,modId,info}=job
    // This runs inside the host queue after a project switch. Check the old
    // path afresh; never release a different owner's newer request.
    try{
      if(await projectPath(root)!==root)return
      await withWorkspaceLock(root,async()=>{
        const ledger=await unlocked(root)
        const req=latest(ledger)
        if(req?.requestId===info.jobId&&req.modId===modId&&req.jobStatus==='running'){
          if(req.dispatch){
            if(!owns(job,req))return
            req.dispatch.paused=true
            await controlTasks(desktopTasks,root,req,'pause')
          }else if(req.cli){
            if(!owns(job,req))return
            req.cli.paused=true
          }else req.jobStatus='cancelled'
          req.currentTitles=[]
          await store.save(root,ledger)
        }
      })
    }catch{/* An unreachable old root must not block changing projects. */}
  }
  async function stopWaiting(job,timeout=false){
    if(job!==active||job.controller.signal.aborted)return
    await withWorkspaceLock(job.root,async()=>{
      const ledger=await unlocked(job.root),req=latest(ledger)
      if(req?.requestId!==job.info.jobId||!running(req)||!owns(job,req))return
      if(timeout&&!await stalledHandoff(desktopTasks,job,req))return
      req.dispatch.paused=true
        req.message=timeout?(req.panelOnly?'等待交接 2 分钟仍未收到材料请求，已暂停。请查看识别聊天，若已停止请点「停止等待」，勿重复发送。':
          '等待交接 2 分钟仍未收到任务聊天的材料请求，已暂停。若聊天只阅读了消息或建聊被拒，请停止等待。'):
        req.message||'放行已停止。请核对聊天、项目设置和原稿是否变化。'
      await store.save(job.root,ledger)
      job.controller.abort('recognition-detach')
      active=undefined
      await controlTasks(desktopTasks,job.root,req,'pause')
    })
  }
  function watch(job){
    let checking=false
    const timer=setInterval(async()=>{
      if(checking||job!==active||job.controller.signal.aborted)return
      checking=true
      try{
        await serial(async()=>{
          if(job!==active||job.info.status!=='running')return
          const r=latest(await unlocked(job.root))
          if(r?.requestId!==job.info.jobId||!running(r)||!owns(job,r)){
            job.info.status='cancelled'
            job.controller.abort(job.dispatch?'recognition-detach':undefined)
          }else if(job.dispatch){
            try{
              if(job.blocked||r.modId!==job.modId||jobScope(r)!==job.scope)stale()
              if(job.dispatch.automatic)await advanceAutomatic(desktopTasks,job,r)
              if(await stalledHandoff(desktopTasks,job,r))await stopWaiting(job,true)
            }catch{
              job.blocked=true
              await stopWaiting(job)
            }
          }
        })
      }catch{/* The next checkpoint revalidates the lease before any send or save. */}
      finally{checking=false}
    },job.dispatch?.automatic?750:1500)
    timer.unref()
    return timer
  }
  function checkpoint(job,operation){
    return serial(async()=>{
      const {root,modId,info}=job
      if(job!==active||job.controller.signal.aborted)stale()
      await verifyProject(root,modId)
      return withWorkspaceLock(root,async()=>{
        const ledger=await unlocked(root)
        const req=latest(ledger)
        if(req?.requestId!==info.jobId||req.modId!==modId||!running(req)||req.batchId||
           !owns(job,req)||jobScope(req)!==job.scope||!req.desktop&&req.transport==='chat'&&
           (req.threadId!==info.threadId||projectThread(ledger,modId)!==info.threadId))stale()
        const w=workspace(await readWorkspace(root))
        const value=await operation(req,w,ledger)
        update(req)
        await store.save(root,ledger)
        if((req.dispatch||req.cli&&!req.cli.resumable)&&req.jobStatus!=='running')await store.remember(root,null).catch(()=>{})
        return value
      })
    })
  }
  async function inProjectThread(job,args){
    if(job.threadFailure)throw new AiRunnerError('前一组聊天中断，本篇尚未发送。')
    const {root,modId,info}=job
    // An injected runner must never cause an implicit live model invocation.
    const run=chatRunner??(aiRunner===runAi?defaultChat:null)
    if(!run)throw new AiRunnerError('未配置工程对话服务。')
    if(desktopTasks){
      const input={...args,root,modId,jobId:info.jobId,mode:info.mode,beforeRelease:async()=>{
      // The release UI action already owns the host queue. Do not re-enter serial().
      if(job!==active||job.controller.signal.aborted)stale(changed)
      await verifyProject(root,modId)
      await withWorkspaceLock(root,async()=>{
        const req=latest(await unlocked(root))
        if(req?.requestId!==info.jobId||!running(req)||!owns(job,req)||req.batchId||jobScope(req)!==job.scope)stale(changed)
        const w=workspace(await readWorkspace(root))
        if(!req.inputs.every(i=>matches(w,root,req,i)))stale(changed)
      })
    },beforeSend:()=>checkpoint(job,(req,w)=>{
      for(const d of args.docs)if(!matches(w,root,req,req.inputs.find(i=>i.docId===d.id)))stale(changed)
    })}
      return job.dispatch?runDispatch(job,input,run,checkpoint):run(input)
    }
    if(receiptRunner)return run({...args,beforeSend:()=>checkpoint(job,(req,w)=>{
      for(const d of args.docs)if(!matches(w,root,req,req.inputs.find(i=>i.docId===d.id)))stale(changed)
    })})
    const onThread=async (threadId,replaced)=>{
      if(typeof threadId!=='string'||!threadId.trim()||threadId.length>512||
        replaced!==undefined&&(!info.replaceBusy||replaced!==info.threadId||threadId===replaced)||
        info.threadId&&threadId!==info.threadId&&!replaced)
        throw new AiRunnerError(threadError)
      if(info.threadId===threadId)return
      // Persist before the first turn. A failed or cancelled turn must not
      // orphan the conversation or quietly create another one on restart.
      await checkpoint(job,(req,w,ledger)=>{
        if(replaced)(req.replacedThreads??=[]).push(replaced)
        req.threadId=threadId
        req.threadKey=threadKey(root,req)
        if(projectThread(ledger,modId)!==threadId)stale(threadError)
      })
      info.threadId=threadId
    }
    const reply=await run({...args,root,modId,threadId:info.threadId,replaceBusy:info.replaceBusy,onThread})
    if(!info.threadId)throw new AiRunnerError('工程对话没有返回可复用的编号，未接受本轮结果。')
    return reply
  }
  // A confirmed selection may involve several background groups, but only
  // one separate TXT per document and one short receipt turn for all links.
  async function deliver(job,docs,settings,signal,updateReceipt=checkpoint){
    const {root,modId,info}=job
    const current=(req,w)=>{
      if(!req.inputs.every(input=>matches(w,root,req,input)))stale(changed)
    }
    const split=partitioned(info.parallel)&&info.transport==='chat'
    const docId=docs[0]?.id
    const localOnly=info.transport==='cli'||!info.sendIds.length||split&&!info.sendIds.includes(docId)
    const finalRole=info.parallel==='category'?(info.mode==='quick'?'mechanics':'audit'):info.mode
    const jobId=split?job.dispatch?.tasks.find(t=>t.docId===docId&&t.role===finalRole)?.jobId:
      job.dispatch?.tasks.at(-1)?.jobId??info.jobId
    let selected=info.threadId,delivered=false
    try{
      const pages=await updateReceipt(job,(req,w,ledger)=>{
        current(req,w)
        const {staged,valid}=recognitionIndex(ledger,modId,w)
        if(!split){
          req.currentTitles=[]
          req.receipt={status:'sending'}
        }else req.receipt??={status:'pending',files:[]}
        return docs.map(doc=>{
          const ref=req.reuse.find(r=>r.docId===doc.id)
          const entry=(ref?valid:staged).get(doc.id)
          const failure=req.failures.find(r=>r.docId===doc.id)
          if(entry&&(entry.ref.requestId!==(ref?.requestId??req.requestId)||ref&&ref.signature!==entry.ref.signature))stale(changed)
          const rejected=req.pages.find(p=>p.docId===doc.id)?.parsed
          const cache=new Map()
          const items=entry?.items.map(item=>({...item,checks:modelSource(doc,item,cache,entry.items).source?.checks}))||[]
          return {docId:doc.id,title:doc.title,items,issues:entry?.issues||rejected?.issues,empty:failure?.empty,message:failure?.message}
        })
      })
      if(!pages.some(page=>page.items.length||page.issues?.length||page.empty)){
        if(desktopTasks&&!localOnly)throw Error('本次没有可导出的识别结果。')
        if(!split)await updateReceipt(job,req=>{delete req.receipt})
        return
      }
      signal.throwIfAborted()
      const reports=[]
      for(const [index,page] of pages.entries()){
        signal.throwIfAborted()
        const label=(pages.length>1?(index+1)+' - ':'')+(page.title||'识别结果')
        const file=await exportText(page,label,(job.dispatch||localOnly)?hash([info.jobId,page.docId]):undefined)
        reports.push({...file,docId:page.docId})
      }
      await updateReceipt(job,(req,w)=>{
        current(req,w)
        if(localOnly&&req.receipt.status!=='error')req.receipt.status='saved'
        const entries=reports.map(({docId,path,name})=>({docId,path,name}))
        req.receipt.files=split?[...req.receipt.files.filter(f=>!entries.some(e=>e.docId===f.docId)),...entries]
          .sort((a,b)=>req.docIds.indexOf(a.docId)-req.docIds.indexOf(b.docId)):entries
      })
      if(localOnly)return
      const link=reports.map(f=>f.link).join('\n\n')
      if(desktopTasks){
        await updateReceipt(job,async(req,w)=>{
          current(req,w)
          await desktopTasks.receipt({root,modId,jobId},{links:reports.map(f=>f.link),finalReply:link})
          delivered=true
          if(req.receipt.status!=='error')req.receipt.status='saved'
        })
        return
      }
      await receiptRunner({root,modId,settings,signal,link,threadId:info.threadId,replaceBusy:info.replaceBusy,
        beforeSend:()=>updateReceipt(job,current),
        onThread:async(id,replaced)=>{
          if(typeof id!=='string'||!id.trim()||id.length>512||replaced!==info.threadId||
             id===replaced||replaced&&!info.replaceBusy)throw new AiRunnerError(threadError)
          selected=id
        },
        onStarted:async id=>{
          if(!selected||id!==selected)throw new AiRunnerError(threadError)
          if(id===info.threadId)return
          await updateReceipt(job,(req,w,ledger)=>{
            if(info.threadId)req.replacedThreads=[info.threadId]
            req.threadId=id
            req.threadKey=threadKey(root,req)
            if(projectThread(ledger,modId)!==id)stale(threadError)
          })
          info.threadId=id
        }})
      if(!selected||info.threadId!==selected)throw new AiRunnerError(threadError)
      await updateReceipt(job,req=>{req.receipt.status='sent'})
    }catch{
      signal.throwIfAborted()
      if(!localOnly&&desktopTasks&&!delivered){
        try{
          await updateReceipt(job,()=>desktopTasks.receipt({root,modId,jobId},{
            status:'failed',links:[],finalReply:'未能提供 TXT 链接，请返回创作台查看识别结果和错误提示。'}))
        }catch{
          // The desktop task may already be closed. Preserve the local error below.
        }
      }
      await updateReceipt(job,req=>{
        req.receipt={...req.receipt,status:'error',message:req.receipt?.files?.length?
          'TXT 已保存在本机，聊天链接未确认。无需重新识别。':'未生成 TXT，请核对来源或本机存储。'}
      })
    }
  }
  async function work(job,docs,groups,settings){
    const {info,controller:{signal}}=job
    const timer=watch(job)
    const source=new Map(docs.map(d=>[d.id,d]))
    try{
      const split=partitioned(info.parallel)
      await scheduledDocuments(groups,info.parallel,signal,async group=>{
        const valid=await checkpoint(job,(req,w)=>{
          const batch=[]
          for(const docId of group.docIds){
            const input=req.inputs.find(i=>i.docId===docId)
            if(!matches(w,job.root,req,input))fail(req,docId,changed)
            else batch.push(source.get(docId))
          }
          req.currentTitles=batch.map(d=>d.title)
          req.startedIds=[...new Set([...req.startedIds,...batch.map(d=>d.id)])]
          return batch
        })
        if(!valid.length)return
        signal.throwIfAborted()
        let answers
        try{
          const grouped=valid.length>1
          const deep=!!desktopTasks&&['team','deep'].includes(info.mode)
          const prompt=recognitionPrompt(grouped?valid:valid[0],settings?.instruction,!!desktopTasks,job.enhanced,deep,job.insights)
          const shape=deep?(grouped?deepGroupSchema:deepSchema):(grouped?groupSchema:schema)
          const output=job.enhanced?withEnglishHints(shape):shape
          const args={prompt,schema:job.insights?withInsights(output):output,signal,settings,
            ...(info.transport==='chat'?{docs:valid}:{})}
          const reply=info.transport==='chat'?await inProjectThread(job,args):await aiRunner(args)
          answers=checkAnswers(valid,reply,deep,job.enhanced)
        }catch(e){
          signal.throwIfAborted()
          if(job.dispatch&&split){
            await checkpoint(job,req=>{
              req.message='《'+valid[0].title+'》识别不完整，请核对原聊天后继续。不会重新发送已交回的组。'
            })
            throw e
          }
          if(job.dispatch&&info.mode==='team'){
            await checkpoint(job,async req=>{
              await controlTasks(desktopTasks,job.root,req,'cancel')
              for(const d of valid)fail(req,d.id,e instanceof AiRunnerError?e.message:'分组识别未完成。')
              req.jobStatus='error'
              req.message=req.failures[0].message
              req.currentTitles=[]
            })
            info.status='error'
            job.controller.abort()
            return
          }
          const message=e instanceof AiRunnerError?e.message:info.transport==='chat'?
            (info.threadId?'工程对话识别失败，请检查对话或网络。':'无法启动工程对话，请检查登录与网络。'):
            '后台 AI 识别失败，请检查登录与网络后重试。'
          if(info.transport==='chat')job.threadFailure=new AiRunnerError(message)
          answers=valid.map(()=>({message,reason:e instanceof AiRunnerError?e.reason:undefined}))
        }
        for(const [i,doc] of valid.entries()){
          signal.throwIfAborted()
          await checkpoint(job,(req,w)=>{
            const input=req.inputs.find(d=>d.docId===doc.id)
            if(!matches(w,job.root,req,input))fail(req,doc.id,changed)
            else if(!req.pages.some(p=>p.docId===doc.id))recordAnswer(req,input,group.groupId,answers[i])
            req.currentTitles=valid.slice(i+1).map(d=>d.title)
          })
        }
        if(split)await deliver(job,valid,settings,signal)
      })
      if(split){
        const cached=docs.filter(d=>info.reuseIds.includes(d.id))
        if(cached.length)await deliver(job,cached,settings,signal)
      }else if(info.transport==='chat'&&(info.panelOnly?info.parallel||info.mode==='deep':(receiptRunner||desktopTasks)))await deliver(job,docs,settings,signal)
      await checkpoint(job,(req,w,ledger)=>finalize(ledger,req,w))
      info.status='complete'
    }catch{
      if(active===job&&!signal.aborted&&job.dispatch&&partitioned(info.parallel)){
        await stopWaiting(job).catch(()=>{})
      }else if(active===job&&!signal.aborted){
        info.status='error'
        await checkpoint(job,req=>{
          Object.assign(req,{jobStatus:'error',message:changed,currentTitles:[]})
        }).catch(()=>{}) // A lost host or unreachable project has a bounded lease.
      }
    }finally{
      clearInterval(timer)
      if(active===job)active=undefined
      if(job.dispatch&&!signal.aborted)job.controller.abort('recognition-detach')
    }
  }
  async function start(current,args,w,ledger){
    args=channel(args)
    const {root,project:{modId}}=current
    if(args.confirm!==true)throw Error('请先核对勾选的文档并确认发送。')
    if(receiptRunner&&args.transport==='chat'&&args.textReceipt!==true)stale('请重开新版创作台，核对 TXT 回传方式后再发送。')
    const {planId}=args
    const last=latest(ledger)
    const {docs,options,settings,summary,signature,inputs,reuse,groups}=await selection(current,args,w,ledger)
    if(args.automatic!==undefined&&typeof args.automatic!=='boolean'||args.automatic&&(options.parallel||!canAutomate(options.mode)))
      stale('未能确认本机识别区绑定，请改用手动调度。')
    // The receipt may have been lost. Return the existing task without
    // consuming even a newly acquired lease or launching a second process.
    if(planId&&last?.planId===planId&&hash(options)===last.optionsHash)return read(current,{planId})
    if(running(last))throw Error('已有识别任务在进行，请勿重复发送。')
    const plan=plans.get(planId)
    if(plan?.signature!==signature)stale('待发送文档或缓存已变化，请重新核对并确认。')
    if(args.newChat!==undefined&&(args.newChat!==true||!plan.priorChats||partitioned(options.parallel)))stale('聊天选择已变化，请重新确认。')
    if(args.busyChatKeys!==undefined&&(!partitioned(options.parallel)||!Array.isArray(args.busyChatKeys)||
       args.busyChatKeys.some(k=>typeof k!=='string'||!Object.hasOwn(plan.priorChats??{},k))))stale('原聊天选择无效，请重新核对。')
    if(plan.priorChats&&!args.newChat&&hash([plan.priorChats])!==hash([await desktopTasks.priorChats(root,modId,options.mode,ledger,{...options,...summary})]))
      stale('原识别聊天已变化，请重新核对。')
    if(plan.replacesCheckpoint!==replacesCliCheckpoint(last,modId))stale('原识别断点状态已变化，请重新核对后确认。')
    if(args.automatic&&groups.length){
      try{await desktopTasks.validateAutomaticArea(root)}
      catch{stale('无法验证本机识别区目录，未发送调度请求。请核对绑定。')}
    }
    plans.delete(planId)
    const requestId=randomUUID()
    const req={requestId,planId,optionsHash:hash(options),...options,...summary,
      inputs,reuse,groups:groups.map(docIds=>({groupId:randomUUID(),docIds})),
      pages:[],failures:[],startedIds:[],scope:'selected',source:'model',jobStatus:'running',...(desktopTasks&&options.transport!=='cli'?{desktop:true}:{}),
      seq:++ledger.seq,createdAt:new Date().toISOString()}
    if(req.transport==='chat'&&!desktopTasks){
      const threadId=projectThread(ledger,modId)
      if(threadId){
        req.threadId=threadId
        req.threadKey=threadKey(root,req)
      }
    }
    let dispatchPrompt
    if(recognitionCli&&req.transport==='chat')req.panelOnly=true
    if(req.transport==='cli'){
      req.cli={owner:randomUUID(),pid:process.pid,paused:false,resumable:false,completedSteps:0,label:'准备识别'}
      if(groups.length)await store.remember(root,{key:cliScope(root,req),instruction:settings.instruction,steps:[]})
    }else if(managed&&req.mode&&groups.length){
      if(args.automatic)req.automatic=true
      req.dispatch=dispatchFor(req)
      if(plan.priorChats&&!args.newChat){
        const reused=Object.entries(plan.priorChats).filter(([k])=>!args.busyChatKeys?.includes(k))
        if(reused.length)req.dispatch.priorChats=Object.fromEntries(reused)
      }
      if(req.automatic)dispatchPrompt=desktopTasks.automaticPrompt({tasks:req.dispatch.tasks,
        mode:req.mode,modId,settings:{model:settings.model,effort:settings.effort},deadline:req.dispatch.deadline})
      await store.remember(root,{key:hash([root,jobScope(req)]),instruction:settings.instruction||''})
    }
    update(req)
    ledger.requests.push(req)
    if(!groups.length){
      // A cache-only request already owns the store lock. Reuse the verified
      // pages locally, without starting a worker or posting to a chat.
      if((req.parallel||req.mode==='deep')&&(req.cli||req.panelOnly)){
        const job={root,modId,info:project(req)}
        await deliver(job,docs,settings,new AbortController().signal,(_,op)=>op(req,w,ledger))
      }
      await finalize(ledger,req,w)
    }
    await store.save(root,ledger)
    if(!groups.length)return project(req)
    const result=begin(root,req,docs,settings)
    return dispatchPrompt?{...result,dispatchPrompt}:result
  }
  return {plan,start,read,cancel,reset,control}
}
