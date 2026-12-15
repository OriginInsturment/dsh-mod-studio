// Browser-safe protocol. Lines are one-based physical locations in this
// document only. An explanation never supplies fields or executable actions.
const record=properties=>({type:'object',properties,required:Object.keys(properties),additionalProperties:false})
const word={type:'string'},integer={type:'integer'}
const kinds=['meaning','rule','exception','relation','formula','question','deferred','test','asset']
const origins=['explicit','inferred']
const insight=record({kind:{type:'string',enum:kinds},text:word,lines:{type:'array',items:integer},
  target:word,origin:{type:'string',enum:origins}})
const insights={type:'array',items:insight}

export function withInsights(shape){
  const out=structuredClone(shape)
  const root=out.properties.documents?.items??out
  const item=root.properties.items.items
  item.properties.insights=structuredClone(insights)
  if(!item.required.includes('insights'))item.required.push('insights')
  return out
}
export const hasInsights=shape=>!!(shape?.properties?.documents?.items??shape)?.properties?.items?.items?.properties?.insights
export function withThemes(shape){
  return record({...shape.properties,themes:{type:'array',items:record({number:integer,line:integer,name:word,insights})}})
}

export const insightBrief=[
  '每项附 insights 数组，逐条给出可独立复核的设计结论。无依据用空数组。解释与逐字引文分开，不能用解释补 fields。不得生成代码、身份、作者决定或操作指令。',
  'kind 取 meaning（含义）、rule（触发条件、动作先后、结算与清理）、exception（例外与豁免）、relation（本项到目标的作用）、formula（算式）、question（待决定）、deferred（暂缓）、test（验收情境）、asset（美术要求）。text 用简明中文，必要时跨段综合。明示用 origin=explicit，推断用 inferred，未决分支保留问题。',
  'lines 列出同一稿件中支撑本结论的所有原始行号，至少一行属于本条。不要填空行、排除段或中间无关行，不扩大 end。target 填所引行内的目标原名，relation 必填，其他没有则空串。多稿只在本次共同发送范围内核对引用，分别保留本稿依据，跨稿同名或指代不清记为 question，不绑定。',
  '公式 kind=formula 的 text 每条仅一个算式，可带左侧标题，如 伤害 = 12 + 最终消耗法力 × 2。升级另列一条，解释、取值时机、未知量、上限、概率与除零例外分列。无法可靠转换保留原式，不擅自填入默认值。',
  '按资源流追踪进入、退出、清理、延迟取值与豁免。区分基础为零和实际降为零、开关档位和实际倍率。卡牌只写相对共用规则的差异。逐项区分生成到手牌、事件奖励与入池，核对否定句、暂缓项、别名和同名归属。'
].join('\n')+'\n'
export const themeBrief='themes 对每个核心对象列出稿件 number、原名 name、定义行 line 与跨段 insights，梳理冲突与未决项，不输出最终条目。\n'+insightBrief
export const auditBrief='先对齐同义词、资源流、生成关系、暂缓与例外，再核对公式和条件分支、逐条检查通读及提取的结论。遗漏的事实和关系必须补齐，存疑的列为 question，不能静默丢弃。\n'

const plain=(value,max)=>typeof value==='string'&&value===value.trim()&&value.length<=max&&!/[\u0000-\u001f\u007f]/.test(value)
export function validInsight(idea,lines,excluded,owns){
  if(!idea||typeof idea!=='object'||Object.keys(idea).length!==insight.required.length||
     !insight.required.every(k=>Object.hasOwn(idea,k)))return false
  const {kind,text,lines:refs,target,origin}=idea
  return kinds.includes(kind)&&origins.includes(origin)&&plain(text,4096)&&text.length>0&&plain(target,256)&&
    Array.isArray(refs)&&refs.length>0&&new Set(refs).size===refs.length&&
    refs.every(n=>Number.isSafeInteger(n)&&n>=1&&n<=lines.length&&!excluded[n-1]&&!!lines[n-1]?.trim())&&
    refs.some(n=>owns(n))&&(target?refs.some(n=>lines[n-1].includes(target)):kind!=='relation')
}

