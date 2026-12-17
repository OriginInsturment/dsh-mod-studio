import {digest} from './scheduler.mjs'
import {cliProfile} from './cli-profile.mjs'

const plain=x=>x&&typeof x==='object'&&!Array.isArray(x)
const id=x=>typeof x==='string'&&x.length<=240&&!/[\s\0-\x1f]/.test(x)
const keys=['codex','dsh','codexReview','dshReview']
function pair(value){
  if(!plain(value)||!id(value.model)||typeof value.effort!=='string'||!/^[a-z0-9_-]{0,32}$/i.test(value.effort)||
     (!value.model&&value.effort)||Object.keys(value).some(k=>!['model','effort'].includes(k)))
    throw Error('模型或推理强度格式无效。')
  return {model:value.model,effort:value.effort}
}
function profile(value){
  if(!plain(value)||Object.keys(value).some(k=>!keys.includes(k)))throw Error('请核对模型设置。')
  return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,pair(v)]))
}
export function preferences(db,project){
  const global=db.readProfile?.('global')||{}
  const local=db.readProfile?.(project)||{}
  const values={global:global.profile||{},templates:global.templates||[],project:local.profile||{}}
  return {...values,revision:digest(values)}
}
export function savePreferences(db,project,args){
  const next=args.settings
  if(!args.confirm||!plain(next)||!Array.isArray(next.templates)||next.templates.length>24)throw Error('请核对模型模板与保存范围。')
  const names=new Set()
  const templates=next.templates.map(item=>{
    const name=typeof item?.name==='string'&&item.name.trim()
    if(!name||name.length>40||names.has(name)||/[\x00-\x1f]/.test(name))throw Error('模板名称无效或重复。')
    names.add(name)
    return {name,profile:profile(item.profile)}
  })
  return db.transaction(()=>{
    if(next.revision!==preferences(db,project).revision)throw Error('另一端已更新模型设置，请刷新连接后重新核对。')
    db.saveProfile('global',{profile:profile(next.global),templates})
    db.saveProfile(project,{profile:profile(next.project)})
    return preferences(db,project)
  })
}
export function catalog(host={}){
  const options=new Map((host.modelOptions||[]).map(o=>[o.id,o]))
  return [...new Set(host.models||[])].filter(x=>id(x)&&x).map(key=>{
    const o=options.get(key)
    return {id:key,label:o?.label||key,defaultEffort:o?.defaultEffort,efforts:Array.isArray(o?.efforts)?o.efforts:[]}
  })
}
export function routeChoice(task,hosts){
  const host=hosts[task.to]
  const {model,effort}=pair(task.choice===undefined?{model:'',effort:''}:task.choice)
  const selected=catalog(host).find(x=>x.id===model)
  if(model&&(!selected||task.to==='dsh'&&!host.modelOptions?.some(o=>o.id===model)))throw Error('所选模型不可用，请刷新连接并重新选择。')
  if(effort&&!selected?.efforts.includes(effort))throw Error('当前模型不支持所选推理强度，请重新选择。')
  const codex=task.to==='codex'
  const resolved=model||(codex?undefined:host.models[0])
  return {model:resolved,effort:effort||undefined,explicitModel:!!model,
    defaultEffort:!codex&&!effort?(resolved===host.models[0]?host.defaultEffort:selected?.defaultEffort):undefined,
    profile:codex?cliProfile():undefined}
}
export function assertRoute(task,hosts){
  const next=routeChoice(task,hosts)
  for(const key of ['model','effort','profile','defaultEffort'])
    if(next[key]!==task[key])throw Error('模型、推理强度或执行端配置已变化，请重新核对。')
}
export function receiptInfo(reply,t){
  const fields=t.startedAt?{durationMs:Math.max(0,Date.now()-t.startedAt)}:{}
  const {reportedModel,usage}=reply
  if(reportedModel&&id(reportedModel))fields.reportedModel=reportedModel
  const valid=n=>Number.isSafeInteger(n)&&n>=0
  if(valid(usage?.inputTokens)&&valid(usage?.outputTokens)){
    const {inputTokens,outputTokens,cachedInputTokens}=usage
    fields.usage={inputTokens,outputTokens}
    if(valid(cachedInputTokens)&&cachedInputTokens<=inputTokens)fields.usage.cachedInputTokens=cachedInputTokens
  }
  return fields
}
