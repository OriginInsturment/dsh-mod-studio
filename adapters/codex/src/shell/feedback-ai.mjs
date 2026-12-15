import {Fragment,useEffect,useRef,useState} from 'react'
import {studioElement as h} from '../client-bridge.mjs'
import {btn,check,hint} from './content-ui.mjs'
import {settingsTitle} from './desktop-settings.mjs'
import {ImplementationSettings,useImplementationSettings,implementationTitle} from './implementation-settings.mjs'
import {DesktopTaskButton,openDesktopTask} from './desktop-ai.mjs'

const present=s=>typeof s==='string'&&!!s.trim()
const imageData=/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/
const section=(...children)=>h('section',{className:'batch-section'},...children)
const row=(...children)=>h('div',{className:'tw-row'},...children)
const alert=message=>h('p',{className:'impl-alert',role:'alert'},message)
const messages={running:'正在等待分析结果。',cancelled:'已取消本次分析。',stale:'本次分析已失效，请重新核对。',error:'本次分析失败，请核对后重试。'}
// Retain only an in-flight request or its job ID, never the reviewed materials.
const jobs=new Map()
export async function checkScreenshots(images){
  for(const {data,name} of images){
    const img=new Image()
    img.src=data
    try{await img.decode()}catch{throw Error('无法预览截图 '+name+'，请移除或重新选择。')}
  }
}

export function feedbackScope(issue,revision,settings,selection){
  const {includeFile=false,includeRule=false,log='',attachmentIndices=[]}=selection
  const seen=new Set()
  let size=0
  for(const index of attachmentIndices){
    const file=issue.attachments?.[index]
    if(!Number.isInteger(index)||!file||seen.has(index))throw Error('附件已变化，请重新选择。')
    seen.add(index)
    if(file.data){
      if(!imageData.test(file.data))throw Error('仅可发送 PNG、JPEG 或 WebP 截图。')
      size+=Math.floor(file.data.split(',')[1].replace(/=+$/,'').length*3/4)
    }
  }
  if(size>2*1024*1024)throw Error('本次发送的截图合计不能超过 2 MiB，请减少勾选。')
  return {id:issue.id,revision,settings,includeFile,includeRule,log,attachmentIndices:[...seen].sort((a,b)=>a-b)}
}
export function checkAnalysisPlan(issue,request,plan){
  const images=request.attachmentIndices.map(i=>issue.attachments[i]).filter(a=>a.data)
  if(!present(plan?.planId)||plan.model!==request.settings.model||plan.effort!==request.settings.effort||
    !Array.isArray(plan.materials)||!plan.materials.length||!plan.materials.every(m=>present(m?.label)&&typeof m.text==='string')||
    !Array.isArray(plan.images)||images.length!==plan.images.length||
    images.some((file,i)=>file.name!==plan.images[i]?.name||file.data!==plan.images[i]?.data))
    throw Error('返回的模型设置或材料与选择不符，请重新核对。')
}
export function checkAnalysisJob(result,jobId){
  if(!present(result?.jobId)||jobId&&result.jobId!==jobId||
    !['running','ready','cancelled','stale','error'].includes(result.status))throw Error('分析任务回执不匹配，请核对进度。')
  if(result.status!=='ready')return
  const report=result.report
  if(!present(report?.revision)||!Array.isArray(report.facts)||
    !report.facts.every(f=>present(f?.text)&&present(f.source)&&present(f.quote))||
    ![report.hypotheses,report.suggestions].every(list=>Array.isArray(list)&&list.every(present)))
    throw Error('报告缺少来源或分析内容，请重新核对进度。')
}
export function repairTarget(issue){
  if(issue.designId)return {page:'code',args:{section:'rules',ruleItem:issue.designId,batch:true,repairIssue:issue.id}}
  return issue.file?{page:'code',args:{file:issue.file}}:null
}
export function FeedbackMaterials({plan}){
  return h(Fragment,null,
    h('b',null,'核对本次分析材料 · '+(plan.executor?implementationTitle(plan):'Codex 桌面聊天 · '+settingsTitle(plan))),
    plan.materials.map(({label,text},i)=>h('section',{className:'batch-section',key:i},h('strong',null,label),h('pre',null,text))),
    plan.images.map(({name,data},i)=>h('div',{className:'tw-attachment',key:i},h('b',null,name),h('img',{src:data,alt:name}))),
    hint('仅发送以上材料，分析不会写入源码。请先检查截图和日志中的个人信息。'))
}
export function FeedbackDiagnosis({report,revision}){
  const list=(label,items)=>h(Fragment,null,h('b',null,label),
    items.length?h('ul',null,items.map((line,i)=>h('li',{key:i},line))):hint('暂无'))
  return section(h('b',null,'AI 分析报告'),
    (report.stale||report.revision!==revision)&&h('p',{className:'impl-note'},'历史报告 · '+report.revision+'，工程或规则已变化。'),
    h('b',null,'事实与依据'),!report.facts.length&&hint('暂无可核实的依据。'),
    report.facts.map(({text,source,quote},i)=>h('div',{key:i},h('p',null,text),hint(source),h('pre',null,quote))),
    list('待验证的猜测',report.hypotheses),list('修复建议',report.suggestions))
}