export function collectInsights(item,raw,scope,event){
  const kept=[],omitted=[],seen=new Set()
  const owns=n=>event?event.allowed.has(n):n>=item.line&&n<=item.modelEvidence.end
  for(const [i,value] of raw.entries()){
    if(!validInsight(value,scope.lines,scope.excluded,owns)){
      omitted.push('第 '+item.line+' 行条目的第 '+(i+1)+' 条结论格式或出处未核实，已隔离。')
      continue
    }
    const {kind,text,lines,target,origin}=value
    const entry={kind,text,lines:[...lines],target,origin}
    const key=JSON.stringify(entry)
    if(!seen.has(key))kept.push(entry)
    seen.add(key)
  }
  if(kept.length||omitted.length)item.modelEvidence.insightVersion=1
  if(kept.length)item.insights=kept
  if(omitted.length)item.modelEvidence.omittedInsights=omitted
}

// The prior draft belongs to the host. Never accept model-provided metadata,
// or change serialized replies and checkpoint hashes to carry it.
const audits=new WeakMap()
export function rememberAudit(result,records){
  const reply={...result}
  audits.set(reply,records)
  return reply
}
export const priorAudit=reply=>audits.get(reply)

const key=item=>JSON.stringify([item.kind,item.name,item.line])
const signature=value=>JSON.stringify(value,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)?
  Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v)
const groups=[
  ['字段',i=>i.modelEvidence.fields],['阶段',i=>i.parts?.map(({line,name})=>({line,name}))],
  ['行为',i=>i.behaviors],['结论',i=>i.insights]
]
const sameSet=(a,b)=>a.length===b.length&&a.every(x=>b.includes(x))
const sameIdea=(a,b)=>a.kind===b.kind&&a.target===b.target&&a.text===b.text&&a.origin===b.origin&&sameSet(a.lines,b.lines)
const emptyCondition=c=>c.op==='unknown'&&!c.text&&!c.keys.length
const clean=s=>s.replace(/(?<!\d)[，,。；;：:\s]|[，,。；;：:\s](?!\d)/g,'')
const short=value=>String(value).length>42?String(value).slice(0,41)+'…':String(value)
const at=n=>'第 '+n+' 行'
const title=i=>'「'+short(i.name)+'」'
const owns=(i,n)=>i.behaviorSegments?i.behaviorSegments.some(s=>s.line===n):n>=i.line&&n<=(i.modelEvidence?.end??i.line)
const unique=rows=>rows.length===1?rows[0]:undefined

// A trigger or premise extracted from an old action must account for its
// actual words. Never count a dependency, description or quote as an effect.
function prefixes(prior,row){
  const c=row.condition,t=row.trigger,p=prior.condition
  const sameTrigger=prior.trigger===t
  const sameCondition=p.op===c.op&&p.text===c.text&&sameSet(p.keys,c.keys)
  if(sameCondition&&sameTrigger)return ['']
  if(!emptyCondition(p)&&!sameCondition)return []
  if(c.op==='always'&&emptyCondition(p)&&(
    /若|如果|否则|当且仅当|只要|除非|仅当|不足|至少|低于|超过|不受|不适用|概率|几率|无法|除外|禁止|无效/.test(prior.quote)||
    clean(prior.quote)!==clean(t+row.actions.join('')+row.cleanup)))return []
  if(!sameTrigger&&prior.trigger&&!(t&&prior.trigger.endsWith(t)&&prior.trigger===c.text+'时'))return []
  const trigger=sameTrigger||prior.trigger?'':t
  if(sameCondition||emptyCondition(c)||c.op==='always')return [trigger]
  if(!c.text||!c.keys.length||c.op==='unknown'||c.op==='bothOnly')return []
  // Guard against flipping AND/OR when a single sentence becomes clauses.
  const or=/或/.test(c.text)
  if(or!==(c.op==='any')||/或|且/.test(c.text)&&c.keys.length<2||/且|同时/.test(c.text)&&c.op!=='all')return []
  // A substring of an operand is not a complete predicate. In particular
  // "5%" must not stand for "25%", nor two keys for the same operand.
  if(clean(c.keys.join(''))!==clean(c.text.replace(/并且|而且|或者|且|或|和|与|、/g,'')))return []
  if(t.includes(c.text)||prior.trigger.includes(c.text))return [trigger]
  return [c.text,'若'+c.text,'如果'+c.text,...(/概率$/.test(c.text)?['有'+c.text]:[])]
    .map(s=>trigger+s)
}

