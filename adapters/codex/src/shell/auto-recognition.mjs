import {app} from '../client-bridge.mjs'

const same=(a,b)=>Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&a.every((v,i)=>v===b[i])
const unknown='未确认桌面是否发送了调度请求。请核对聊天或停止等待，创作台不会重发。'
export const rejectedDispatch='桌面拒绝了调度请求。请停止等待后核对权限，创作台不会重发。'
export const missedDispatch='未收到匹配的启动回执，创作台未发送调度请求。请停止等待后重新核对。'

// Called only by the original confirmation handler. A read, pause or recovery
// may update the progress display but can never supply a new send opportunity.
export async function dispatchRecognition(plan,job){
  const {options,sendIds,reuseIds}=plan
  if(!plan.automaticAvailable||!plan.automatic||!sendIds.length||!options.desktop||
    typeof job.jobId!=='string'||!job.jobId.trim()||
    job.automatic!==true||job.desktop!==true||job.transport!=='chat'||job.status!=='running'||
    job.paused||job.recoverable||job.planId!==plan.planId||job.mode!==options.mode||
    job.designDigest!==options.designDigest||!same(job.docIds,options.docIds)||
    !same(job.sendIds,sendIds)||!same(job.reuseIds,reuseIds)||!same(job.stages,plan.stages)||
    job.settings?.model!==options.settings.model||job.settings?.effort!==options.settings.effort||
    job.settings?.instructionHash!==plan.instructionHash||
    typeof job.dispatchPrompt!=='string'||!job.dispatchPrompt.trim())return missedDispatch
  try{
    const reply=await app.sendMessage({role:'user',content:[{type:'text',text:job.dispatchPrompt}],
      _meta:{'openai/message':{target:'new',send:true}}})
    if(reply?.isError===true||reply?.accepted===false||reply?.status==='rejected')
      return rejectedDispatch
    if(reply?.draft===true||reply?.status==='draft')
      return '桌面仅生成了调度草稿，未确认发送。请核对草稿或停止等待，创作台不会重发。'
    if(reply&&typeof reply==='object'&&!Array.isArray(reply)&&reply.sent!==false&&
      (reply.sent===true||reply.status==='sent'||!Object.keys(reply).length||reply.isError===false&&Object.keys(reply).length===1))
      return '已请求调度。'
  }catch{/* Host errors may echo the dispatch text. Never expose them in the panel. */}
  return unknown
}

const phases={
  waiting:{badge:'待绑定',label:'等待聊天绑定',group:'待绑定'},
  bound:{badge:'待请求',label:'等待材料请求',group:'已绑定聊天'},
  requested:{badge:'待放行',label:'等待放行材料',group:'已请求材料'},
  released:{badge:'待交回',label:'等待识别结果',group:'材料已放行'},
  complete:{badge:'生成中',label:'正在生成结果',group:'已交回'}
}
export function recognitionProgress(task){
  if(task?.status!=='running')return null
  if(task.recoverable)return {badge:'待接续',label:'待接续'}
  if(task.paused)return {badge:'已暂停',label:'已暂停'}
  if(Object.hasOwn(phases,task.phase))return phases[task.phase]
  // Earlier automatic snapshots only carried phases on the child tasks.
  if(!task.automatic)return null
  const groups=Array.isArray(task.tasks)?task.tasks:[]
  const active=groups.filter(g=>g?.status==='running')
  if(groups.length&&groups.every(g=>g?.status==='complete'))return phases.complete
  return phases[['waiting','bound','requested','released'].find(p=>active.some(g=>g.phase===p))||'waiting']
}
export function automaticPhase(group){
  if(group?.status==='complete')return '已交回'
  if(group?.role==='audit'&&group.status==='pending')return '等待三组交回'
  return Object.hasOwn(phases,group?.phase)?phases[group.phase].group:phases.waiting.group
}