export function FeedbackAI(props){
  const {ctx,issue,revision}=props
  const identity=JSON.stringify([ctx.state.root,ctx.state.project.modId,issue.id])
  return h(AnalysisSession,{...props,identity,key:JSON.stringify([identity,revision])})
}
function AnalysisSession({ctx,issue,identity,revision,onChange,onNavigate}){
  const preferences=useImplementationSettings(ctx,{feedback:true})
  const [job,show]=useState(()=>jobs.get(identity))
  const [selection,select]=useState({attachmentIndices:[]})
  const [plan,review]=useState(null),[error,warn]=useState(''),[busy,lock]=useState(false)
  const active=useRef(false),working=useRef(''),generation=useRef(0)
  const current=()=>active.current&&ctx.isCurrentProject?.()!==false
  const call=(action,body)=>ctx.api('entry-test-ai-'+action,{projectRoot:ctx.state.root,modId:ctx.state.project.modId,...body})
  const report=issue.report?.stale?issue.report:job?.report??issue.report
  const link=repairTarget(issue)
  const waiting=['running','unknown','starting'].includes(job?.status)
  const disabled=busy||preferences.loading||preferences.saving||!!ctx.busy
  const patch=values=>select(prev=>({...prev,...values}))
  useEffect(()=>{active.current=true;return()=>{active.current=false;generation.current++}},[])
  useEffect(()=>{
    if(job?.status==='starting'){
      let live=true
      job.promise.then(result=>{
        if(live&&current()){
          show(result)
          if(result.status==='ready')onChange?.()
        }
      },e=>{if(live&&current()){show(null);warn(e.message)}})
      return()=>{live=false}
    }
    if(job?.status!=='running')return
    const timer=setTimeout(()=>request('read'),1200)
    return ()=>clearTimeout(timer)
  },[job])

  async function start(body){
    const result=await call('start',body)
    checkAnalysisJob(result)
    if(result.status==='running')jobs.set(identity,{jobId:result.jobId,status:'running'})
    else jobs.delete(identity)
    return result
  }
  async function request(action){
    if(working.current&&!(action==='cancel'&&working.current==='read')||!current()||waiting&&['plan','start'].includes(action))return
    const ticket=++generation.current
    const live=()=>current()&&ticket===generation.current
    working.current=action
    if(action!=='read'||job?.status==='unknown')warn('')
    if(action!=='read')lock(true)
    try{
      if(action==='plan'){
        const body=feedbackScope(issue,revision,preferences.settings,selection)
        const result=await call('plan',body)
        if(!live())return
        if(result.executor!==preferences.executor)throw Error('分析执行方变化，请重新核对。')
        checkAnalysisPlan(issue,body,result)
        await checkScreenshots(result.images)
        if(!live())return
        review(result)
        return
      }
      const starting=action==='start'
      if(starting){
        review(null)
        if(jobs.has(identity)){show(jobs.get(identity));return}
        const promise=start({planId:plan.planId,confirm:true}).catch(e=>{jobs.delete(identity);throw e})
        jobs.set(identity,{status:'starting',promise})
        const result=await promise
        if(!live())return
        show(result)
        if(ctx.desktopAI&&result.status==='running'){
          const scoped={...ctx,isCurrentProject:()=>current()&&jobs.get(identity)?.jobId===result.jobId}
          openDesktopTask(scoped,result.jobId).catch(e=>{if(scoped.isCurrentProject())warn(e.message)})
        }
        if(result.status==='ready')onChange?.()
        return
      }
      const result=await call(action,{jobId:job.jobId})
      if(!live())return
      checkAnalysisJob(result,job.jobId)
      show(result)
      if(result.status!=='running'){
        if(jobs.get(identity)?.jobId===result.jobId)jobs.delete(identity)
        if(result.status==='ready')onChange?.()
      }
    }catch(e){
      if(!live())return
      warn(e.message)
      if(action==='read'||action==='cancel')show({...job,status:'unknown',message:'尚未收到有效回执，可重读进度或取消分析。'})
    }finally{
      if(live()){working.current='';lock(false)}
    }
  }
  const toggle=(index,on)=>patch({attachmentIndices:on?[...selection.attachmentIndices,index]:selection.attachmentIndices.filter(i=>i!==index)})
  const run=(name,action,accent=false)=>btn(name,()=>request(action),'tiny'+(accent?' accent':''),{disabled})
  return section(
    report&&h(FeedbackDiagnosis,{report,revision}),
    link&&row(btn(issue.designId?'前往修复计划':'前往实现文件',()=>onNavigate?onNavigate(link):ctx.navigate(link.page,link.args),'tiny',
      {disabled:waiting||busy})),
    (ctx.desktopAI||ctx.dshRecognition)&&h(Fragment,null,
      h('b',null,'AI 只读分析'),
      (job?.message||messages[job?.status])&&hint(job.message||messages[job.status]),
      error&&alert(error),
      job?.status==='starting'?hint('正在确认分析任务…'):waiting?h(Fragment,null,
        job.status==='running'&&!busy&&h(DesktopTaskButton,{ctx,jobId:job.jobId,onError:warn}),
        row(job.status==='unknown'&&run('重读分析进度','read'),run('取消分析','cancel'))):
      plan?h(Fragment,null,h(FeedbackMaterials,{plan}),
        row(btn('修改分析范围',()=>{review(null);warn('')},'tiny',{disabled:busy}),run('确认发送并分析','start',true))):
      h('fieldset',{disabled:busy},
        h(ImplementationSettings,{preferences,disabled:busy||!!ctx.busy,label:'反馈分析模型设置'}),
        hint('默认仅核对问题描述和复现步骤。源码、规则、日志与附件按本次选择提供。'),
        row(issue.file&&check('实现文件 · '+issue.file,selection.includeFile,on=>patch({includeFile:on})),
          issue.designId&&check('关联规则',selection.includeRule,on=>patch({includeRule:on}))),
        issue.log&&check('附上本次清理后的日志',selection.log!==undefined,on=>patch({log:on?issue.log:undefined})),
        selection.log!==undefined&&h('label',{className:'impl-field'},'待发送日志',
          h('textarea',{'aria-label':'待发送日志',rows:4,maxLength:32000,value:selection.log,onChange:e=>patch({log:e.target.value})})),
        !!issue.attachments?.length&&hint('附件可选，截图合计最多 2 MiB。'),
        issue.attachments?.map(({name},i)=>h('div',{key:i},check(name,selection.attachmentIndices.includes(i),on=>toggle(i,on)))),
        row(btn('核对分析材料',()=>request('plan'),'tiny',{disabled:disabled||!!(preferences.executor&&preferences.error)})))))
}