function behaviorGap(prior,rows){
  const local=rows.filter(x=>x.line===prior.line)
  if(!local.length)return '未找到同一行的行为'
  const parts=local.filter(x=>prior.quote.includes(x.quote)||x.quote.includes(prior.quote))
  if(!clean(parts.map(x=>x.quote).join('')).includes(clean(prior.quote)))return '行为引文没有完整对应原句'
  if(prior.assets.some(a=>!parts.some(x=>x.assets.includes(a))))return '美术素材引用有变化'
  if(prior.dependencies.some(a=>!parts.some(x=>x.dependencies.includes(a))))return '依赖对象有变化'
  if(!parts.some(x=>x.origin===prior.origin))return '明示与推断的标注有变化'
  const candidates=parts.filter(x=>x.origin===prior.origin)
  if(prior.cleanup&&!candidates.some(x=>x.cleanup===prior.cleanup&&
    (prefixes(prior,x).includes('')||prior.actions.length&&emptyCondition(prior.condition)&&emptyCondition(x.condition)&&
      x.trigger&&prior.quote.includes(x.trigger+prior.cleanup))))
    return '清理动作「'+short(prior.cleanup)+'」或其触发条件有变化'
  if(!prior.actions.length)return prior.cleanup?'':'触发或条件有变化'
  const original=prior.actions.join('，')
  let rest=clean(original),inheritedTrigger='',inheritedCondition=''
  for(const row of candidates){
    const effects=[...row.actions]
    if(row.cleanup&&row.cleanup!==prior.cleanup&&!effects.includes(row.cleanup))effects.push(row.cleanup)
    if(!effects.length)continue
    const possible=prefixes(prior,row)
    if((inheritedTrigger||inheritedCondition)&&!row.trigger&&!row.condition.text)continue
    // An initially unlabelled premise can be separated if the entire
    // original sentence, including its consequence, is accounted for.
    if(possible.some(prefix=>prefix&&clean(prior.quote)===clean(prior.trigger+prefix+prior.actions.join('')+prior.cleanup)))
      possible.push('')
    // Split at explicit sentence boundaries, keeping the original order.
    for(const start of possible){
      let tail=rest
      if(!tail.startsWith(clean(start)))continue
      tail=tail.slice(clean(start).length)
      if(start)tail=tail.replace(/^(?:那么|则)/,'')
      let count=0
      for(const effect of effects){
        if(count)tail=tail.replace(/^(?:然后|随后|并)/,'')
        const action=clean(effect)
        if(!action||!tail.startsWith(action))break
        tail=tail.slice(action.length)
        count++
      }
      if(count!==effects.length)continue
      if(row.trigger)inheritedTrigger=row.trigger
      if(row.condition.text)inheritedCondition=row.condition.text
      rest=tail
      if(!rest)return ''
      break
    }
  }
  if(prior.trigger&&!candidates.some(x=>x.trigger===prior.trigger))
    return '请核对原触发时机「'+short(prior.trigger)+'」及其动作'
  const ops={all:'全部满足',any:'任一满足',always:'无条件',bothOnly:'双方都有',unknown:'未定'}
  const condition=c=>ops[c.op]+(c.text?'「'+short(c.text)+'」':'')
  if(!emptyCondition(prior.condition)&&!candidates.some(x=>prefixes(prior,x).length))
    return '原条件为'+condition(prior.condition)+(candidates.length===1?'，现为'+condition(candidates[0].condition):'，未找到相同的条件和动作组合')
  const triggers=candidates.map(x=>x.trigger).filter(t=>t&&original.includes(t))
  if(triggers.length&&rest===clean(original)){
    const first=Math.min(...triggers.map(t=>original.indexOf(t)))
    const prefix=original.slice(0,first).replace(/[，,。；;\s]+$/,'')
    if(prefix&&!candidates.some(x=>[...x.actions,x.condition.text,x.cleanup].some(s=>s.includes(prefix))))
      return '已分出「'+short([...new Set(triggers)].join('、'))+'」等时机，请核对前文「'+short(prefix)+'」及各自的动作'
  }
  const unmatched=original.split(/[，,。；;]/).find(s=>s&&rest.startsWith(clean(s)))
  return '原动作「'+short(unmatched||rest)+'」未能按原顺序和触发条件对应'
}

