import {validInsight} from './insight-protocol.mjs'

export const insightNames={meaning:'含义',rule:'玩法规则',exception:'例外',relation:'关联',formula:'公式',
  question:'玩法问题',deferred:'暂缓实现',test:'验收情境',asset:'素材要求'}

const list=value=>Array.isArray(value)?value:[]
const mechanics=new Set(['rule','formula','exception'])
export const hasInsights=item=>item.insights!==undefined&&(!Array.isArray(item.insights)||item.insights.length>0)||
  item.insightSources!==undefined&&(!Array.isArray(item.insightSources)||item.insightSources.length>0)
export const actionable=rule=>rule.insights.some(i=>mechanics.has(i.kind))
const pending=/(?:尚未|暂未|还未|暂不|没有|未)(?:决定|确认|确定|明确)|待(?:定|确认|核对|决定)|暂缓|稍后决定|不确定/u
export const answered=note=>typeof note==='string'&&/[\p{L}\p{N}]/u.test(note)&&!pending.test(note)&&
  !/^(?:未定|未知|暂无|跳过)(?:$|[，,。.!！\s])/u.test(note.trim())

// Never convert prose, examples or unanswered conditions into behavior operators.
// Display anchors are stable while the ledger compares the complete record.
export function insightRules(item,lines,excluded,owns,revision,fingerprint){
  if(!hasInsights(item))return []
  const snapshot=list(item.insightSources),saved=new Map(),byTopic=new Map()
  for(const row of snapshot){
    if(!Number.isSafeInteger(row?.line)||saved.has(row.line)||typeof row.text!=='string'||lines[row.line-1]!==row.text)return []
    saved.set(row.line,row.text)
  }
  const used=new Set()
  for(const idea of list(item.insights)){
    if(!validInsight(idea,lines,excluded,owns)||idea.lines.some(n=>!saved.has(n)))return []
    for(const n of idea.lines)used.add(n)
    const {kind,text,target}=idea
    const key=kind==='question'?JSON.stringify([kind,target,text,[...idea.lines].sort((a,b)=>a-b)]):kind==='deferred'?kind:'design'
    if(!byTopic.has(key))byTopic.set(key,[])
    byTopic.get(key).push(idea)
  }
  if(used.size!==saved.size)return []
  return [...byTopic].map(([key,insights])=>{
    const topic=key==='design'||key==='deferred'?key:'question'
    const evidence=[...new Set(insights.flatMap(i=>i.lines))].sort((a,b)=>a-b).map(line=>({line,text:saved.get(line)}))
    const {line,text:quote}=evidence[0]
    const id='insight-'+fingerprint(JSON.stringify([item.docId,item.id,key]))
    const origin=insights.some(i=>i.origin==='inferred')?'inferred':'explicit'
    const dependencies=[...new Set(insights.filter(i=>i.kind==='relation').map(i=>i.target))]
    return {id,kind:'insight',version:1,topic,origin,source:{docId:item.docId,revision,line,quote},evidence,
      insights,dependencies,trigger:topic==='design'?'复杂规则':insightNames[topic]+' · '+insights[0].text}
  })
}

export function canSpecify(rule,rules){
  return ['unknown','bothOnly'].includes(rule.condition?.op)&&rules.some(r=>r.kind==='insight'&&
    r.insights.some(i=>mechanics.has(i.kind)&&i.lines.includes(rule.source.line)))
}

export function validReview(rule,op,note){
  return op==='reviewed'&&rule.topic!=='deferred'&&(rule.topic!=='question'||answered(note))
}

// Share only a named mechanism's identical question on the same evidence.
// Local exceptions remain separate, even when the wording of a question matches.
export function questionKey(item,rule){
  if(rule.topic!=='question')return
  const {text,target}=rule.insights[0]
  if(!target||item.insights.some(i=>i.kind==='exception'))return
  return JSON.stringify([item.docId,target,text,rule.evidence])
}

export function linkedRules(item,rules){
  const dependencies=[...list(item.dependencies),...rules.filter(r=>r.kind!=='insight').flatMap(r=>r.dependencies)]
  const insightDependencies=rules.filter(r=>r.kind==='insight').flatMap(r=>r.dependencies)
  return {...item,filePeers:[],dependencies:[...new Set(dependencies)],insightDependencies:[...new Set(insightDependencies)]}
}
