import {parseClass} from './entry-csharp.mjs'
import {coverage,behaviorHooks} from './shell/local-behavior.mjs'
export {coverage}

const labels={
  missing:['missing','没有找到可核对的行为方法。'],
  description:['missing','只有描述或展示内容，未找到行为方法。'],
  stub:['stub','行为钩子为空或仅有占位语句。'],
  same:['uncertain','未发现方法逻辑变化，请核对原有实现。'],
  changed:['changed','方法中的执行逻辑有变化，是否符合规则仍需验证。'],
  unknown:['uncertain','无法可靠判断执行逻辑，请核对差异。']
}
const decisions={always:'无条件',any:'满足任一条件',all:'满足全部条件'}
function summaries(materials){
  const map=new Map()
  for(const {text,kind} of materials){
    let rule
    try{rule=JSON.parse(text)}catch{continue}
    const {id,source,decision}=rule??{}
    if(kind==='insight'&&rule?.version===1&&id&&source?.quote&&['reviewed','specified'].includes(decision?.op)){
      const design=rule.insights?.map(i=>i.text).join('，')||source.quote
      const summary='第 '+source.line+' 行 · '+design+(decision.note?'（作者决定 · '+decision.note+'）':'')
      map.set(id,map.has(id)?null:summary)
      continue
    }
    if(!id||!source?.quote||!Object.hasOwn(decisions,decision?.op))continue
    const summary='第 '+source.line+' 行 · '+source.quote+'（'+decisions[decision.op]+(decision.note?'，'+decision.note:'')+'）'
    map.set(id,map.has(id)?null:summary)
  }
  return map
}

function evidence(rows,ruleIds,valid){
  if(!valid)return ['uncertain','规则或文件版本无法对应，请重新核对。']
  const kinds=new Set(rows.map(row=>row.result))
  if(kinds.size!==1)return ['uncertain','多个目标文件的行为变化不一致，请逐一核对。']
  const [kind]=kinds
  if(kind==='changed'&&(ruleIds.length!==1||rows.some(({change})=>change.ruleIds.length!==1)))
    return ['uncertain','多条规则共用改动，无法逐条确认行为。']
  return labels[kind]??labels.unknown
}

// Consume only the host's immutable plan and cumulative proposal. A file's
// ruleIds identify its approved scope, not evidence that every rule ran.
export async function behaviorRows(plan,proposal){
  const changes=new Map(proposal.changes.map(c=>[c.file,c]))
  const items=new Map(plan.items.map(i=>[i.id,i]))
  const targets=new Map(),entries=[]
  for(const stage of plan.stages){
    if(!stage.files.every(f=>changes.has(f.file)))break
    const notes=summaries(stage.materials)
    for(const {file,base,before} of stage.files){
      const change=changes.get(file)
      const valid=(before===null?change.creating&&change.before==='':!change.creating&&change.before===before)&&
        typeof base==='string'&&typeof change.after==='string'
      targets.set(file,{change,base,valid})
    }
    for(const id of stage.ids){
      const item=items.get(id)
      entries.push({item,rules:item.ruleIds.map(key=>notes.get(key))})
    }
  }
  const batch=[...targets.values()].filter(t=>t.valid)
  if(batch.length){
    const results=await parseClass('',{kind:'behaviorBatch',key:behaviorHooks.join(',')},batch.flatMap(t=>[t.base,t.change.after]))
    batch.forEach((t,i)=>{
      t.result=results[i]?.result??'unknown'
      t.hooks=results[i]?.hooks??[]
    })
  }
  return entries.map(({item:{id,name,kind,files,ruleIds},rules})=>{
    const rows=files.map(file=>targets.get(file))
    const matched=t=>t?.valid&&ruleIds.length>0&&rules.every(Boolean)&&ruleIds.every(key=>t.change.ruleIds?.includes(key))
    const valid=rows.length>0&&rows.every(matched)
    const [body,summary]=evidence(rows,ruleIds,valid)
    // Preserve definite gaps even if another file has executable changes or
    // cannot be checked. A mixed row's overall status alone cannot gate writes.
    const missing=rows.filter(t=>matched(t)&&['missing','description','stub'].includes(t.result))
    const gaps=missing.map(t=>t.change.file)
    const details=missing.map(t=>[t.change.file,...t.hooks,labels[t.result][1]].join(' · '))
    const reason=(body==='uncertain'||!gaps.length?[summary,...details]:details).join(' ')
    const compiled=proposal.compileStatus==='passed'&&valid
    return {id,name,kind,files,gaps,rules:rules.map(r=>r||'规则材料待核对'),body,
      status:coverage({expected:true,body,compiled,played:false}),reason,compiled,played:false}
  })
}