// Only accept a split to a new, unambiguous definition on that evidence
// line. Never borrow the same value from a sibling or a different document.
function splitOwner(item,value,items){
  if(!item||value.line<=item.line||owns(item,value.line))return
  return unique(items.filter(i=>i.kind===item.kind&&i.line===value.line))
}
function themeOwner(theme,items){
  const direct=items.filter(i=>i.name===theme.name&&i.line===theme.line)
  if(direct.length)return unique(direct)
  return unique(items.filter(i=>i.parts?.some(p=>p.line===theme.line&&p.name===theme.name)||
    i.line===theme.line&&(theme.name.includes(i.name)||i.name.includes(theme.name))))
}
const ideaNames={rule:'规则',meaning:'含义',test:'验收情境',question:'问题',formula:'公式',exception:'例外',deferred:'暂缓',relation:'关系',asset:'美术要求'}
function ideaDetail(change,item,v,items){
  const kind=ideaNames[v.kind]||'结论'
  const owner=item||unique(items.filter(i=>i.insights?.some(x=>x.kind===v.kind&&x.lines.includes(change.line)&&v.lines.every(n=>x.lines.includes(n)))))
  if(!owner)return '未能确定'+kind+'归属，请核对「'+short(v.text)+'」'
  const where=title(owner)+(owner.line!==change.line&&owner.parts?.some(p=>p.line===change.line)?'的关联事件阶段':'')
  const ideas=(owner.insights??[]).filter(x=>!x.text.startsWith('终审前的规则是否保留？'))
  if(ideas.some(x=>sameIdea(x,v)))return where+(item?'已保留原'+kind+'和引用行':'有相同'+kind+'和引用行，请核对归属')
  const related=ideas.find(x=>x.kind===v.kind&&x.target===v.target&&x.lines.some(n=>v.lines.includes(n)))||
    ideas.find(x=>x.lines.some(n=>v.lines.includes(n)))
  if(!related)return where+'未找到对应的'+kind+'「'+short(v.text)+'」'
  if(related.kind===v.kind&&related.text===v.text&&related.target===v.target)
    return where+'的'+kind+'引用行或明示与推断的标注有变化'
  return where+'同一出处另有'+(ideaNames[related.kind]||'结论')+'「'+short(related.text)+'」，请核对原'+kind+
    (v.target?'指向「'+short(v.target)+'」的关系':'')+'是否完整保留'
}

function details(change,items,label,owner){
  const messages=new Set()
  for(const value of change.previous){
    if(label.endsWith('结论')){
      messages.add(ideaDetail(change,owner,value,items))
      continue
    }
    const line=at(value.line)
    if(label==='阶段'){
      messages.add(line+'的阶段「'+short(value.name)+'」未按原名称和行号保留')
      continue
    }
    const moved=splitOwner(owner,value,items),target=moved||owner
    if(!target){messages.add(line+'未能确定原条目的归属');continue}
    const where=moved?'另列在'+title(target)+'，':''
    if(label==='字段'){
      const field=target.modelEvidence?.fields?.find(x=>x.key===value.key&&x.line===value.line)
      const name=value.key==='description'?'描述':value.key
      messages.add(line+where+name+(!field?'未找到对应字段':field.value===value.value?'原值仍在':'由「'+short(value.value)+'」变为「'+short(field.value)+'」'))
    }else{
      const gap=behaviorGap(value,target.behaviors??[])
      const count=target.behaviors?.filter(x=>x.line===value.line).length??0
      messages.add(line+where+(count>1?'现列 '+count+' 条行为，':'')+(gap||'拆分或细化后原触发与动作仍可对应'))
    }
  }
  return [...messages].join('。')+'。'
}

