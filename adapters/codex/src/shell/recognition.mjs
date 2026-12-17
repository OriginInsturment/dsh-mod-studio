import {CompactTitle,CompactControls,RecognitionTransport,RecognitionTarget,DispatchDocuments,useCliUsage} from './compact-controls.mjs'
import {recognitionEstimate,partitioned,recognitionStages,workload} from '../recognition-batches.mjs'
import {DesktopTaskButton} from './desktop-ai.mjs'
import {automaticPhase,dispatchRecognition,missedDispatch,recognitionProgress,rejectedDispatch} from './auto-recognition.mjs'
import {Fragment,useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react'
import {assertCurrent,designDigest,displayGroup,groupName,sourceRange} from './design-model.mjs'
import {defaultOptions,normalizeOptions,normalizeCliOptions,modelLabel,cliModelLabel,effortLabels} from './recognition-options.mjs'
import {useDesktopSettings} from './desktop-settings.mjs'
import {catalogIssue,useStudioModels} from './model-catalog.mjs'
import {h,box,hint,btn,row} from './design-ui.mjs'

export const selectionKey=(root,modId)=>'studio:recognition:'+JSON.stringify([root,modId])
export function selectionRows(w,states=new Map()){
  const unique=new Map()
  for(const d of w.docs)unique.set(d.id,!unique.has(d.id))
  return w.docs.filter(d=>unique.get(d.id)&&typeof d.id==='string'&&d.id.trim()&&
    d.category==='设计'&&!d.referenceOnly&&d.content?.trim()&&
    !/^>\s*DOCX\/PDF (?:只登记为来源引用|stays as a source reference)/m.test(d.content))
    .map(d=>({id:d.id,doc:d,status:states.get(d.id)||'new'}))
}
const inputChanged=(before,now)=>['title','content','status','category','referenceOnly'].some(k=>before[k]!==now[k])
export function liveStatus(row,task){
  if(!row||task?.status!=='running'&&!interrupted(task))return row?.status
  if(task.confirmedInputs&&(task.sendIds?.includes(row.id)||task.reuseIds?.includes(row.id))){
    const before=task.confirmedInputs.get(row.id)
    if(!before||inputChanged(before,row.doc))return 'changed'
  }
  if(task.failedIds?.includes(row.id))return task.failures?.find(f=>f.docId===row.id)?.empty?'empty':'failed'
  if(task.reuseIds?.includes(row.id)||task.completedIds?.includes(row.id))return 'ready'
  return task.sendIds?.includes(row.id)?interrupted(task)?'resumable':'running':row.status
}
export function selectDocs(rows,ids,{action,id,anchor,checked,task}={}){
  const selected=new Set(ids)
  const target=rows.findIndex(r=>r.id===id),start=rows.findIndex(r=>r.id===anchor)
  const from=start<0?target:Math.min(start,target),to=start<0?target:Math.max(start,target)
  return rows.filter((r,i)=>{
    if(action==='all')return true
    if(action==='clear')return false
    if(action==='invert')return !selected.has(r.id)
    if(action==='pending')return !['ready','running'].includes(liveStatus(r,task))
    if(action==='current'&&target>=0)return i===target
    if(typeof checked==='boolean'&&target>=0&&i>=from&&i<=to)return checked
    return selected.has(r.id)
  }).map(r=>r.id)
}

// Only IDs are retained, never document text, the plan or a confirmation.
function restoreSelection(key,session,rows,id){
  if(session.selection?.key===key)return session.selection.ids
  try{
    const ids=JSON.parse(window.localStorage.getItem(key))
    if(Array.isArray(ids))return ids
  }catch{/* Sandboxed views may only offer panel-local memory. */}
  return selectDocs(rows,[],{action:'current',id})
}
export function useDocSelection({ctx,w,doc,session}){
  const key=selectionKey(ctx.state.root,ctx.state.project?.modId)
  const rows=useMemo(()=>{
    const states=new Map(session.recognitionStates?.map(r=>[r.docId,r.status]))
    for(const d of w.docs){
      const old=session.recognitionInputs?.get(d.id)
      if(old&&states.get(d.id)!=='new'&&inputChanged(old,d))states.set(d.id,'changed')
    }
    return selectionRows(w,states)
  },[w,session.recognitionStates,session.recognitionInputs])
  const [stored,store]=useState(()=>restoreSelection(key,session,rows,doc?.id))
  const anchor=useRef()
  const ids=selectDocs(rows,stored),identity=JSON.stringify(ids)
  useLayoutEffect(()=>{
    if(JSON.stringify(stored)!==identity)store(ids)
    session.selection={key,ids}
    try{window.localStorage.setItem(key,identity)}catch{/* Session memory remains available. */}
  },[key,identity])
  const selected=new Set(ids),eligible=new Map(rows.map(r=>[r.id,r]))
  function change(action){
    store(selectDocs(rows,ids,action))
    anchor.current=typeof action.checked==='boolean'?action.id:null
  }
  const toggle=(id,event)=>change({id,checked:event.target.checked,anchor:event.nativeEvent.shiftKey?anchor.current:null})
  const docs=rows.filter(r=>selected.has(r.id)).map(r=>r.doc)
  const shortcut=(action,task)=>change({action,id:doc?.id,task})
  return {docs,identity,selected,eligible,toggle,shortcut}
}

const teamLabels={mechanics:'机制与状态',cards:'卡牌与遗物',other:'事件与其他',audit:'统一复核'}
const stageNames={...teamLabels,quick:'快速提取',deep:'深度识别',understand:'全文理解',extract:'整体提取'}
const desktopStages=new Map([['quick',['extract']],['deep',['understand','extract','audit']],['team',Object.keys(teamLabels)]])
const cliJob=job=>job?.transport==='cli'&&job.cli===true
const interrupted=job=>cliJob(job)&&job.status==='error'&&job.resumable===true
const cliSettingFailure=job=>cliJob(job)&&job.status==='error'&&!job.resumable&&
  job.failures?.find(f=>f.reason==='modelNotFound'||f.reason==='unsupportedEffort')?.reason
const dshHost=ctx=>ctx?.dshRecognition===true
const dualChannel=ctx=>dshHost(ctx)||!!ctx?.desktopAI&&ctx.cliRecognition===true
const nativeDefaults={model:'dsh-native',effort:'medium',instruction:''}
const nativeCatalog={desktop:true,native:true,models:[{id:nativeDefaults.model,label:'DSH 默认模型',efforts:[nativeDefaults.effort]}]}
function channelOf(ctx,options){
  return dshHost(ctx)&&options.settings?.model===nativeDefaults.model?'dsh':options.transport
}
const busyTransport=task=>!!task?.transition||['starting','running','cancelling','checking','offline','unconfirmed'].includes(task?.status)
const usageBlocked=usage=>!!(usage?.loading||usage?.exhausted)
export function recognitionOptions(ctx,mode,settings,docIds,designDigest,force=false,combine=false,transport='cli',parallel){
  if(parallel!==undefined&&(!['off','category','document'].includes(parallel)||!['quick','deep'].includes(mode)))
    throw Error('请重新选择识别模式和并行方式。')
  if(parallel==='document'&&docIds.length<2)throw Error('按文档并行至少选择两篇设计稿。')
  const base={modId:ctx.state.project.modId,docIds,designDigest,force,...(parallel?{parallel}:{})}
  if(dshHost(ctx)&&(!['dsh','cli'].includes(transport)||(transport==='dsh')!==(settings.model===nativeDefaults.model)))
    throw Error('执行方式与模型不匹配，请重新选择。')
  if(dualChannel(ctx)&&(transport==='cli'||dshHost(ctx)))return {...base,mode,transport:'cli',combine:false,settings:normalizeCliOptions(settings)}
  return {...base,combine,transport:'chat',replaceBusy:true,textReceipt:true,settings:normalizeOptions(settings),...(ctx.desktopAI?{desktop:true,mode}:{})}
}
export function confirmedPlan(docs,options,plan,automaticChoice,requirePanel=false){
  const {sendIds,reuseIds,planId,sendChars,groupCount,force,combine}=plan
  const scope=new Set(docs.map(d=>d.id))
  const cli=options.transport==='cli'
  if(requirePanel&&(plan.transport!=='chat'||plan.panelOnly!==true||plan.automaticAvailable!==false))
    throw Error('未收到匹配的手动聊天计划，请重开新版侧栏。没有发送文档。')
  if(cli&&(!cliJob(plan)||combine!==false||typeof plan.settings?.instructionHash!=='string'||
    !!plan.settings.instructionHash!==!!options.settings.instruction))
    throw Error('未收到匹配的后台识别计划，请重新核对。没有发送文档。')
  if((cli||options.desktop&&options.mode)&&(!cli&&plan.desktop!==true||plan.mode!==options.mode||
    !desktopStages.has(options.mode)||JSON.stringify(plan.stages)!==JSON.stringify(recognitionStages(options.mode,options.parallel))||
    plan.settings?.model!==options.settings.model||plan.settings?.effort!==options.settings.effort))
    throw Error('识别模式或模型设置已变化，请重新核对。')
  if(!planId||JSON.stringify(options.docIds)!==JSON.stringify(docs.map(d=>d.id))||
    !Array.isArray(sendIds)||!Array.isArray(reuseIds)||
    sendIds.length+reuseIds.length!==scope.size||![...sendIds,...reuseIds].every(id=>scope.delete(id))||
    !Number.isSafeInteger(sendChars)||sendChars<0||!Number.isSafeInteger(groupCount)||groupCount<0||
    (!sendIds.length&&(sendChars||groupCount))||(force&&reuseIds.length)||
    force!==options.force||combine!==options.combine)throw Error('识别计划与勾选范围不符，请重新核对。')
  if(options.parallel!==plan.parallel||options.parallel&&(
    groupCount!==(cli||partitioned(options.parallel)?sendIds.length:Math.min(1,sendIds.length))||
    Object.entries(workload(options,sendIds.length)).some(([key,value])=>plan[key]!==value)))
    throw Error('并行方式、任务数量或并发上限已变化，请重新核对。')
  const split=partitioned(options.parallel)
  const priorKeys=split?new Set(sendIds.flatMap(id=>(options.parallel==='category'?plan.stages:[options.mode])
    .map(role=>options.docIds.indexOf(id)+'.'+role))):null
  const panelOnly=plan.panelOnly===true
  const priorChats=plan.priorChats
  if(priorChats&&(!panelOnly||cli||!sendIds.length||!Object.keys(priorChats).length||
    new Set(Object.values(priorChats).map(p=>p?.threadId)).size!==Object.keys(priorChats).length||
    Object.entries(priorChats).some(([role,x])=>!(split?priorKeys.has(role):options.mode==='team'?Object.hasOwn(teamLabels,role):role===options.mode)||
      !x?.threadId||!x?.firstLine)))throw Error('原识别聊天无法核实，请刷新计划。')
  const automaticAvailable=!cli&&!panelOnly&&options.desktop===true&&desktopStages.has(options.mode)&&sendIds.length>0&&plan.automaticAvailable===true
  return {status:'confirm',docs,options,planId,sendIds,reuseIds,sendChars,groupCount,force,combine,
    ...(priorChats?{priorChats}:{}),panelOnly,replacesCheckpoint:plan.replacesCheckpoint===true,automaticChoice,automaticAvailable,automatic:automaticAvailable&&automaticChoice===true,
    stages:plan.stages,instructionHash:plan.settings?.instructionHash,nativeSelection:plan.settings?.nativeSelection}
}

// A lost acknowledgement does not mean the backend rejected the start.
// Reconcile with a read, never with a second start or an earlier result.
function matchingReceipt(job,attempt){
  return !!attempt.planId&&job?.planId===attempt.planId&&!!job.jobId&&job.jobId!==attempt.previousId&&
    (!attempt.panelOnly||job.transport==='chat'&&job.desktop===true&&job.panelOnly===true&&!job.automatic)&&
    (attempt.transport!=='cli'||cliJob(job)&&JSON.stringify(job.stages)===JSON.stringify(attempt.stages)&&
      ['model','effort','instructionHash'].every(k=>job.settings?.[k]===attempt.settings?.[k]))&&
    (!attempt.mode||job.mode===attempt.mode)&&attempt.parallel===job.parallel&&
    (job.status!=='running'||attempt.automatic===undefined||attempt.automatic===(job.automatic===true))&&
    job.designDigest===attempt.designDigest&&JSON.stringify(job.docIds)===JSON.stringify(attempt.docIds)
}
function attemptFor({planId,docIds,designDigest,mode,parallel,automatic,phase,transport,stages,settings,panelOnly}){
  if(!planId)return
  return {planId,docIds,designDigest,mode,parallel,automatic,phase,panelOnly,...(transport==='cli'?{transport,stages,settings}:{})}
}
const held=job=>job.paused||job.recoverable
const hasResponse=task=>!!(task.phase&&task.phase!=='waiting'||Array.isArray(task.tasks)&&
  task.tasks.some(g=>g?.status==='complete'||g?.phase&&g.phase!=='waiting'))
export async function changeRecognitionPause(api,task){
  const {jobId,planId}=task
  if(!jobId||!planId||task.status!=='running'&&!interrupted(task))throw Error('识别任务已变化，请重新核对。')
  const resume=!!held(task)||interrupted(task)
  const result=await api(resume?'review-ai-resume':'review-ai-pause',{jobId,planId,confirm:true})
  if(!result?.status||result.jobId!==jobId||!matchingReceipt(result,task)||
    result.status==='running'&&(resume?result.paused!==false||result.recoverable!==false:result.paused!==true))
    throw Error('未收到匹配的任务回执，请核对进度。')
  return result
}
export async function readRecognition(api,jobId,attempt){
  try{
    const job=await api('review-ai-read',{...(jobId?{jobId}:{}),...(attempt?.planId?{planId:attempt.planId}:{})})
    if(!job?.status)throw Error('未收到识别进度。')
    if(attempt&&(!matchingReceipt(job,attempt)||jobId&&jobId!==job.jobId)){
      return {status:'unconfirmed',message:attempt.message,attempt}
    }
    return job
  }catch(e){return {status:'offline',jobId,message:e.message,attempt}}
}

export async function currentReady(w,job){
  if(job?.status!=='ready'||!job.batchId||!job.docIds?.length)return false
  try{return job.designDigest===await designDigest(w,job.docIds)}
  catch{return false}
}

export function preferredTransport(key,session,dsh=false){
  if(dsh){
    if(!key)return 'dsh'
    if(session.recognitionTransport?.key===key)return session.recognitionTransport.value==='cli'?'cli':'dsh'
    try{return window.localStorage.getItem(key)==='cli'?'cli':'dsh'}catch{return 'dsh'}
  }
  if(!key)return 'cli'
  if(session.recognitionTransport?.key===key)return session.recognitionTransport.value
  try{
    if(window.localStorage.getItem(key)==='chat')return 'chat'
  }catch{/* Storage can be unavailable in a sandboxed panel. */}
  return 'cli'
}

// A single retry may retain its original document-parallel plan only if
// every other page is a verified hit. Never expand a retry to fresh peers.
export async function retryRecognitionPlan(original,failedIds,parallel,propose){
  const failed=new Set(failedIds)
  const selected=original.filter(d=>failed.has(d.id))
  if(selected.length!==failed.size||!selected.length)throw Error('待重试文档已变化，请重新勾选。')
  if(parallel==='document'&&original.length>1){
    const plan=await propose(original,parallel)
    if(!plan||plan.sendIds.every(id=>failed.has(id)))return plan
  }
  return propose(selected,parallel==='document'&&selected.length===1?'off':parallel)
}

// A confirmation belongs to one immutable editor snapshot. Never carry it
// across a tab switch, edit, changed selection, or a remount.
export function useRecognition({ctx,w,session,docs,identity,currentDoc,prepare,api,onRefresh,refreshAI,editing}){
  const [task,set]=useState(null)
  // Host replies and progress reads are independent. Polling must not erase
  // a rejection or draft notice, even if the host responds after the poll.
  const [delivery,setDelivery]=useState(null)
  // Keep per-call text out of the document, durable settings and localStorage.
  const dual=dualChannel(ctx),dsh=dshHost(ctx)
  const root=ctx.state.root,modId=ctx.state.project?.modId
  const transportKey=dual&&root&&modId?selectionKey(root,modId)+(dsh?':dsh-transport':':transport'):null
  const [transport,changeTransport]=useState(()=>dual?preferredTransport(transportKey,session,dsh):'chat')
  const channel=useRef(transport)
  const optionKey=key=>key==='dsh'?'recognitionDshOptions':dual&&key==='chat'?'recognitionChatOptions':'recognitionOptions'
  const settingsFor=key=>session[optionKey(key)]||(key==='dsh'?nativeDefaults:defaultOptions)
  const [settings,changeSettings]=useState(()=>settingsFor(transport))
  const cliRecognition=transport==='cli'||transport==='dsh'
  const [restoring,restore]=useState(true)
  const usage=useCliUsage(ctx,transport==='cli'&&!restoring,interrupted(task)?task.jobId:null)
  const desktopSettings=useDesktopSettings(ctx,cliRecognition)
  const remoteCatalog=useStudioModels(ctx,true,{cliRecognition:transport==='cli',native:transport==='dsh'})
  const catalog=transport==='dsh'?nativeCatalog:remoteCatalog
  const optionsRef=useRef(settings)
  const [mode,changeMode]=useState('deep')
  const [parallel,changeParallel]=useState('off')
  function onParallel(next){
    if(!['off','category','document'].includes(next)||parallel===next||restoring||interrupted(task)||busyTransport(task))return
    changeParallel(next)
    onSettings({...optionsRef.current})
  }
  function selectChannel(next){
    channel.current=next
    changeTransport(next)
    if(mode==='team')changeMode('deep')
    optionsRef.current=settingsFor(next)
    changeSettings(optionsRef.current)
  }
  function onTransport(next){
    if(!dual||!['cli',dsh?'dsh':'chat'].includes(next)||restoring||
      busyTransport(task)||changing.current||task!==latest.current.task||ctx.isCurrentProject?.()===false)return
    // A recovered job may temporarily own the channel. Only a button click sets the preference.
    if(transportKey){
      session.recognitionTransport={key:transportKey,value:next}
      try{window.localStorage.setItem(transportKey,next)}catch{/* Keep the panel-local choice. */}
    }
    if(channel.current===next)return
    if(interrupted(task))session.parkedCliPlan=task.planId
    ticket.current++
    origin.current=null
    starting.current=undefined
    setDelivery(null)
    selectChannel(next)
    set(null)
    // Only the host knows whether another confirmation superseded this checkpoint.
    if((next==='cli'||next==='dsh')&&session.parkedCliPlan){
      set({status:'checking'})
      read()
    }
  }
  function onMode(next){
    if(!desktopStages.has(next)||mode===next||restoring||interrupted(task)||busyTransport(task))return
    changeMode(next)
    onSettings({...optionsRef.current})
  }
  function onSettings(next){
    if(restoring||interrupted(task)||busyTransport(task))return
    const previous=optionsRef.current
    ticket.current++
    origin.current=null
    optionsRef.current=next
    changeSettings(next)
    session[optionKey(transport)]=next
    if(ctx.desktopAI&&(next.model!==previous.model||next.effort!==previous.effort))
      desktopSettings.update(next)
    // Keep the failed document IDs available for a new confirmation, even
    // when the editor selection changed while the CLI was running.
    if(!cliSettingFailure(task))set(null)
  }
  const ticket=useRef(0),latest=useRef(),origin=useRef(),lastJob=useRef()
  const starting=useRef(),changing=useRef()
  latest.current={w,identity,currentDoc,editing,ctx,onRefresh,refreshAI,task,mode}
  const live=id=>ticket.current===id&&latest.current.ctx.isCurrentProject?.()!==false
  const unchanged=()=>origin.current?.w===session.w&&origin.current.settings===optionsRef.current&&origin.current?.identity===latest.current.identity&&session.tab==='docs'&&!session.composing
  const canEnter=()=>unchanged()&&origin.current.currentDoc===latest.current.currentDoc&&!latest.current.editing()&&!latest.current.ctx.busy&&!session.saving&&!session.recovery
  async function receive(id,{dispatchPrompt,...job}){
    if(!live(id))return
    if(job.jobId)lastJob.current=job.jobId
    if(dual&&job.jobId&&(cliJob(job)||job.transport==='chat')){
      const owner=channelOf(ctx,job)
      if(channel.current!==owner){
        if(job.status!=='running'&&(!interrupted(job)||session.parkedCliPlan===job.planId)){
          set(null)
          return
        }
        selectChannel(owner)
      }
      session.parkedCliPlan=undefined
    }
    if((ctx.desktopAI||dsh)&&(job.status==='running'||interrupted(job))&&desktopStages.has(job.mode)){
      changeMode(job.mode)
      changeParallel(job.parallel||'off')
    }else if(mode==='team'&&!busyTransport(job))changeMode('deep')
    if(job.status==='ready'){
      const snapshot=session.w
      const valid=await currentReady(snapshot,job)
      if(!live(id))return
      if(!valid||snapshot!==session.w){
        set(null)
        if(origin.current)latest.current.refreshAI()
        return
      }
      job={...job,snapshot}
    }
    if(job.status==='running'||interrupted(job)){
      // Retire the initial host notice once the task itself has reported in.
      // A later offline poll must not restore an obsolete dispatch warning.
      if(job.automatic&&(hasResponse(job)||held(job)))setDelivery(null)
      if(!origin.current&&job.settings){
        const {model,effort}=job.settings
        try{
          const normalize=cliJob(job)?normalizeCliOptions:normalizeOptions
          const restored=normalize({model,effort,instruction:session.recognitionPlan===job.planId?optionsRef.current.instruction:''})
          optionsRef.current=restored
          session[optionKey(channel.current)]=restored
          changeSettings(restored)
        }catch{/* Keep the local defaults when restoring a previous version. */}
      }
      origin.current??={w,identity,currentDoc:job.docIds?.includes(currentDoc)?currentDoc:null,settings:optionsRef.current}
      const changed=new Set(job.changedIds)
      origin.current.inputs??=new Map(origin.current.w.docs.filter(d=>!changed.has(d.id)).map(d=>[d.id,d]))
      job={...job,confirmedInputs:origin.current.inputs}
    }
    set(job.status==='idle'?null:job)
    if(origin.current&&['error','cancelled'].includes(job.status))latest.current.refreshAI()
    if(job.status==='ready'&&job.batchId&&origin.current){
      const check=()=>live(id)&&canEnter()
      // Both current channels stay in the editor until the author chooses review.
      if(!cliJob(job)&&!job.panelOnly&&check()&&!session.loading)latest.current.onRefresh({batchId:job.batchId,enter:true,job,canEnter:check})
      latest.current.refreshAI()
    }
  }
  async function read(jobId,attempt){
    const id=++ticket.current
    await receive(id,await readRecognition(api,jobId,attempt))
  }
  useEffect(()=>{
    read().finally(()=>restore(false))
  },[])
  useLayoutEffect(()=>{
    // A recovered job owns its snapshot even if the preference read finishes later.
    if(!ctx.desktopAI||desktopSettings.loading||restoring||origin.current)return
    const previous=optionsRef.current
    const {model,effort}=desktopSettings.settings
    if(previous.model===model&&previous.effort===effort)return
    const next={model,effort,instruction:previous.instruction||''}
    optionsRef.current=next
    session[optionKey(transport)]=next
    changeSettings(next)
  },[ctx.desktopAI,ctx.state.root,ctx.state.project?.modId,transport,restoring,desktopSettings.loading,
    desktopSettings.settings.model,desktopSettings.settings.effort])
  useLayoutEffect(()=>{
    // Invalidate in-flight work immediately on unmount, before async saves
    // can resume in a different project or view.
    return ()=>{ticket.current++}
  },[])
  useEffect(()=>{
    if(task?.status!=='running'||task.transition)return
    const current=ticket.current
    const {jobId,planId}=task
    const attempt=planId?{...attemptFor(task),message:'识别任务已变化，请重新核对。'}:undefined
    const timer=setTimeout(()=>{if(live(current))read(jobId,attempt)},1000)
    return ()=>clearTimeout(timer)
  },[task])
  useLayoutEffect(()=>{
    if(['confirm','preparing'].includes(task?.status)&&!unchanged()){
      ticket.current++
      origin.current=null
      set(null)
    }
  })
  async function plan(scope,force=false,combine=false,automaticChoice,newChat=false,retryIds){
    if(!scope.length||session.loading||session.saving||session.composing||session.recovery||ctx.busy)return
    if(desktopSettings.loading)return
    if(!cliRecognition&&catalogIssue(catalog,optionsRef.current))return
    const id=++ticket.current
    origin.current={w,identity,currentDoc,settings:optionsRef.current}
    set({status:'preparing'})
    try{
      await prepare(true)
      const propose=async(rows,method)=>{
        if(!live(id)||!unchanged())return
        const docIds=rows.map(d=>d.id)
        const digest=await designDigest(w,docIds)
        if(!live(id)||!unchanged())return
        const options=recognitionOptions(ctx,mode,optionsRef.current,docIds,digest,force,combine,transport,dual?method:undefined)
        const proposal=await api('review-ai-plan',options)
        if(options.transport==='chat'&&(proposal.transport!=='chat'||proposal.replaceBusy!==true||proposal.textReceipt!==true))throw Error('当前创作台服务仍为旧版，请重开新版侧栏。没有发送文档。')
        return confirmedPlan(rows,options,proposal,automaticChoice,dual&&!cliRecognition)
      }
      const result=retryIds?await retryRecognitionPlan(scope,retryIds,parallel,propose):await propose(scope,parallel)
      if(!live(id))return
      if(!unchanged()||!result)return set(null)
      if(result.options.parallel&&result.options.parallel!==parallel)changeParallel(result.options.parallel)
      set({...result,newChat,retryIds})
    }catch(e){if(live(id))set({status:'error',message:e.message})}
  }
  function ask(){if(!locked)return plan(docs)}
  function retry(id){
    const ids=new Set(Array.isArray(id)?id:[id])
    const original=parallel==='document'&&task?.parallel==='document'&&[...ids].every(key=>task.failedIds?.includes(key))
      ?new Set(task.docIds):ids
    const scope=selectionRows(w).filter(r=>original.has(r.id)).map(r=>r.doc)
    if(!locked)return plan(scope,false,false,undefined,false,[...ids])
  }
  const confirmed=()=>task?.status==='confirm'&&task===latest.current.task&&unchanged()&&
    channelOf(ctx,task.options)===channel.current&&
    (!task.options.mode||task.options.mode===latest.current.mode)&&(!dual||task.options.parallel===parallel)
  // Keep the author's choice only across replans of this confirmation.
  // A fully cached plan hides the checkbox but must not reset the choice.
  function replan(force,combine=task?.combine){if(confirmed())return plan(task.docs,force,combine,task.automaticChoice,task.newChat,task.retryIds)}
  function onAutomatic(automatic){
    if(confirmed()&&task.automaticAvailable)set({...task,automatic,automaticChoice:automatic})
  }
  function onNewChat(newChat,key){
    if(!confirmed()||!task.priorChats)return
    if(!key)return set({...task,newChat})
    const busy=new Set(task.busyChatKeys)
    if(newChat)busy.add(key)
    else busy.delete(key)
    set({...task,busyChatKeys:[...busy]})
  }
  async function send(){
    if(!confirmed()||ctx.busy||session.loading||session.saving||session.recovery||
      task.options.transport==='cli'&&task.sendIds.length&&(usageBlocked(usage)||catalogIssue(catalog,task.options.settings))||
      starting.current===task.planId||ctx.isCurrentProject?.()===false)return
    session.recognitionPlan=task.planId
    starting.current=task.planId
    const id=++ticket.current
    const automatic=!dual&&task.automaticAvailable&&task.automatic===true
    const attempt={...attemptFor({...task.options,planId:task.planId,panelOnly:task.panelOnly,automatic,stages:task.stages,
      settings:{model:task.options.settings.model,effort:task.options.settings.effort,instructionHash:task.instructionHash}}),
      previousId:lastJob.current}
    setDelivery(null)
    set({status:'starting'})
    try{
      const job=await api('review-ai-start',{...task.options,planId:task.planId,confirm:true,...(automatic?{automatic:true}:{}),
        ...(task.priorChats&&task.newChat?{newChat:true}:{}),
        ...(task.busyChatKeys?.length?{busyChatKeys:task.busyChatKeys}:{})})
      if(!live(id))return
      if(!job?.status||!matchingReceipt(job,attempt))throw Error('未收到匹配本次确认的启动回执。')
      if(automatic&&job.status==='running'){
        const {planId}=task
        if(ctx.desktopAI&&unchanged()&&latest.current.ctx.state.root===ctx.state.root&&
          latest.current.ctx.state.project?.modId===task.options.modId){
          const reply=dispatchRecognition(task,job)
          setDelivery({planId,notice:'正在请求调度，尚未确认发送。'})
          // Do not block polling or the stop button on a missing host reply.
          const jobId=job.jobId
          void reply.then(async notice=>{
            setDelivery(current=>current?.planId===planId?{planId,notice}:current)
            if(notice!==rejectedDispatch||latest.current.ctx.isCurrentProject?.()===false)return
            // Reconcile through the regular status poll. A late failure may
            // not pause another plan or a task which has already bound.
            try{await api('review-ai-pause',{jobId,planId,confirm:true,dispatchRejected:true})}catch{}
          })
        }else setDelivery({planId,notice:'文档或工程已变化，未发送调度请求。请停止等待。'})
      }
      await receive(id,job)
    }catch(e){
      if(!live(id))return
      if(automatic)setDelivery({planId:task.planId,notice:missedDispatch})
      set({status:'checking'})
      return read(undefined,{...attempt,message:e.message})
    }
  }
  async function togglePause(){
    if(!(ctx.desktopAI||dsh)||task!==latest.current.task||task.transition||changing.current===task||ctx.isCurrentProject?.()===false)return
    if(cliJob(task)&&(held(task)||interrupted(task))&&usageBlocked(usage))return
    changing.current=task
    const id=++ticket.current
    const {jobId}=task
    set({...task,transition:held(task)||interrupted(task)?'resume':'pause'})
    try{
      await receive(id,await changeRecognitionPause(api,task))
    }catch(e){
      if(live(id))set({status:'offline',jobId,message:e.message,attempt:{...attemptFor(task),message:e.message}})
    }finally{if(changing.current===task)changing.current=undefined}
  }
  async function cancel(){
    const id=++ticket.current
    if(!task.jobId){origin.current=null;set(null);return}
    set({...task,status:'cancelling'})
    const {jobId}=task
    const attempt=attemptFor(task.status==='offline'?task.attempt:task)
    const planId=attempt?.planId
    try{
      const job=await api('review-ai-cancel',{jobId,planId})
      if(job?.jobId!==jobId||attempt&&!matchingReceipt(job,attempt))throw Error('未收到匹配本次任务的取消回执。')
      await receive(id,job)
    }catch(e){if(live(id))set({jobId,status:'offline',message:e.message,attempt})}
  }
  function reconnect(){
    set({status:'checking'})
    read(task.jobId,task.attempt)
  }
  function leave(){
    if(!['unconfirmed','error'].includes(task?.status))return
    ticket.current++
    origin.current=null
    starting.current=undefined
    set(null)
  }
  const locked=restoring||desktopSettings.loading||interrupted(task)||
    ['confirm','preparing','starting','running','cancelling','checking','offline'].includes(task?.status)
  const visible=task?.status==='ready'&&task.snapshot!==w?null:task
  const dispatchNotice=delivery&&delivery.planId===(task?.planId||task?.attempt?.planId)?delivery.notice:null
  return {ctx,transport,onTransport,onNewChat,usage,transportLocked:restoring||busyTransport(task),
    settings,onSettings,mode,onMode,parallel,onParallel,docCount:docs.length,catalog,settingsError:desktopSettings.error,restoring:restoring||desktopSettings.loading,leave,hasDocs:!!docs.length,task:visible,titles:new Map(w.docs.map(d=>[d.id,d.title])),ask,send,cancel,togglePause,reconnect,locked,retry,replan,onAutomatic,dispatchNotice,
    canRetry:id=>selectionRows(w).some(r=>r.id===id)}
}

export function outlineRows(doc,batch){
  if(!doc||doc.category!=='设计'||doc.referenceOnly||!doc.content?.trim()||batch?.source!=='model'||
    batch.scope!=='selected'||!batch.docIds?.includes(doc.id))return []
  const valid=item=>item?.docId===doc.id&&sourceRange(doc,item)
  return batch.items.filter(valid).map(item=>({...item,parts:item.parts?.filter(valid)})).sort((a,b)=>a.line-b.line)
}

function Outline({doc,items,session,onLocate}){
  const [folded,fold]=useState(()=>session?.outlineFolds?.get(doc.id)||new Set())
  const [active,select]=useState(null)
  function toggle(kind){
    const next=new Set(folded)
    if(next.has(kind))next.delete(kind)
    else next.add(kind)
    if(session)(session.outlineFolds??=new Map()).set(doc.id,next)
    fold(next)
  }
  const groups=new Map()
  for(const item of items){
    const key=displayGroup(item)
    if(!groups.has(key))groups.set(key,[])
    groups.get(key).push(item)
  }
  function link(item,child=false){
    return h('button',{type:'button',className:'oi dd-ai-name'+(child?' dd-phase':''),key:item.id,
      'aria-current':active===item.id?'location':undefined,onClick:()=>{
        if(onLocate(item))select(item.id)
      }},item.name)
  }
  return box('dd-ai-groups',...Array.from(groups,([kind,rows])=>{
    const open=!folded.has(kind)
    return h('section',{className:'dd-ai-group',key:kind},
      h('button',{type:'button',className:'dd-ai-toggle','aria-expanded':open,onClick:()=>toggle(kind)},
        h('i',{'aria-hidden':true}),h('b',null,groupName(kind)),h('span',null,rows.length)),
      open&&rows.map(item=>h(Fragment,{key:item.id},link(item),item.parts?.map(p=>link(p,true)))))
  }))
}

function TeamPlan({automatic,panelOnly,priorChats}){
  return h('div',{className:'dd-team-plan'},
    h('b',null,automatic?'4 个任务聊天 + 调度':priorChats?'4 个任务聊天，按组复用 '+Object.keys(priorChats).length+' 个。':'4 个任务聊天，三组和统一复核各开一个新聊天。'),
    hint(automatic?'三组并行，各自收到待发稿全文和识别要求。':'各组收到待发稿全文和识别要求。同一模型和强度建议逐组完成，避免同时运行的聊天难以区分。'),
    h('ol',null,...Object.entries(teamLabels).map(([role,label])=>
      h('li',{key:role},label,priorChats&&(priorChats[role]?' · 原聊天 '+priorChats[role].originalId.slice(0,8):' · 新聊天')))),
    hint(automatic?'统一复核收到同一份材料和三组结果。用量较高。':'复核另收三组结果。请在每个聊天中手动选择模型和推理强度，草稿各发送一次，再回创作台分别核对并放行材料。用量较高。'),
    hint(panelOnly?'结果回到创作台复核，复核前不导入。':'每篇一个 TXT，仅复核聊天回链接。复核前不导入。'))
}

function ParallelPlan({task,titles,prior,onNewChat,disabled}){
  const roles=task.options.parallel==='category'?task.stages:[task.options.mode]
  return h('div',{className:'dd-team-plan'},
    hint('每项使用独立聊天，手动选择模型和推理强度、发送一次并逐项放行。不能提供独立聊天时请停止，本次不会转到 CLI。'),
    h('ol',null,...task.sendIds.flatMap(id=>roles.map(role=>{
      const key=task.options.docIds.indexOf(id)+'.'+role
      const busy=task.busyChatKeys?.includes(key)??false
      return h('li',{key},(titles.get(id)||'未命名文档')+' · '+stageNames[role]+(prior?.[key]&&!busy?' · 复用 '+prior[key].firstLine:' · 独立聊天'),
        prior?.[key]&&h('label',null,h('input',{type:'checkbox',disabled,checked:busy,onChange:e=>onNewChat(e.target.checked,key)}),' 原聊天已占用，本项改用新聊天'))
    }))),
    hint(task.options.parallel==='category'?'每篇仅由'+(task.options.mode==='quick'?'机制与状态组':'复核聊天')+'回一份 TXT 链接，其余组静默交回。':'每篇只回对应的 TXT 链接。'))
}

function StepProgress({task,titles}){
  const steps=task.progress?.stages
  if(!steps?.length)return null
  const labels={running:held(task)||task.status==='error'?'待接续':'进行中',complete:'完成',failed:'失败，待重试'}
  return h('ul',null,...steps.map(({key,docId,label,status})=>
    h('li',{key:JSON.stringify([docId,key])},(titles?.get(docId)||'稿件 '+(task.docIds.indexOf(docId)+1))+' · '+label+' · '+labels[status])))
}

function DesktopProgress({ctx,task,dispatchNotice,titles}){
  const [selected,select]=useState(null)
  const automatic=task.automatic===true
  const split=partitioned(task.parallel)
  const team=task.mode==='team'||split
  const groups=Array.isArray(task.tasks)?task.tasks:[]
  const runnable=g=>g?.status==='running'&&typeof g.jobId==='string'&&g.jobId.trim()&&g.jobId!==task.jobId&&
    (split?task.sendIds?.includes(g.docId)&&(task.parallel==='category'?task.stages?.includes(g.role):g.role===task.mode):Object.hasOwn(teamLabels,g.role))&&
    groups.filter(x=>x?.jobId===g.jobId||x?.role===g.role&&(!split||x.docId===g.docId)).length===1
  const labelOf=g=>split?(titles?.get(g.docId)||'稿件 '+(task.docIds.indexOf(g.docId)+1))+' · '+stageNames[g.role]:teamLabels[g.role]
  const available=groups.filter(runnable)
  const current=available.find(g=>g.jobId===selected)||available[0]
  const stopped=held(task)||!!task.transition
  const jobId=team?current?.jobId:task.jobId
  const unconfirmed=automatic&&!stopped&&!task.message&&!hasResponse(task)
  return h(Fragment,null,
    task.message&&hint(task.message),
    unconfirmed&&dispatchNotice&&hint(dispatchNotice),
    unconfirmed&&hint('桌面可能切换页面，聊天可能只读，调度也可能被拒绝。打开聊天不代表已开始识别。'),
    team&&h('div',{className:'dd-team-nav',role:'group','aria-label':'分组进度'},
      ...(split?groups.map(g=>[g.role,labelOf(g),g]):Object.entries(teamLabels)).map(([role,label,entry])=>{
        const group=entry??groups.find(g=>g?.role===role)
        const active=available.includes(group)
        const state=held(task)&&group?.status==='running'?'待接续':
          automatic||group?.phase?automaticPhase(group):group?.status==='complete'?'已交回':!active?'等待中':'待交回'
        if(automatic)return h('div',{key:role,className:'dd-auto-row','data-role':role,'data-status':group?.status},label,h('span',null,state))
        return h('button',{key:group?.jobId??role,type:'button','data-role':role,'data-status':group?.status,
          'aria-pressed':automatic?undefined:active&&current===group,disabled:automatic||!active||stopped,onClick:()=>select(group.jobId)},
          label,h('span',null,state))
      })),
    task.transition?hint(task.transition==='pause'?'正在暂停…':'正在接续…'):
    held(task)&&task.message&&task.phase==='waiting'?null:
    held(task)?hint((task.recoverable?'重开后需确认接续。':task.message?'':'已暂停后续派发。')+
      '恢复后，已发任务请在原聊天说“继续”。不会自动新开或重发。原任务时限仍在计时，默认 30 分钟。'):
    task.phase==='complete'?(team||task.message?null:hint('任务聊天已交回结果。')):
    automatic?(team||unconfirmed||task.message?null:hint(automaticPhase(task.phase?task:groups[0]))):
    team&&!jobId?hint('等待分组进度更新。'):
    team?h('div',{className:'dd-team-current','data-role':current.role},
      h('b',null,labelOf(current)+' · 核对放行'),
      h(DesktopTaskButton,{key:jobId,ctx,jobId})):
    h(Fragment,null,!task.message&&!task.phase&&hint('等待桌面新聊天交回识别结果。'),h(DesktopTaskButton,{key:jobId,ctx,jobId})))
}

const cliModes={quick:'快速识别',deep:'深度识别',team:'多 AI 分工'}

export function TaskPanel({ai,disabled,review}){
  const {task,ask,send,cancel,reconnect}=ai
  const {status,docs,message,done,total}=task
  const panel=(...children)=>h('section',{className:'dd-ai-task','aria-live':'polite'},...children)
  const label=id=>cliJob(task)||task.options?.transport==='cli'?
    ai.catalog?.models?.find(m=>m.id===id)?.label||cliModelLabel(id):modelLabel(id)
  if(status==='confirm'){
    const {sendIds,reuseIds,sendChars,automatic}=task
    const prior=task.newChat?null:task.priorChats
    const split=partitioned(task.options?.parallel)
    const cli=task.options?.transport==='cli'
    const native=channelOf(ai.ctx,task.options)==='dsh'
    const issue=cli&&sendIds.length?(ai.usage?.exhausted?'CLI 额度已达上限，重置后请刷新额度。':
      ai.usage?.loading?'正在核对 CLI 额度…':catalogIssue(ai.catalog,task.options.settings)):''
    const estimate=task.options?.mode==='deep'?
      '深度识别预计 1 个任务聊天，3 个阶段（理解全文、提取条目、核验原文）。':
      '快速识别预计 1 个任务聊天，1 个阶段（提取条目）。'
    const titles=new Map(docs.map(d=>[d.id,d.title]))
    const coverage=recognitionEstimate(task)
    const list=ids=>h('ul',null,...ids.map(id=>h('li',{key:id},titles.get(id)||'未命名文档')))
    return panel(
      h('b',null,'确认 AI 识别'),
      task.replacesCheckpoint&&hint(dshHost(ai.ctx)?'确认新批次将替换上次识别断点，已完成的复核记录保留。':'确认新批次将替换上次 CLI 断点，已完成的复核记录保留。'),
      sendIds.length>0&&task.options?.settings&&hint((cli?cliModes[task.options.mode]+' · ':'')+label(task.options.settings.model)+(native?'':' · '+effortLabels[task.options.settings.effort])),
      native&&hint(task.nativeSelection?
        'DSH 默认模型 '+task.nativeSelection.provider+' / '+task.nativeSelection.model+' · 推理强度 '+task.nativeSelection.reasoningEffort:
        '无法核对 DSH 默认模型或推理强度，本次不复用缓存，暂停或中断后须重新预览。'),
      task.retryIds&&hint('重试仅发送本次选定的失败稿件。'),
      h('strong',null,'已选 '+docs.length+' 份 · 复用 '+reuseIds.length+' 份 · 本次发送 '+sendIds.length+' 份 · '+sendChars+' 字'),
      sendIds.length>0&&list(sendIds),
      coverage&&hint(coverage),
      task.options?.parallel&&sendIds.length>0&&h('details',null,
        h('summary',null,'核对发送材料 · '+(native?'DSH 会话':cli?'Codex CLI':'识别区聊天')),
        task.options.settings.instruction&&h('p',{className:'dd-approved-source'},task.options.settings.instruction),
        ...docs.filter(d=>sendIds.includes(d.id)).map(d=>h('div',{key:d.id},h('b',null,d.title),
          h('pre',{className:'dd-approved-source'},d.content)))),
      reuseIds.length>0&&h('details',null,h('summary',null,'复用清单 · '+reuseIds.length),list(reuseIds)),
      h('label',null,h('input',{type:'checkbox',checked:task.force,disabled,onChange:e=>ai.replan(e.target.checked)}),' 忽略缓存'),
      !cli&&!ai.ctx?.desktopAI&&sendIds.length>1&&h('label',null,h('input',{type:'checkbox',checked:task.combine,disabled,onChange:e=>ai.replan(task.force,e.target.checked)}),' 合并短稿（试验）'),
      task.combine&&sendIds.length>1&&hint('每批最多 3 篇，须注意核对来源。'),
      task.automaticAvailable&&h('label',null,h('input',{type:'checkbox',checked:automatic,disabled,onChange:e=>ai.onAutomatic(e.target.checked)}),' 自动调度并放行材料（实验）'),
      automatic&&hint('仅本次。桌面会切换到新聊天，可能只读取消息。依赖调度和任务聊天回报，核对「识别区」、模型和强度后，自动放行标题、全文和识别要求。'),
      !split&&task.priorChats&&h('label',null,h('input',{type:'checkbox',checked:!!task.newChat,disabled,onChange:e=>ai.onNewChat(e.target.checked)}),
        ' 原聊天忙碌或不可用，改用新聊天'),
      !automatic&&!split&&!!sendIds.length&&task.options?.desktop&&hint(prior?
        '复用「识别区」'+(task.options.mode==='team'?'原分组聊天':prior[task.options.mode].firstLine)+'。原聊天会保留历史。':
        '手动模式。确认后留在创作台，由你打开「识别区」的新聊天。'),
      !!sendIds.length&&!!task.options?.settings?.instruction&&hint('识别要求只调整分析重点，仍发送所列稿件全文。'),
      !!sendIds.length&&task.panelOnly&&(task.options?.parallel||task.options?.mode==='deep')&&hint('每篇保存一份 TXT，聊天只回文件链接（含本机路径）。'),
      native&&sendIds.length?hint('确认后按步骤自动创建 DSH 会话，发送所列稿件的标题、全文和识别要求。深度和分工识别会创建多个会话并消耗模型额度。复核前不导入。'):
      cli&&sendIds.length?hint('后台 CLI 将把所列稿件的标题、全文和识别要求发送给本机 Codex CLI 配置的模型服务，消耗该服务的额度。复核前不导入。'):
      sendIds.length&&split?h(ParallelPlan,{task,titles,prior,onNewChat:ai.onNewChat,disabled}):
      sendIds.length&&task.options?.mode==='team'?h(TeamPlan,{automatic,panelOnly:task.panelOnly,priorChats:prior}):
      prior?hint(estimate+'在原聊天核对模型和强度，粘贴本轮指令发送一次，再回这里核对并放行标题、全文和识别要求。'):
      sendIds.length&&task.panelOnly?hint(estimate+'请手动选择模型和推理强度，草稿只发送一次，再回创作台核对并放行标题、全文和识别要求。结果在这里复核。'):
      automatic?hint(estimate+'每篇一个 TXT，聊天只回文件链接。复核前不导入。'):
      hint(!sendIds.length?'全部复用已有结果，不调用模型。':ai.ctx?.desktopAI?estimate+'只需一个新聊天。请手动选择模型和推理强度，草稿只发送一次，再回创作台核对并放行材料。每篇单独保存一个 TXT，聊天只回文件链接。复核前不导入。':'确认后将'+(task.combine?'分成 '+task.groupCount+' 批':'逐篇')+'发送上述标题、正文及要求给后台模型，消耗账户额度。每篇单独保存一个 TXT，另用一次简短回合在工程专用 Codex 聊天只返回文件链接（含本地路径）。原聊天被占用时新建并复用替代聊天，不弹窗。复核前不导入。'),
      issue&&hint(issue),
      row(btn(sendIds.length?'确认发送':'查看已有结果',send,true,disabled||!!issue),btn('取消',cancel)))
  }
  if(status==='preparing')return panel(hint('正在核对文档…'),btn('取消',cancel))
  if(status==='starting')return panel(hint('正在打开识别任务…'))
  if(status==='running'){
    if(task.receipt?.status==='sending')return panel(hint(cliJob(task)?'正在生成 TXT…':'正在生成 TXT 并发送链接…'))
    if(cliJob(task))return task.parallel&&task.progress?.stages?.length?panel(h(StepProgress,{task,titles:ai.titles}),message&&hint(message)):message?panel(hint(message)):null
    if(ai.ctx?.desktopAI)return panel(h(DesktopProgress,{key:task.jobId,task,ctx:ai.ctx,dispatchNotice:ai.dispatchNotice,titles:ai.titles}))
    const names=task.currentTitles?.length?task.currentTitles:
      (task.sendIds||task.docIds||[]).filter(id=>!task.completedIds?.includes(id)&&!task.failedIds?.includes(id)).map(id=>ai.titles?.get(id)).filter(Boolean)
    return names.length?h('div',{className:'dd-active-job','aria-live':'polite'},
      h('span',null,'正在识别'),h('strong',null,names.map(t=>'《'+t+'》').join('、'))):null
  }
  if(status==='cancelling')return panel(hint('正在取消识别…'))
  if(status==='cancelled')return panel(hint('已取消识别。'))
  if(status==='checking')return panel(hint('正在读取识别进度…'))
  if(status==='unconfirmed')return panel(h('b',null,'未确认本次识别是否已启动'),hint(message),ai.dispatchNotice&&hint(ai.dispatchNotice),
    hint('退出核对不会取消后台任务，也不会重新发送。'),row(btn('核对进度',reconnect),btn('退出核对',ai.leave)))
  if(status==='offline')return panel(h('b',null,'暂时无法读取识别进度'),hint(message),ai.dispatchNotice&&hint(ai.dispatchNotice),
    btn(task.attempt?'核对进度':'重试',reconnect),
    task.jobId&&task.attempt?.planId&&task.attempt.transport==='cli'&&btn('取消识别',cancel),
    task.jobId&&task.attempt?.planId&&(task.attempt.automatic||task.attempt.phase)&&btn('停止等待',cancel))
  if(interrupted(task)){
    const {label,completedSteps,draftCount}=task.progress||{}
    const saved=[completedSteps>0&&'已保留 '+completedSteps+' 步',draftCount>0&&'已提取 '+draftCount+' 项，待核验'].filter(Boolean)
    return panel(h('b',null,'识别中断'+(label?' · '+label:'')),
      task.parallel&&h(StepProgress,{task,titles:ai.titles}),
      message&&hint(message),saved.length>0&&hint(saved.join(' · ')),
      btn(task.transition?'正在恢复…':'从断点继续',ai.togglePause,true,disabled||!!task.transition||usageBlocked(ai.usage)),
      task.parallel&&btn('取消识别',cancel,false,!!task.transition),
      task.batchId&&btn('查看成功结果',()=>review(task.batchId),false,disabled||!!task.transition),
      btn('重新选择',ai.leave,false,!!task.transition))
  }
  const single=task.failedIds?.length===1&&task.failures?.[0]
  const prior=task.settings?.model
  const unavailable=prior&&ai.catalog?.models?.length&&!ai.catalog.models.some(m=>m.id===prior)&&
    task.failures?.some(f=>f.message==='识别聊天未完成，请检查网络或模型可用性。')
  const rejected=task.failures?.some(f=>f.reason==='modelNotFound')
  const blocked=!!catalogIssue(ai.catalog,ai.settings||defaultOptions)
  const explainModel=unavailable||rejected
  const chosen=ai.settings?.model
  const settingFailure=cliSettingFailure(task)
  if(settingFailure){
    const effort=task.settings?.effort
    const unsupported=settingFailure==='unsupportedEffort'
    const unchanged=chosen===prior&&(!unsupported||ai.settings?.effort===effort)
    const ids=task.failedIds?.length?task.failedIds:task.sendIds||[]
    return panel(h('b',null,unsupported?'推理强度不受支持':'模型不可用'),
      hint(unsupported?label(prior)+' 不支持 '+effortLabels[effort]+'，请调整下方推理强度或模型。':
        label(prior)+' 当前不可用，请在下方切换模型。'),
      !unchanged&&blocked&&hint(catalogIssue(ai.catalog,ai.settings||defaultOptions)),
      ids.length>0&&btn('重新核对 '+ids.length+' 份',()=>ai.retry(ids),true,
        disabled||unchanged||blocked||!ids.every(id=>ai.canRetry?.(id))),
      ai.catalog?.refresh&&btn('刷新模型',ai.catalog.refresh,false,disabled||ai.catalog.loading),
      task.batchId&&btn('查看成功结果',()=>review(task.batchId),false,disabled),
      btn('重新选择',ai.leave))
  }
  const retryLabel=chosen&&prior&&chosen!==prior?'用 '+label(chosen)+' 核对本篇':'重试此篇'
  if(status==='error')return panel(h('b',null,task.batchId?'部分识别 · '+(task.count??'')+' 项可复核':
    single?.empty?'未识别到条目 · 0 项':'AI 识别失败'),
    explainModel&&hint('上次使用的 '+label(prior)+' 不可用。换用其他模型后，请核对范围再确认发送。'),
    !single&&!explainModel&&hint(message),
    task.failedIds?.length?task.failedIds.map(id=>h('div',{key:id},
      h('b',null,ai.titles?.get(id)||'设计文档'),(!explainModel||task.failedIds.length>1)&&hint(single?.empty&&!task.batchId?'请核对原文或调整识别要求后重试。':task.failures?.find(f=>f.docId===id)?.message),
      btn(retryLabel,()=>ai.retry(id),false,disabled||blocked||explainModel&&prior===chosen||!ai.canRetry?.(id)))):btn('重试',ask,true,disabled||blocked),
    blocked&&hint(catalogIssue(ai.catalog,ai.settings||defaultOptions)),
    ai.catalog?.refresh&&btn('刷新模型',ai.catalog.refresh,false,disabled||ai.catalog.loading),
    task.batchId&&btn('查看成功结果',()=>review(task.batchId),true,disabled),btn('重新选择',ai.leave))
  if(status==='ready'&&task.batchId)return panel(h('b',null,'识别完成'+(task.count?' · '+task.count+' 项':'')+
    (task.auditCount?' · '+task.auditCount+' 处待核对':'')),
    btn('查看复核结果',()=>review(task.batchId),true,disabled))
  return null
}

export function issueAnchor(doc,issue){
  const line=issue?.line
  if(!doc||!Number.isSafeInteger(line)||line<1)return null
  const excerpt=doc.content.replaceAll('\r\n','\n').split('\n')[line-1]
  if(!excerpt?.trim())return null
  return {docId:doc.id,name:excerpt.trim(),excerpt,line}
}

export function auditNotes(change){
  const previous=change?.previous
  if(!previous)return []
  const list=Array.isArray(previous)?previous:[...(previous.insights||[]),...(previous.modelEvidence?.fields||[]),
    ...(previous.behaviors||[]),...(previous.parts||[])]
  const notes=[...new Set(list.map(x=>x?.text||x?.quote||x?.value||x?.name).filter(s=>typeof s==='string'&&s.trim()))]
  if(!notes.length&&previous.excerpt)notes.push(previous.excerpt)
  return notes
}
function DocumentList({doc,rows,review,session,onLocate,details,disabled,result,task}){
  const [mode,change]=useState('items')
  const [active,setActive]=useState(null)
  const issues=details?.issues||[]
  const changes=details?.audit?.version===1?details.audit.changes:[]
  const resumable=doc&&interrupted(task)&&liveStatus({id:doc.id,doc,status:details?.status},task)==='resumable'
  const pending=resumable||details?.previous||details?.status==='empty'
  const errors=!!issues.length&&(mode==='issues'||!rows.length)
  const name=doc?.title||'未命名文档'
  const summary=(pending&&rows.length?'上次有效清单':'本篇清单')+(rows.length?' · '+rows.length+' 项':'')
  const cliReady=cliJob(task)&&task.status==='ready'
  const busy=task?.status==='running'&&task.sendIds?.includes(doc?.id)
  const waiting=resumable||busy&&held(task)
  const progress=busy&&recognitionProgress(task)
  return h('section',{className:'dd-result-pane','aria-label':'本篇清单'},
    h('div',{className:'dd-results-top'},
      h('div',{className:'dd-result-heading'},h('span',{'aria-live':'polite'},summary),h('b',{className:'dd-result-title',title:name},name)),
      !!rows.length&&!!details?.auditScope&&hint(({quick:'快速 · 未独立终审',individual:'逐篇终审 · 跨稿仅本地核对',joint:'共同终审 · 按篇保存'})[details.auditScope]+
        (details.status==='ready'&&changes.length?' · 识别完成，有待核对项':'')),
      result&&Number.isInteger(result.remaining)&&result.remaining<=rows.length&&
        hint('已处理 '+(rows.length-result.remaining)+' 项 · 待处理 '+result.remaining+' 项'),
      issues.length>0&&h('div',{className:'dd-result-tabs'},
        h('button',{type:'button','aria-pressed':!errors,disabled:!rows.length,onClick:()=>change('items')},'已核验 ',h('b',null,rows.length)),
        h('button',{type:'button',className:'dd-issues-tab','aria-pressed':errors,onClick:()=>change('issues')},changes.length?'待核对 ':details.issueNote?.includes('旧记录')?'问题行 ':'未通过 ',h('b',null,issues.length))),
      result&&(!cliReady||result.id!==task.batchId)&&box('dd-result-link',btn(cliReady?'复核本篇':'查看复核结果',()=>review(result.id),true,disabled))),
    pending&&rows.length>0&&box('dd-previous',hint(waiting?'本篇待接续，保留上次结果。':progress?'新清单生成前，保留上次结果。':busy?'重新识别中，先展示上次有效结果。':'本次没有可用的新清单，已保留上次结果。')),
    errors?h('div',{className:'dd-issues'},
      hint(details.issueNote||(changes.length?'终审前的内容仅供对照，点击条目定位原文。':'点击条目定位原文。未通过项不会写入内容页。')),
      ...issues.map((issue,i)=>{
        const anchor=issueAnchor(doc,issue)
        const entry=changes[i+changes.length-issues.length]
        const matches=c=>c?.line===issue.line&&c.name===issue.name&&c.reason===issue.reason
        const notes=auditNotes(matches(entry)?entry:changes.find(matches))
        return h(Fragment,{key:i},h('button',{type:'button',className:'dd-issue-link',disabled:!anchor,
          'aria-current':active===i?'location':undefined,onClick:()=>{if(anchor&&onLocate(anchor))setActive(i)}},
          h('span',null,h('strong',null,issue.name),anchor&&h('small',null,'第 '+issue.line+' 行')),
          h('span',null,issue.explanation||issue.reason)),
          notes.length>0&&h('details',null,h('summary',null,'查看终审前内容'),...notes.map((s,j)=>h('p',{key:j},s))))
      })):
    rows.length?h(Outline,{key:doc.id,doc,session,items:rows,onLocate})
      :box('dd-result-blank',hint(!doc||doc.category!=='设计'?'请选择设计文档。':
        details?.status==='changed'?'原文已修改，请重新识别。':resumable?'本篇识别已中断，可从断点继续。':waiting?'本篇识别待接续。':progress?'收到结果后，这里会显示本篇清单。':busy?'正在识别本篇。':
        details?.status==='empty'?'本篇暂无可复核条目。':details?.status==='failed'?'本篇识别失败，请重试。':'识别后在这里按类别查看条目，点击名称可定位原文。')))
}

export function Recognition({doc,w,session,onLocate,ai,disabled,review,docs=[],target,onTarget,onDispatch}){
  const batch=session?.outlines?.find(b=>b.source==='model'&&b.scope==='selected'&&b.docIds.includes(doc?.id))
  const [verified,set]=useState(null)
  useEffect(()=>{
    if(!batch)return
    let live=true
    assertCurrent(w,batch).then(()=>{if(live)set({w,batch})},()=>{if(live)set(null)})
    return ()=>{live=false}
  },[w,batch])
  const rows=useMemo(()=>verified?.w===w&&verified.batch===batch?outlineRows(doc,batch):[],[w,doc,batch,verified])
  const task=ai?.task
  const state=session?.recognitionStates?.find(r=>r.docId===doc?.id)
  const previous=session?.recognitionInputs?.get(doc?.id)
  const current=previous&&doc&&!inputChanged(previous,doc)
  const [trusted,trust]=useState(null)
  useEffect(()=>{
    if(!state?.issues?.length||!current)return
    let live=true
    assertCurrent(w,state).then(()=>{if(live)trust({w,state})},()=>{if(live)trust(null)})
    return ()=>{live=false}
  },[w,state,current])
  const details=current?state?.issues?.length&&(trusted?.w!==w||trusted.state!==state)?
    {...state,issues:undefined,audit:undefined}:state:previous?{status:'changed'}:null
  const retryable=['partial','empty','failed'].includes(details?.status)
  const choices=[...(session?.batches||[]),...(session?.pageBatches||[])]
  const result=rows.length&&choices.find(b=>b.id===(batch.reviewId||batch.id)&&b.source==='model'&&!b.historyOnly&&b.docIds.includes(doc.id))
  const host=dshHost(ai?.ctx)?'dsh':'codex'
  const locked=!!(disabled||ai?.transportLocked||busyTransport(task)||['confirm','preparing'].includes(task?.status))
  return h(Fragment,null,
    h(DocumentList,{key:doc?.id,doc,rows,review,session,onLocate,details,disabled,result:result||null,task}),
    h('section',{className:'dd-settings-pane','aria-label':'AI 识别设置'},
      h(CompactTitle),
      onTarget&&h(RecognitionTarget,{target:target||host,onTarget,disabled:locked}),
      onTarget&&target===host&&host==='dsh'&&ai?.transport==='cli'&&h('small',{className:'dd-hint'},'当前在 DSH 内使用本机 Codex CLI。切换到 DSH 会话可使用 DSH 模型。'),
      target&&target!==host?h(DispatchDocuments,{host,target,docs,disabled:locked,onDispatch}):
        h(LocalRecognition,{ai,task,disabled,review,doc,details,retryable,result})))
}

function LocalRecognition({ai,task,disabled,review,doc,details,retryable,result}){
  const selectedError=task?.status==='error'&&task.failedIds?.includes(doc?.id)
  const cli=cliJob(task)||task?.options?.transport==='cli'
  const showJob=task&&(cli||!(task.status==='ready'&&result&&task.docIds?.includes(doc.id)))
  const beforeControls=(cli||task?.panelOnly)&&task.status!=='running'
  return h(Fragment,null,
      dualChannel(ai?.ctx)&&h(RecognitionTransport,{dsh:dshHost(ai.ctx),transport:ai.transport||task?.transport||'cli',onTransport:ai.onTransport,
        disabled:!!(disabled||ai.transportLocked||busyTransport(task)),usage:ai.usage}),
      beforeControls&&h(TaskPanel,{ai,disabled,review}),
    ai&&h(CompactControls,{ctx:ai.ctx,settings:ai.settings||defaultOptions,catalog:ai.catalog,usage:ai.usage,onSettings:ai.onSettings,mode:ai.mode,onMode:ai.onMode,parallel:ai.parallel,onParallel:ai.onParallel,docCount:ai.docCount,start:ai.ask,cancel:ai.cancel,chat:task?.transport==='chat',
        pause:(ai.ctx?.desktopAI||dshHost(ai.ctx))&&(cliJob(task)||typeof task?.paused==='boolean'||task?.recoverable)?task:null,togglePause:ai.togglePause,progress:cliJob(task)&&!held(task)?task.progress:recognitionProgress(task),
        disabled:!!(disabled||ai.locked||!ai.hasDocs),busy:task?.status==='running',
        frozen:disabled||ai.restoring||interrupted(task)||['starting','cancelling','checking','offline','unconfirmed'].includes(task?.status),
        confirming:['confirm','preparing','starting','cancelling','checking','offline','unconfirmed','error'].includes(task?.status)}),
      ai?.settingsError&&hint(ai.settingsError),
      ai?.catalog?.notice&&!ai.catalog.loading&&task?.status!=='running'&&hint(ai.catalog.notice),
      ((!cli&&!dualChannel(ai?.ctx)&&task?.receipt?.status==='error')||
        (task?.parallel||task?.mode==='deep')&&['ready','error'].includes(task.status)&&(cliJob(task)||task.panelOnly)&&['saved','error'].includes(task.receipt?.status))&&h('section',{className:'dd-ai-task',role:task.receipt.status==='error'?'alert':'status'},
        hint(task.receipt.message||'TXT 已保存，点击路径可复制。'),task.receipt.files?.map(f=>h('label',{key:f.docId},f.name,h('textarea',{readOnly:true,'aria-label':'识别结果 TXT 路径',value:f.path,onFocus:e=>e.target.select()})))),
      showJob&&!beforeControls&&h(TaskPanel,{ai,disabled,review}),
      !selectedError&&!interrupted(task)&&retryable&&!ai.locked&&h('section',{className:'dd-ai-task'},h('b',null,details.status==='empty'?'未识别到条目 · 0 项':details.status==='failed'?'本篇识别未完成':details.audit?'终审有待核对的内容':'部分条目未通过原文核验'),
        btn('重试此篇',()=>ai.retry(doc.id),false,disabled||ai.locked||!!catalogIssue(ai.catalog,ai.settings||defaultOptions))))
}
