import {CompactTitle} from './compact-controls.mjs'
import {Fragment,useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react'
import {assertCurrent,designDigest,displayGroup,groupName,sourceRange} from './design-model.mjs'
import {CompactControls} from './compact-controls.mjs'
import {defaultOptions,normalizeOptions} from './recognition-options.mjs'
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
  if(!row||task?.status!=='running')return row?.status
  if(task.confirmedInputs&&(task.sendIds?.includes(row.id)||task.reuseIds?.includes(row.id))){
    const before=task.confirmedInputs.get(row.id)
    if(!before||inputChanged(before,row.doc))return 'changed'
  }
  if(task.failedIds?.includes(row.id))return task.failures?.find(f=>f.docId===row.id)?.empty?'empty':'failed'
  if(task.reuseIds?.includes(row.id)||task.completedIds?.includes(row.id))return 'ready'
  return task.sendIds?.includes(row.id)?'running':row.status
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

export function confirmedPlan(docs,options,plan){
  const {sendIds,reuseIds,planId,sendChars,groupCount,force,combine}=plan
  const scope=new Set(docs.map(d=>d.id))
  if(!planId||JSON.stringify(options.docIds)!==JSON.stringify(docs.map(d=>d.id))||
    !Array.isArray(sendIds)||!Array.isArray(reuseIds)||
    sendIds.length+reuseIds.length!==scope.size||![...sendIds,...reuseIds].every(id=>scope.delete(id))||
    !Number.isSafeInteger(sendChars)||sendChars<0||!Number.isSafeInteger(groupCount)||groupCount<0||
    (!sendIds.length&&(sendChars||groupCount))||(force&&reuseIds.length)||
    force!==options.force||combine!==options.combine)throw Error('识别计划与勾选范围不符，请重新核对。')
  return {status:'confirm',docs,options,planId,sendIds,reuseIds,sendChars,groupCount,force,combine}
}

// A lost acknowledgement does not mean the backend rejected the start.
// Reconcile with a read, never with a second start or an earlier result.
function matchingReceipt(job,attempt){
  return !!attempt.planId&&job?.planId===attempt.planId&&!!job.jobId&&job.jobId!==attempt.previousId&&
    job.designDigest===attempt.designDigest&&JSON.stringify(job.docIds)===JSON.stringify(attempt.docIds)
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

// A confirmation belongs to one immutable editor snapshot. Never carry it
// across a tab switch, edit, changed selection, or a remount.
export function useRecognition({ctx,w,session,docs,identity,currentDoc,prepare,api,onRefresh,refreshAI,editing}){
  const [task,set]=useState(null)
  // Keep per-call text out of the document, durable settings and localStorage.
  const [settings,changeSettings]=useState(()=>session.recognitionOptions||defaultOptions)
  const optionsRef=useRef(settings)
  function onSettings(next){
    if(restoring||['starting','running','cancelling','checking','offline','unconfirmed'].includes(task?.status))return
    ticket.current++
    origin.current=null
    optionsRef.current=next
    changeSettings(next)
    session.recognitionOptions=next
    set(null)
  }
  const [restoring,restore]=useState(true)
  const ticket=useRef(0),latest=useRef(),origin=useRef(),lastJob=useRef()
  const starting=useRef()
  latest.current={w,identity,currentDoc,editing,ctx,onRefresh,refreshAI}
  const live=id=>ticket.current===id&&latest.current.ctx.isCurrentProject?.()!==false
  const unchanged=()=>origin.current?.w===session.w&&origin.current.settings===optionsRef.current&&origin.current?.identity===latest.current.identity&&session.tab==='docs'&&!session.composing
  const canEnter=()=>unchanged()&&origin.current.currentDoc===latest.current.currentDoc&&!latest.current.editing()&&!latest.current.ctx.busy&&!session.saving&&!session.recovery
  async function receive(id,job){
    if(!live(id))return
    if(job.jobId)lastJob.current=job.jobId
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
    if(job.status==='running'){
      if(!origin.current&&job.settings){
        const {model,effort}=job.settings
        try{
          const restored=normalizeOptions({model,effort,instruction:session.recognitionPlan===job.planId?optionsRef.current.instruction:''})
          optionsRef.current=restored
          session.recognitionOptions=restored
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
      if(check()&&!session.loading)latest.current.onRefresh({batchId:job.batchId,enter:true,job,canEnter:check})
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
    // Invalidate in-flight work immediately on unmount, before async saves
    // can resume in a different project or view.
    return ()=>{ticket.current++}
  },[])
  useEffect(()=>{
    if(task?.status!=='running')return
    const current=ticket.current
    const {jobId,planId,docIds,designDigest}=task
    const attempt=planId?{planId,docIds,designDigest,message:'识别任务已变化，请重新核对。'}:undefined
    const timer=setTimeout(()=>{if(live(current))read(jobId,attempt)},1000)
    return ()=>clearTimeout(timer)
  },[task])
  useLayoutEffect(()=>{
    if(['confirm','preparing'].includes(task?.status)&&!unchanged()){
      ticket.current++
      set(null)
    }
  })
  async function plan(scope,force=false,combine=false){
    if(!scope.length||session.loading||session.saving||session.composing||session.recovery||ctx.busy)return
    const id=++ticket.current
    origin.current={w,identity,currentDoc,settings:optionsRef.current}
    set({status:'preparing'})
    try{
      const docIds=scope.map(d=>d.id)
      await prepare(true)
      if(!live(id))return
      const digest=await designDigest(w,docIds)
      if(!live(id))return
      if(!unchanged())return set(null)
      const options={modId:ctx.state.project.modId,docIds,designDigest:digest,force,combine,transport:'chat',replaceBusy:true,textReceipt:true,settings:normalizeOptions(optionsRef.current)}
      const proposal=await api('review-ai-plan',options)
      if(proposal.transport!=='chat'||proposal.replaceBusy!==true||proposal.textReceipt!==true)throw Error('当前创作台服务仍为旧版，请重开新版侧栏。没有发送文档。')
      if(live(id))set(unchanged()?confirmedPlan(scope,options,proposal):null)
    }catch(e){if(live(id))set({status:'error',message:e.message})}
  }
  function ask(){if(!locked)return plan(docs)}
  function retry(id){
    if(!locked)return plan(selectionRows(w).filter(r=>r.id===id).map(r=>r.doc))
  }
  function replan(force,combine=task?.combine){if(task?.status==='confirm'&&unchanged())return plan(task.docs,force,combine)}
  async function send(){
    if(task?.status!=='confirm'||!unchanged()||ctx.busy||session.loading||session.saving||session.recovery||
      starting.current===task.planId||ctx.isCurrentProject?.()===false)return
    session.recognitionPlan=task.planId
    starting.current=task.planId
    const id=++ticket.current
    const attempt={...task.options,planId:task.planId,previousId:lastJob.current}
    set({status:'starting'})
    try{
      const job=await api('review-ai-start',{...task.options,planId:task.planId,confirm:true})
      if(!job?.status||!matchingReceipt(job,attempt))throw Error('未收到匹配本次确认的启动回执。')
      await receive(id,job)
    }catch(e){
      if(!live(id))return
      set({status:'checking'})
      return read(undefined,{...attempt,message:e.message})
    }
  }
  async function cancel(){
    const id=++ticket.current
    if(!task.jobId){origin.current=null;set(null);return}
    set({...task,status:'cancelling'})
    const {jobId,planId,docIds,designDigest}=task
    const attempt=planId?{planId,docIds,designDigest}:undefined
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
  const locked=restoring||['confirm','preparing','starting','running','cancelling','checking','offline'].includes(task?.status)
  const visible=task?.status==='ready'&&task.snapshot!==w?null:task
  return {settings,onSettings,restoring,leave,hasDocs:!!docs.length,task:visible,titles:new Map(w.docs.map(d=>[d.id,d.title])),ask,send,cancel,reconnect,locked,retry,replan,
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

export function TaskPanel({ai,disabled,review}){
  const {task,ask,send,cancel,reconnect}=ai
  const {status,docs,message,done,total}=task
  const panel=(...children)=>h('section',{className:'dd-ai-task','aria-live':'polite'},...children)
  if(status==='confirm'){
    const {sendIds,reuseIds,sendChars}=task
    const titles=new Map(docs.map(d=>[d.id,d.title]))
    const list=ids=>h('ul',null,...ids.map(id=>h('li',{key:id},titles.get(id)||'未命名文档')))
    return panel(
      h('b',null,'确认 AI 识别'),
      h('strong',null,'已选 '+docs.length+' 份 · 复用 '+reuseIds.length+' 份 · 本次发送 '+sendIds.length+' 份 · '+sendChars+' 字'),
      sendIds.length>0&&list(sendIds),
      reuseIds.length>0&&h('details',null,h('summary',null,'复用清单 · '+reuseIds.length),list(reuseIds)),
      h('label',null,h('input',{type:'checkbox',checked:task.force,disabled,onChange:e=>ai.replan(e.target.checked)}),' 忽略缓存'),
      sendIds.length>1&&h('label',null,h('input',{type:'checkbox',checked:task.combine,disabled,onChange:e=>ai.replan(task.force,e.target.checked)}),' 合并短稿（试验）'),
      task.combine&&sendIds.length>1&&hint('每批最多 3 篇，须注意核对来源。'),
      hint(sendIds.length?'确认后将'+(task.combine?'分成 '+task.groupCount+' 批':'逐篇')+'发送上述标题、正文及要求给后台模型，消耗账户额度。每篇单独保存一个 TXT，另用一次简短回合在工程专用 Codex 聊天只返回文件链接（含本地路径）。原聊天被占用时新建并复用替代聊天，不弹窗。复核前不导入。':'全部复用已有结果，不调用模型。'),
      row(btn(sendIds.length?'确认发送':'查看已有结果',send,true,disabled),btn('取消',cancel)))
  }
  if(status==='preparing')return panel(hint('正在核对文档…'),btn('取消',cancel))
  if(status==='starting')return panel(hint('正在打开识别任务…'))
  if(status==='running'){
    if(task.receipt?.status==='sending')return panel(hint('正在生成 TXT 并发送链接…'))
    const names=task.currentTitles?.length?task.currentTitles:
      (task.sendIds||task.docIds||[]).filter(id=>!task.completedIds?.includes(id)&&!task.failedIds?.includes(id)).map(id=>ai.titles?.get(id)).filter(Boolean)
    return names.length?h('div',{className:'dd-active-job','aria-live':'polite'},
      h('span',null,'正在识别'),h('strong',null,names.map(t=>'《'+t+'》').join('、'))):null
  }
  if(status==='cancelling')return panel(hint('正在取消识别…'))
  if(status==='cancelled')return panel(hint('已取消识别。'))
  if(status==='checking')return panel(hint('正在读取识别进度…'))
  if(status==='unconfirmed')return panel(h('b',null,'未确认本次识别是否已启动'),hint(message),
    hint('退出核对不会取消后台任务，也不会重新发送。'),row(btn('核对进度',reconnect),btn('退出核对',ai.leave)))
  if(status==='offline')return panel(h('b',null,'暂时无法读取识别进度'),hint(message),btn(task.attempt?'核对进度':'重试',reconnect))
  const single=task.failedIds?.length===1&&task.failures?.[0]
  if(status==='error')return panel(h('b',null,task.batchId?'部分识别 · '+(task.count??'')+' 项可复核':
    single?.empty?'未识别到条目 · 0 项':'AI 识别失败'),!single&&hint(message),
    task.failedIds?.length?task.failedIds.map(id=>h('div',{key:id},
      h('b',null,ai.titles?.get(id)||'设计文档'),hint(single?.empty&&!task.batchId?'请核对原文或调整识别要求后重试。':task.failures?.find(f=>f.docId===id)?.message),
      btn('重试此篇',()=>ai.retry(id),false,disabled||!ai.canRetry?.(id)))):btn('重试',ask,true,disabled),
    task.batchId&&btn('查看成功结果',()=>review(task.batchId),true,disabled),btn('重新选择',ai.leave))
  if(status==='ready'&&task.batchId)return panel(h('b',null,'识别完成'+(task.count?' · '+task.count+' 项':'')),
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

function DocumentList({doc,rows,review,session,onLocate,details,disabled,result,task}){
  const [mode,change]=useState('items')
  const [active,setActive]=useState(null)
  const issues=details?.issues||[]
  const pending=details?.previous||details?.status==='empty'
  const errors=!!issues.length&&(mode==='issues'||!rows.length)
  const name=doc?.title||'未命名文档'
  const summary=(pending&&rows.length?'上次有效清单':'本篇清单')+(rows.length?' · '+rows.length+' 项':'')
  const busy=task?.status==='running'&&task.sendIds?.includes(doc?.id)
  return h('section',{className:'dd-result-pane','aria-label':'本篇清单'},
    h('div',{className:'dd-results-top'},
      h('div',{className:'dd-result-heading'},h('span',{'aria-live':'polite'},summary),h('b',{className:'dd-result-title',title:name},name)),
      issues.length>0&&h('div',{className:'dd-result-tabs'},
        h('button',{type:'button','aria-pressed':!errors,disabled:!rows.length,onClick:()=>change('items')},'可复核 ',h('b',null,rows.length)),
        h('button',{type:'button',className:'dd-issues-tab','aria-pressed':errors,onClick:()=>change('issues')},details.issueNote?.includes('旧记录')?'问题行 ':'未通过 ',h('b',null,issues.length))),
      result&&box('dd-result-link',btn('查看复核结果',()=>review(result.id),true,disabled))),
    pending&&rows.length>0&&box('dd-previous',hint(busy?'重新识别中，先展示上次有效结果。':'本次没有可用的新清单，已保留上次结果。')),
    errors?h('div',{className:'dd-issues'},
      hint(details.issueNote||'点击条目定位原文。未通过项不会写入内容页。'),
      ...issues.map((issue,i)=>{
        const anchor=issueAnchor(doc,issue)
        return h('button',{key:i,type:'button',className:'dd-issue-link',disabled:!anchor,
          'aria-current':active===i?'location':undefined,onClick:()=>{if(anchor&&onLocate(anchor))setActive(i)}},
          h('span',null,h('strong',null,issue.name),anchor&&h('small',null,'第 '+issue.line+' 行')),
          h('span',null,issue.reason))
      })):
    rows.length?h(Outline,{key:doc.id,doc,session,items:rows,onLocate})
      :box('dd-result-blank',hint(!doc||doc.category!=='设计'?'请选择设计文档。':
        details?.status==='changed'?'原文已修改，请重新识别。':busy?'正在识别本篇。':
        details?.status==='empty'?'本篇暂无可复核条目。':details?.status==='failed'?'本篇识别失败，请重试。':'识别后在这里按类别查看条目，点击名称可定位原文。')))
}

export function Recognition({doc,w,session,onLocate,ai,disabled,review}){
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
    {...state,issues:undefined}:state:previous?{status:'changed'}:null
  const retryable=['partial','empty','failed'].includes(details?.status)
  const choices=[...(session?.batches||[]),...(session?.pageBatches||[])]
  const result=rows.length&&choices.find(b=>b.id===(batch.reviewId||batch.id)&&b.source==='model'&&!b.historyOnly&&b.docIds.includes(doc.id))
  const selectedError=task?.status==='error'&&task.failedIds?.includes(doc?.id)
  const showJob=task&&!(task.status==='ready'&&result&&task.docIds?.includes(doc.id))
  return h(Fragment,null,
    h(DocumentList,{key:doc?.id,doc,rows,review,session,onLocate,details,disabled,result:result||null,task}),
    h('section',{className:'dd-settings-pane','aria-label':'AI 识别设置'},
      h(CompactTitle),
    ai&&h(CompactControls,{settings:ai.settings||defaultOptions,onSettings:ai.onSettings,start:ai.ask,cancel:ai.cancel,chat:task?.transport==='chat',
        disabled:!!(disabled||ai.locked||!ai.hasDocs),busy:task?.status==='running',
        frozen:ai.restoring||['starting','cancelling','checking','offline','unconfirmed'].includes(task?.status),
        confirming:['confirm','preparing','starting','cancelling','checking','offline','unconfirmed','error'].includes(task?.status)}),
      task?.receipt?.status==='error'&&h('section',{className:'dd-ai-task',role:'alert'},
        hint(task.receipt.message),task.receipt.files?.map(f=>h('label',{key:f.docId},f.name,h('textarea',{readOnly:true,'aria-label':'识别结果 TXT 路径',value:f.path,onFocus:e=>e.target.select()})))),
      showJob&&h(TaskPanel,{ai,disabled,review}),
      !selectedError&&retryable&&!ai.locked&&h('section',{className:'dd-ai-task'},h('b',null,details.status==='empty'?'未识别到条目 · 0 项':details.status==='failed'?'本篇识别未完成':'部分条目未通过原文核验'),
        btn('重试此篇',()=>ai.retry(doc.id),false,disabled||ai.locked))))
}
