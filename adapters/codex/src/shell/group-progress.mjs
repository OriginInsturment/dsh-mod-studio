import {casesOf,matchesCase} from './verification-cases.mjs'
import {objectIssue,fieldProblem,schemaIssue,visibleField,displayValue,resolvedValue} from './mechanism-values.mjs'
export function plannedFields(lib,item){
 const type=lib.types.find(t=>t.id===item.kind)
 if(!type)return {values:[],error:''}
 const error=type.disabled?'类型已停用':type.generation?.mode==='仅设计'?'仅设计类型':schemaIssue(type)||objectIssue(type,item,lib.items,true)||type.fields.map(f=>fieldProblem(f,lib.items)).find(Boolean)
 return {error:error||'',values:error?[]:type.fields.filter(f=>visibleField(f,item,type.fields)===true).map(f=>f.name+' · '+displayValue(f,resolvedValue(f,item),lib.items))}
}
// Both dialogs project the same round list. Never derive L5 from a manual label.
export function lineage(groups,id){
 const byId=new Map(groups.map(g=>[g.id,g])),seen=new Set(),list=[]
 for(let g=byId.get(id);g&&!seen.has(g.id);g=byId.get(g.parentId)){
  seen.add(g.id);list.push(g)
 }
 return list
}
export function defaultsFor(groups,id){
 const chain=lineage(groups,id)
 const directory=chain.find(g=>g.directory),namespace=chain.find(g=>g.namespace)
 return {directory:directory?.directory,folderFrom:directory?.name,namespace:namespace?.namespace,nsFrom:namespace?.name,
  shared:chain.filter((g,i)=>g.commonRule&&(i===0||g.cascade)).map(g=>({id:g.id,name:g.name,text:g.commonRule}))}
}
export function groupScope(lib,id,direct=false){
 const inside=key=>!!key&&(direct?key===id:lineage(lib.groups,key).some(g=>g.id===id))
 return lib.items.filter(i=>i.groupIds.some(inside)).map(x=>({x,readonly:!inside(x.primaryGroupId)}))
}
export function scores(items,history){
 const details=[]
 for(const x of items)for(const r of x.rules){
  const events=history.filter(e=>e.itemId===x.id&&e.ruleId===r.id)
  const cases=casesOf(r)
  const common=[1,2,3,4].map(n=>events.find(e=>e.layer===n))
  const runs=cases.map(c=>events.find(e=>e.layer===5&&matchesCase(e,c)))
  const layers=[...common,...runs]
  const complete=cases.length>0
  const implemented=!!(r.state==='已实现'&&!r.syncRequired&&!x.fieldIssue&&r.file&&r.method&&!r.invalidBinding&&!x.needsSourceReview&&!x.sources.some(s=>s.stale))
  const fresh=implemented&&!!r.evidenceKey&&r.verifiedKey===r.evidenceKey&&!!r.note?.trim()
  const valid=e=>e&&!e.stale&&e.evidenceKey===r.evidenceKey
  const casePass=common.every(e=>valid(e)&&e.outcome==='通过')?runs.filter(e=>valid(e)&&!e.disagreement&&e.outcome==='通过').length:0
  const passed=complete&&layers.every(e=>valid(e)&&e.outcome==='通过')
  const failed=layers.some(e=>valid(e)&&e.outcome==='失败')
  const conflict=runs.some(e=>valid(e)&&!!e.disagreement)||!!(fresh&&(r.result==='验证失败'&&passed||r.result==='游戏验证通过'&&failed))
  const manual=!!(fresh&&!conflict&&r.result==='游戏验证通过')
  const verified=complete&&implemented&&passed&&!conflict
  const status=conflict?'结论冲突 · 待复核':failed?'验证失败':!complete?'未覆盖':!implemented?'待同步':verified?'分层通过':layers.some(e=>e?.stale)||r.result==='待重验'?'待重验':'待验证'
  details.push({casePass,caseTotal:cases.length,item:x.id,rule:r.id,name:x.name+' / '+r.name,implemented,manual,verified,status,conflict})
 }
 return {details,total:details.length,...Object.fromEntries(['implemented','manual','verified','conflict'].map(k=>[k,details.filter(d=>d[k]).length]))}
}
