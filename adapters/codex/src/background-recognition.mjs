import {randomUUID} from 'node:crypto'
import {AiRunnerError,runAi} from './ai-runner.mjs'
import {buildPrompt,schema,groupSchema,checkAnswers,noItems,modelSource} from './ai-document.mjs'
import {assertCurrent,workspace,selectedDesignDocs,designDigest} from './shell/design-model.mjs'
import {hash,readWorkspace,withWorkspaceLock,stale} from './review-store.mjs'
import {selection,recognitionIndex,latest,running,pageKey,savePage} from './recognition-cache.mjs'

const changed='文档、工程或识别批次已变化，请检查后重新识别。'
const lease=()=>Date.now()+330000
const jobScope=req=>hash([req.inputs,req.groups,req.reuse,req.settings,req.planId,req.optionsHash,req.transport,req.replaceBusy,req.textReceipt])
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
  const {runChat}=await import('./recognition-thread.mjs')
  return runChat(args)
}
function project(req){
  if(!req)return {status:'idle'}
  const {requestId:jobId,planId,docIds,designDigest,batchId,done=0,jobStatus,message,
    sendIds=[],reuseIds=[],failures=[],currentTitles=[],pages=[]}=req
  const interrupted=jobStatus==='running'&&!running(req)
  return {jobId,planId,docIds,designDigest,done,total:docIds.length,batchId,
    ...(req.receipt?{receipt:req.receipt}:{}),
    ...(req.transport==='chat'?{transport:'chat',threadId:req.threadId,replaceBusy:req.replaceBusy===true}:{}),
    ...(req.settings?{settings:{model:req.settings.model,effort:req.settings.effort,instructionHash:req.settings.instructionHash}}:{}),
    sendIds,reuseIds,failures,currentTitles:interrupted?[]:currentTitles,
    failedIds:failures.map(f=>f.docId),completedIds:pages.filter(p=>p.parsed?.items?.length).map(p=>p.docId),
    message:interrupted?'上次识别已中断，请重新确认。':message,
    status:interrupted?'error':jobStatus||'idle'}
}
function fail(req,docId,message,empty=false){
  if(!req.failures.some(f=>f.docId===docId))req.failures.push({docId,message,...(empty?{empty:true}:{})})
}
function update(req){
  req.expiresAt=req.transport==='chat'?Date.now()+30*60000:lease()
  req.done=new Set([...req.reuseIds,...req.pages.map(p=>p.docId),...req.failures.map(f=>f.docId)]).size
}
function recordAnswer(req,input,groupId,{message,empty,parsed,diagnostics}){
  if(message)fail(req,input.docId,message,empty)
  if(parsed||diagnostics)savePage(req,input,groupId,parsed??diagnostics)
}
function matches(w,root,req,input){
  try{
    const [doc]=selectedDesignDocs(w,[input.docId])
    return pageKey(root,req.modId,doc,req.settings)===input.key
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
    else refs.push(entry.ref)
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
export function backgroundRecognition({store,unlocked,serial,verifyProject,aiRunner=runAi,chatRunner,receiptRunner,exportText}){
  let active
  const plans=new Map()
  async function plan(current,args,w,ledger){
    const {signature,summary}=await selection(current,args,w,ledger)
    const planId=randomUUID()
    if(plans.size>=100)plans.delete(plans.keys().next().value)
    plans.set(planId,signature)
    return {planId,...summary,...(receiptRunner?{textReceipt:args.textReceipt===true}:{})}
  }
  async function read(current,{jobId,planId}){
    const ledger=await unlocked(current.root)
    const req=latest(ledger)
    if(!req||req.modId!==current.project.modId||jobId!==undefined&&jobId!==req.requestId||
      planId!==undefined&&planId!==req.planId)return {status:'idle'}
    const info=project(req)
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
        const view=req.inputs?recognitionIndex(ledger,req.modId,w).view(req):req.parsed
        if(!view||view.historyOnly)throw Error()
        const emptyIds=view.emptyIds??(!view.items.length?req.docIds:[])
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
  async function cancel(current,args){
    const ledger=await unlocked(current.root)
    const req=latest(ledger)
    if(!args.jobId||req?.requestId!==args.jobId||req.modId!==current.project.modId||
      args.planId!==undefined&&args.planId!==req.planId)stale('未找到本次识别，请刷新批次。')
    if(req.jobStatus==='running'){
      req.jobStatus='cancelled'
      req.currentTitles=[]
      await store.save(current.root,ledger)
      if(active?.info.jobId===args.jobId){
        active.info.status='cancelled'
        active.controller.abort()
      }
    }
    return project(req)
  }
  async function reset(projectPath){
    plans.clear()
    const job=active
    active=undefined
    if(!job||job.info.status!=='running')return
    job.controller.abort()
    const {root,modId,info}=job
    // This runs inside the host queue after a project switch. Check the old
    // path afresh; never release a different owner's newer request.
    try{
      if(await projectPath(root)!==root)return
      await withWorkspaceLock(root,async()=>{
        const ledger=await unlocked(root)
        const req=latest(ledger)
        if(req?.requestId===info.jobId&&req.modId===modId&&req.jobStatus==='running'){
          req.jobStatus='cancelled'
          req.currentTitles=[]
          await store.save(root,ledger)
        }
      })
    }catch{/* An unreachable old root must not block changing projects. */}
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
          if(r?.requestId!==job.info.jobId||!running(r)){
            job.info.status='cancelled'
            job.controller.abort()
          }
        })
      }catch{/* The next checkpoint revalidates the lease before any send or save. */}
      finally{checking=false}
    },1500)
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
           jobScope(req)!==job.scope||req.transport==='chat'&&
           (req.threadId!==info.threadId||projectThread(ledger,modId)!==info.threadId))stale()
        const w=workspace(await readWorkspace(root))
        const value=await operation(req,w,ledger)
        update(req)
        await store.save(root,ledger)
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
  async function deliver(job,docs,settings,signal){
    const {root,modId,info}=job
    const current=(req,w)=>{
      if(!req.inputs.every(input=>matches(w,root,req,input)))stale(changed)
    }
    let selected=info.threadId
    try{
      const pages=await checkpoint(job,(req,w,ledger)=>{
        current(req,w)
        const {staged,valid}=recognitionIndex(ledger,modId,w)
        req.currentTitles=[]
        req.receipt={status:'sending'}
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
        await checkpoint(job,req=>{delete req.receipt})
        return
      }
      signal.throwIfAborted()
      const reports=[]
      for(const [index,page] of pages.entries()){
        signal.throwIfAborted()
        const label=(pages.length>1?(index+1)+' - ':'')+(page.title||'识别结果')
        const file=await exportText(page,label)
        reports.push({...file,docId:page.docId})
      }
      await checkpoint(job,(req,w)=>{
        current(req,w)
        req.receipt.files=reports.map(({docId,path,name})=>({docId,path,name}))
      })
      const link=reports.map(f=>f.link).join('\n\n')
      await receiptRunner({root,modId,settings,signal,link,threadId:info.threadId,replaceBusy:info.replaceBusy,
        beforeSend:()=>checkpoint(job,current),
        onThread:async(id,replaced)=>{
          if(typeof id!=='string'||!id.trim()||id.length>512||replaced!==info.threadId||
             id===replaced||replaced&&!info.replaceBusy)throw new AiRunnerError(threadError)
          selected=id
        },
        onStarted:async id=>{
          if(!selected||id!==selected)throw new AiRunnerError(threadError)
          if(id===info.threadId)return
          await checkpoint(job,(req,w,ledger)=>{
            if(info.threadId)req.replacedThreads=[info.threadId]
            req.threadId=id
            req.threadKey=threadKey(root,req)
            if(projectThread(ledger,modId)!==id)stale(threadError)
          })
          info.threadId=id
        }})
      if(!selected||info.threadId!==selected)throw new AiRunnerError(threadError)
      await checkpoint(job,req=>{req.receipt.status='sent'})
    }catch{
      signal.throwIfAborted()
      await checkpoint(job,req=>{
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
      for(const group of groups){
        const valid=await checkpoint(job,(req,w)=>{
          const batch=[]
          for(const docId of group.docIds){
            const input=req.inputs.find(i=>i.docId===docId)
            if(!matches(w,job.root,req,input))fail(req,docId,changed)
            else batch.push(source.get(docId))
          }
          req.currentTitles=batch.map(d=>d.title)
          req.startedIds.push(...batch.map(d=>d.id))
          return batch
        })
        if(!valid.length)continue
        signal.throwIfAborted()
        let answers
        try{
          const grouped=valid.length>1
          const prompt=buildPrompt(grouped?valid:valid[0],settings?.instruction)
          const args={prompt,schema:grouped?groupSchema:schema,signal,settings,
            ...(info.transport==='chat'?{docs:valid}:{})}
          const reply=info.transport==='chat'?await inProjectThread(job,args):await aiRunner(args)
          answers=checkAnswers(valid,reply)
        }catch(e){
          const message=e instanceof AiRunnerError?e.message:info.transport==='chat'?
            (info.threadId?'工程对话识别失败，请检查对话或网络。':'无法启动工程对话，请检查登录与网络。'):
            '后台 AI 识别失败，请检查登录与网络后重试。'
          if(info.transport==='chat')job.threadFailure=new AiRunnerError(message)
          answers=valid.map(()=>({message}))
        }
        for(const [i,doc] of valid.entries()){
          signal.throwIfAborted()
          await checkpoint(job,(req,w)=>{
            const input=req.inputs.find(d=>d.docId===doc.id)
            if(!matches(w,job.root,req,input))fail(req,doc.id,changed)
            else recordAnswer(req,input,group.groupId,answers[i])
            req.currentTitles=valid.slice(i+1).map(d=>d.title)
          })
        }
      }
      if(info.transport==='chat'&&receiptRunner)await deliver(job,docs,settings,signal)
      await checkpoint(job,(req,w,ledger)=>finalize(ledger,req,w))
      info.status='complete'
    }catch{
      if(active===job&&!signal.aborted){
        info.status='error'
        await checkpoint(job,req=>{
          Object.assign(req,{jobStatus:'error',message:changed,currentTitles:[]})
        }).catch(()=>{}) // A lost host or unreachable project has a bounded lease.
      }
    }finally{clearInterval(timer)}
  }
  async function start(current,args,w,ledger){
    const {root,project:{modId}}=current
    if(args.confirm!==true)throw Error('请先核对勾选的文档并确认发送。')
    if(receiptRunner&&args.transport==='chat'&&args.textReceipt!==true)stale('请重开新版创作台，核对 TXT 回传方式后再发送。')
    const {planId}=args
    const last=latest(ledger)
    const {docs,options,settings,summary,signature,inputs,reuse,groups}=await selection(current,args,w,ledger)
    // The receipt may have been lost. Return the existing task without
    // consuming even a newly acquired lease or launching a second process.
    if(planId&&last?.planId===planId&&hash(options)===last.optionsHash)return read(current,{planId})
    if(running(last))throw Error('已有识别任务在进行，请勿重复发送。')
    if(plans.get(planId)!==signature)stale('待发送文档或缓存已变化，请重新核对并确认。')
    plans.delete(planId)
    const requestId=randomUUID()
    const req={requestId,planId,optionsHash:hash(options),...options,...summary,
      inputs,reuse,groups:groups.map(docIds=>({groupId:randomUUID(),docIds})),
      pages:[],failures:[],startedIds:[],scope:'selected',source:'model',jobStatus:'running',
      seq:++ledger.seq,createdAt:new Date().toISOString()}
    if(req.transport==='chat'){
      const threadId=projectThread(ledger,modId)
      if(threadId){
        req.threadId=threadId
        req.threadKey=threadKey(root,req)
      }
    }
    update(req)
    ledger.requests.push(req)
    if(!groups.length)await finalize(ledger,req,w)
    await store.save(root,ledger)
    const info=project(req)
    if(groups.length){
      active?.controller.abort()
      active={root,modId,controller:new AbortController(),info,scope:jobScope(req)}
      void work(active,docs,req.groups,settings)
    }
    return structuredClone(info)
  }
  return {plan,start,read,cancel,reset}
}