// Read-only explanation for historical pages. Their signed audit records,
// issue keys and previously generated questions must stay byte-for-byte intact.
export function explainAudit(change,items=[]){
  const {name,line,reason='',previous}=change??{}
  if(!previous||!Array.isArray(items))return reason
  if(!Array.isArray(previous))return '终审未找到与原名称、类型和定义行一致的条目，请核对是否合并或改名。'
  if(/^终审(?:通读结论|字段|行为|阶段|结论)待核对。/.test(reason))return reason
  const label=reason.match(/通读结论|字段|行为|阶段|结论/)?.[0]
  if(!label||!previous.length)return reason
  const owner=label==='通读结论'?themeOwner(change,items):unique(items.filter(i=>i.name===name&&i.line===line))
  return details(change,items,label,owner)
}
export function auditChanges(parsed,{before,unsent,themes}){
  const current=new Map(parsed.items.map(item=>[key(item),item]))
  const changes=[]
  // Never let the audit silently release a deferred feature or erase a
  // question. A changed interpretation is a question, not a new fact.
  const pending=new Map()
  function preserve(match,value){
    const deferred=value.kind==='deferred'
    const text=value.kind==='question'||deferred?value.text:
      ('终审前的规则是否保留？'+value.text).replace(/[\u0000-\u001f\u007f]/g,' ').slice(0,4096).trimEnd()
    const lines=value.lines.some(n=>owns(match,n))?value.lines:[match.line,...value.lines]
    const issue={kind:deferred?'deferred':'question',text,lines,target:value.target||'',origin:'inferred'}
    if(match.insights?.some(x=>signature(x)===signature(issue)))return
    if(!pending.has(match))pending.set(match,new Map())
    pending.get(match).set(signature(issue),issue)
  }
  const note=(line,name,reason,previous)=>{
    changes.push({line,name,reason,...(previous?{previous}:{})})
    parsed.warnings.push('第 '+line+' 行'+reason)
    ;(parsed.issues??=[]).push({line,name,reason})
  }
  function report(item,label,lost,owner){
    if(!lost.length)return
    const reason='终审'+label+'待核对。'+details({...item,previous:lost},parsed.items,label,owner)
    note(item.line,item.name,reason,lost)
  }
  const existing=new Set(before.map(key))
  for(const item of before){
    const match=current.get(key(item))
    if(!match){
      note(item.line,item.name,'终审未找到与原名称、类型和定义行一致的条目，是否合并或改名待核对。',item)
      continue
    }
    for(const [label,read] of groups){
      const next=new Set((read(match)??[]).map(signature))
      const lost=(read(item)??[]).filter(v=>{
        if(next.has(signature(v)))return false
        if(label==='结论')return !match.insights?.some(x=>sameIdea(x,v))
        if(label==='阶段')return true
        const moved=owns(item,v.line)&&splitOwner(match,v,parsed.items)
        if(moved&&!existing.has(key(moved))&&read(moved)?.some(x=>signature(x)===signature(v)))return false
        if(label==='行为')return !!behaviorGap(v,read(match)??[])
        return !(v.key==='description'&&read(match)?.some(x=>x.line===v.line&&x.key===v.key&&x.value.includes(v.value)))
      })
      report(item,label,lost,match)
      if(label==='结论')for(const value of lost){
        if(['meaning','asset','test'].includes(value.kind))continue
        const equivalent=match.insights?.some(x=>x.kind===value.kind&&x.text===value.text&&x.target===value.target)
        if(!equivalent)preserve(match,value)
      }
      if(label==='行为')for(const b of lost)preserve(match,{lines:[b.line],text:b.quote})
    }
  }
  for(const theme of themes){
    const owner=themeOwner(theme,parsed.items)
    const prior=themeOwner(theme,before)
    const known=[...(prior?.insights??[]),...(owner?.insights??[])]
    const lost=theme.insights.filter(v=>!known.some(x=>sameIdea(x,v)))
    report(theme,'通读结论',lost,owner)
    if(owner&&(owner.name===theme.name||owner.parts?.some(p=>p.line===theme.line&&p.name===theme.name)))
      for(const v of lost)if(!['meaning','asset','test'].includes(v.kind))preserve(owner,v)
  }
  for(const [item,issues] of pending){
    const {omittedBehaviors,...meta}=item.modelEvidence
    item.modelEvidence={...meta,insightVersion:1,...(omittedBehaviors?{omittedBehaviors}:{})}
    item.insights=[...(item.insights||[]),...issues.values()]
  }
  for(const {line,reason} of unsent)note(line,'本地核验',reason)
  if(changes.length)parsed.audit={version:1,changes}
  return changes.length>0
}
