import {Fragment,useEffect,useRef,useState} from 'react'
import {studioElement as h} from '../client-bridge.mjs'
import {btn,hint,bar,check} from './content-ui.mjs'
import {entryCall} from './entry-editor.mjs'

const tabs={effects:'效果解析',comparison:'设计对照',related:'关联内容'}
const roleNames={source:'实现',design:'设计',dependency:'依赖'}
function evidence(ctx,materials,items){
  return (items||[]).map((e,i)=>{
    const material=materials.find(m=>m.id===e.id)
    if(!material)return h('small',{key:i},'待核实')
    const file=material.file
    const label=(material.label||e.label||e.id)+(e.line&&!(material.role==='design'&&material.line===e.line)?' · 第 '+e.line+' 行':'')
    if(material.role==='design'&&e.docId)return btn(label,()=>ctx.navigate('design',{id:e.docId,section:e.designId}),'tiny',{key:i})
    if(file&&file===e.file&&Number.isInteger(e.line)&&e.line>0)return btn(label,()=>ctx.openFile(file,e.line),'tiny',{key:i})
    return h('small',{key:i},label+' · 待核实')
  })
}
function Report({ctx,report,materials}){
  const [tab,pick]=useState('effects')
  const rows=report[tab]||[]
  return h(Fragment,null,
    bar(...Object.entries(tabs).map(([id,label])=>btn(label,()=>pick(id),id===tab?'accent':'',{key:id,'aria-pressed':tab===id}))),
    tab==='comparison'&&!materials.some(m=>m.role==='design')?hint('没有选定设计，仅解析源码。'):
    !rows.length?hint('未找到可核实的记录。'):
    rows.map((item,i)=>h('section',{className:'entry-report-row',key:i},
      item.name&&h('b',null,item.name),
      tab==='comparison'?h(Fragment,null,h('p',null,'设计：'+item.design),h('p',null,'实际：'+item.actual),h('strong',null,item.status||'待核实')):
        h('p',null,item.text),
      bar(...evidence(ctx,materials,item.evidence)))))
}
// An empty designId explicitly opts out of automatic matching. Omitting it
// would keep re-selecting a single inaccessible or oversized design.
export const mainOnly=entry=>({primary:entry.file,dependencies:[],designId:''})
// A lost response does not mean that the host stopped the task. The host
// uses review-stale for both changed project identity and expired AI jobs;
// only the latter is authoritative for an individual read/cancel request.
export function updateEntryJob(jobs,key,jobId,result,error){
  const saved=jobs.get(key)
  if(saved?.jobId!==jobId)return null
  const expired=error?.status===409&&error.code==='studio-codex/review-stale'&&error.message==='分析范围已失效，请重新核对并确认。'
  if(expired)result={jobId,status:'stale',message:'任务已失效，请重新核对范围。'}
  if(result?.jobId!==jobId||!['running','ready','error','cancelled','stale'].includes(result.status)||
      result.status==='ready'&&!result.report){
    jobs.set(key,{...saved,unknown:true})
    return {jobId,status:'unknown',message:'暂未收到有效回执，原任务可能仍在运行。可重试读取进度或取消分析。'}
  }
  if(result.status==='running'||result.status==='ready')jobs.set(key,{...saved,unknown:false})
  else jobs.delete(key)
  return result
}
export function EntryReport({ctx,entry,designLink,close}){
  const [jobs]=useState(()=>ctx.view?(ctx.view.entryJobs??=new Map()):new Map())
  const key=JSON.stringify([ctx.state.root,ctx.state.project.modId,entry])
  const saved=jobs.get(key)
  const [plan,set]=useState(saved?.plan),[job,show]=useState(saved?{jobId:saved.jobId,status:saved.unknown?'unknown':'running'}:null)
  const [selection,select]=useState(saved?.selection||{dependencies:[],primary:entry.file})
  const [error,warn]=useState(''),[busy,lock]=useState(false)
  const serial=useRef(0),live=useRef(false),starting=useRef(false)
  const call=(action,body)=>entryCall(ctx,entry,'entry-ai-'+action,body)
  const running=job?.status==='running',unresolved=running||job?.status==='unknown'
  async function prepare(options){
    if(unresolved||starting.current)return
    const id=++serial.current
    jobs.delete(key);select(options);show(null);set(null);warn('');lock(true)
    try{
      const result=await call('plan',options)
      if(live.current&&id===serial.current)set(result)
    }catch(e){if(live.current&&id===serial.current)warn(e.message)}
    finally{if(live.current&&id===serial.current)lock(false)}
  }
  useEffect(()=>{
    live.current=true
    if(!saved)prepare(selection)
    return()=>{live.current=false;serial.current++}
  },[])
  useEffect(()=>{
    if(job?.status!=='running')return
    let timer,active=true
    const id=serial.current
    async function poll(){
      let value,error
      try{
        value=await call('read',{jobId:job.jobId})
      }catch(e){error=e}
      if(!active||id!==serial.current)return
      const result=updateEntryJob(jobs,key,job.jobId,value,error)
      if(result?.status==='running')timer=setTimeout(poll,900)
      else if(result)show(result)
    }
    poll()
    return()=>{active=false;clearTimeout(timer)}
  },[job])
  async function start(){
    if(starting.current||busy||job||!plan?.planId)return
    starting.current=true;lock(true);warn('')
    try{
      const result=await call('start',{planId:plan.planId,confirm:true})
      if(!result.jobId)throw Error('分析任务没有返回编号。')
      jobs.set(key,{plan,selection,jobId:result.jobId})
      if(live.current)show({...result,status:'running'})
    }catch(e){if(live.current){set(null);warn(e.message)}}
    finally{starting.current=false;if(live.current)lock(false)}
  }
  async function cancel(){
    if(!unresolved||busy)return
    const id=++serial.current
    lock(true)
    let value,error
    try{
      value=await call('cancel',{jobId:job.jobId})
    }catch(e){error=e}
    if(!live.current||id!==serial.current)return
    const result=updateEntryJob(jobs,key,job.jobId,value,error)
    if(result)show(result)
    lock(false)
  }
  const materials=plan?.materials||[],available=plan?.available||[]
  const designs=available.filter(m=>m.role==='design')
  const chosen=materials.find(m=>m.role==='design')
  const deps=available.filter(m=>m.role==='dependency')
  const again=()=>prepare({...selection,force:true})
  return h(ctx.Modal,{title:'AI 解析与对照 · '+entry.name,onClose:close,wide:true},
    h('div',{className:'entry-stack'},
      error&&h('p',{role:'alert'},error),
      plan&&h('details',{open:!job},
        h('summary',null,'材料范围 · '+materials.reduce((n,m)=>n+m.chars,0)+' 字'+(plan.cached?' · 复用已有分析':job?'':' · 将消耗模型额度')),
        materials.map(m=>h('p',{key:m.id},[roleNames[m.role],m.label,m.file,m.line&&m.role!=='design'&&'第 '+m.line+' 行',m.chars+' 字'].filter(Boolean).join(' · '))),
        chosen?.text&&h('details',{key:chosen.id},h('summary',null,job?'本次设计原文':'查看待发送的设计原文'),
          h('pre',{style:{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}},chosen.text)),
        !chosen&&hint('未选择设计，仅解析源码。'),
        !job&&h('fieldset',{disabled:busy,className:'entry-stack'},
          (!!designs.length||chosen)&&h('label',null,'对照设计',
            h('select',{className:'ms2-select',value:chosen?.id||'',onChange:e=>prepare({...selection,designId:e.target.value})},
              h('option',{value:''},'仅解析源码'),
              [...new Map([...designs,...(chosen?[chosen]:[])].map(m=>[m.id,m])).values()].map(m=>h('option',{key:m.id,value:m.id},m.label)))),
          !!deps.length&&h('b',null,'可选依赖和辅助文件'),
          deps.map(m=>h('div',{key:m.id},check(m.label,selection.dependencies.includes(m.id),yes=>prepare({...selection,dependencies:yes?[...selection.dependencies,m.id]:selection.dependencies.filter(id=>id!==m.id)})))))),
      busy&&hint(unresolved?'正在请求取消…':'核对材料中…'),
      !job&&plan&&hint('仅分析以上已保存的材料，不会修改工程。'),
      job?.message&&hint(job.message),
      running&&hint('正在后台分析，可返回详情后重新打开。'),
      job?.status==='unknown'&&!job.message&&hint('上次未收到有效回执，请重试读取进度或取消原任务。'),
      job?.status==='ready'&&job.report&&h(Report,{ctx,report:job.report,materials}),
      job?.status==='stale'&&!job.message&&hint('材料已变化，旧结果不作为当前结论。'),
      job?.status==='cancelled'&&hint('分析已取消。'),
      bar(btn('返回详情',close),designLink&&btn('查看设计',()=>ctx.navigate('design',{id:designLink.docId,section:designLink.designId})),
        unresolved&&btn('取消分析',cancel,'',{disabled:busy}),
        job?.status==='unknown'&&btn('重试读取',()=>{warn('');show({jobId:job.jobId,status:'running'})},'',{disabled:busy}),
        !unresolved&&!busy&&(job||error||plan?.cached)&&btn('重新核对范围',again),
        !unresolved&&!busy&&(error||job||chosen||selection.dependencies.length>0)&&btn('仅主实现重新核对',()=>prepare(mainOnly(entry))),
        !job&&plan&&btn('确认分析',start,'accent',{disabled:busy||!materials.some(m=>m.role==='source')}))))
}
