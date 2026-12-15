import {sourceRange} from './shell/design-model.mjs'
import {excludedLines} from './shell/recognition-lines.mjs'
import {insightRules} from './insight-handoff.mjs'

const text=s=>typeof s==='string'&&s.trim()===s&&!/[\r\n]/.test(s)
const words=a=>Array.isArray(a)&&a.every(v=>text(v)&&v.length>0)
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&
  Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k))
const fields=['line','quote','origin','trigger','condition','actions','cleanup','dependencies','assets']
const operators=['all','any','bothOnly','unknown','always']

// No model-supplied identity, decision, code or applied status is accepted.
export function validBehavior(b){
  return exact(b,fields)&&Number.isSafeInteger(b.line)&&text(b.quote)&&
    ['explicit','inferred'].includes(b.origin)&&text(b.trigger)&&text(b.cleanup)&&
    exact(b.condition,['op','keys','text'])&&operators.includes(b.condition.op)&&
    words(b.condition.keys)&&text(b.condition.text)&&words(b.actions)&&words(b.dependencies)&&words(b.assets)
}

const pairKeys=['素材1','素材2']
const namedPair=/领域(?:卡?牌)?(?:与|和|及|、)结界(?:卡?牌)?/
const isPair=s=>/(?:双方|两(?:张|个|份)?素材|二者|两者)/.test(s)||namedPair.test(s)
const keysFor=s=>namedPair.test(s)?['领域牌','结界牌']:[...pairKeys]
function pairOperator(text){
  if(!isPair(text)||!text.includes('消耗'))return
  if(/任一|其中一|至少一/.test(text))return 'any'
  if(/(?:都|均|同时)(?:有|拥有|具有|带有?|含有?|具备)消耗/.test(text))return 'bothOnly'
}
export function behaviorInExcerpt(b,start,lines){
  const {quote,trigger,condition:{op,keys,text},actions,cleanup,dependencies,assets}=b
  const line=lines[b.line-start]
  if(!quote||!line?.includes(quote))return false
  if(![trigger,text,cleanup,...assets].every(s=>quote.includes(s)))return false
  if(dependencies.length){
    const names=quotedNames(quote),plain=quote.replace(references,' ')
    if(!dependencies.every(name=>names.includes(name)||plain.includes(name)))return false
  }
  if(quote.match(marker)?.length>1)return false
  const before=line.slice(0,line.indexOf(quote)).split(/[。；;！？!?]/).at(-1)
  const paired=pairOperator(before+quote)
  if(paired&&op!=='unknown'&&op!==paired)return false
  if(op==='always'&&(text||keys.length||/如果|若|仅当|除非|只要|否则/.test(before+quote)))return false
  if(op!=='always'&&op!=='unknown'&&(!text||!keys.length))return false
  if(op==='bothOnly'&&keys.length!==2&&!collapsedPair(b,line)||new Set(keys).size!==keys.length)return false
  if(!keys.every(key=>text.includes(key)||isPair(text)&&keysFor(text).includes(key)))return false
  let from=0
  for(const action of actions){
    const pos=quote.indexOf(action,from)
    if(pos<0)return false
    from=pos+action.length
  }
  return true
}

// A single shared attribute is not a single operand. Expand it only when
// the source expressly describes two materials, with no extra qualifiers.
function collapsedPair({condition:{op,text,keys},trigger,actions,cleanup,quote},line){
  if(op!=='bothOnly'||keys.length!==1||keys[0]!=='消耗'||cleanup||actions.length!==1)return false
  if(!/^(?:若|如果)?(?:两张素材|两个素材|领域(?:卡?牌)?(?:与|和|及|、)结界(?:卡?牌)?)(?:都|均|同时)(?:有|拥有|具有|带有?|含有?|具备)消耗(?:词条)?(?:时)?$/.test(text))return false
  if(!/^(?:结合时|合成时|融合时)?$/.test(trigger)||!/^继承消耗(?:词条)?$/.test(actions[0]))return false
  const normalized=s=>s.trim().replace(/[，,：:\s]/g,'').replace(/[。.]$/,'')
  const expected=trigger+text+actions[0]
  return normalized(line)===expected&&normalized(quote)===expected
}

// Stable synchronous display keys in both the panel and the host. The ledger
// independently signs the complete source and result, never this short key.
function fingerprint(value){
  let a=2166136261,b=5381
  for(let i=0;i<value.length;i++){
    const unit=value.charCodeAt(i)
    a=Math.imul(a^unit,16777619)
    b=Math.imul(b,33)^unit
  }
  return (a>>>0).toString(16).padStart(8,'0')+(b>>>0).toString(16).padStart(8,'0')
}
export const ruleRevision=doc=>doc.revision??fingerprint(doc.content)

const marker=/(?:^|[，,；;。！？!?：:])\s*((?:(?:每个?|本次|首个|第[一二三四五六七八九十\d]+个?)?(?:战斗|回合)(?:开始|结束|胜利)(?:之前|之后|时|前|后)?|拾取时?|获得时|(?:被)?(?:打出|消耗|丢弃|替换|移除|使用|结合)(?:时|后|前)))/gu
const references=/【([^】\n]+)】|「([^」\n]+)」|《([^》\n]+)》/gu
const quotedNames=quote=>[...quote.matchAll(references)].map(m=>m[1]||m[2]||m[3])

// A cross-reference is a reading aid only. Keep it out of the executable
// behavior list, dependency edges and coverage accounting for this item.
function mentionsRule(s,name){
  if(quotedNames(s).includes(name))return true
  const plain=s.replace(references,' ')
  for(let at=plain.indexOf(name);at!==-1;at=plain.indexOf(name,at+name.length)){
    const before=plain.slice(Math.max(0,at-4),at),after=plain.slice(at+name.length)
    // Unmarked Chinese names need boundaries on both sides. A matched
    // substring inside another named status must not count as a reference.
    if(!/(?:^|[^\p{L}\p{N}_]|进入|退出|获得|失去|施加|移除|清除|消耗|拥有|处于|触发|解除|叠加|保留|无视|免疫|不吃|受到?|存在|每层|\d层)$/u.test(before))continue
    if(/^(?:状态)?(?:$|[^\p{L}\p{N}_]|影响|效果|加成|期间|生效|持续|结束|触发|层数|上限|时|后|前|下|中|的|会|将|不|且|或|和|与)/u.test(after))return true
  }
  return false
}
export function relatedRuleLines(name,lines,start,end){
  if(!text(name)||!name||!Array.isArray(lines)||!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||
     start<1||end<start||end>lines.length)return []
  const excluded=excludedLines(lines),rows=[]
  for(const [i,raw] of lines.entries()){
    if(excluded[i]||i+1>=start&&i+1<=end||!raw.includes(name))continue
    if(/^\s*(?:#{1,6}\s|\/\/|废案[：:]|参考[：:])/.test(raw)||raw.trim()===name)continue
    if(mentionsRule(raw,name)||/(?:不吃|不受|不适用|无视)[^，。；]{0,24}(?:和|与|及|、)$/.test(raw.slice(0,raw.indexOf(name)))&&
       /^(?:$|[，。；、]|影响|效果)/.test(raw.slice(raw.indexOf(name)+name.length)))rows.push({line:i+1,text:raw})
  }
  return rows
}

const uncertain=/(?:若|如果|当|除非|否则|仅限|只要|可能|随机|每当|满足|条件|待定|[?？<>≤≥=]|不足|低于|高于|小于|大于|等于|超过|达到|至少|至多|不满|时(?:[，,：:]|$))/
const action=/(?:造成|施加|抽取?|获得|回[复血]|失去|消耗|继承|替换|移除|清空|格挡|生成|触发|结算|叠加)/
const clean=s=>s.replace(/^[,，：:、\s]+|[。；;，,\s]+$/g,'')
// A source clause not represented by the model's trigger or effects cannot
// disappear into an unconditional match. Keep it as evidence for review.
export function checkedCondition(b,line){
  if(collapsedPair(b,line))b={...b,condition:{...b.condition,keys:[...keysFor(b.condition.text)]}}
  // One occurrence used for both action and cleanup must execute only once.
  if(b.cleanup&&b.actions.at(-1)===b.cleanup&&b.quote.indexOf(b.cleanup)===b.quote.lastIndexOf(b.cleanup))
    b={...b,actions:b.actions.slice(0,-1)}
  if(b.condition.op!=='always')return b
  const before=line.slice(0,line.indexOf(b.quote)).split(/[。；;！？!?]/).at(-1)
  const prefix=uncertain.test(before)||!b.trigger&&before.match(marker)?before.trimStart():''
  const quote=prefix+b.quote
  // Inspect the original sentence before trusting which words the model
  // classified as actions. A pasted condition is still a condition.
  const clause=quote.replace(b.trigger,'').split(/[，,；;。：:]/)
    .find(s=>uncertain.test(s.trim())||!b.trigger&&s.match(marker))
  if(!clause)return b
  return {...b,quote,condition:{op:'unknown',keys:[],text:clause.trim()}}
}
function localBehavior(quote,line,trigger,name,prefix=''){
  let rest=clean(quote.slice(prefix.length+trigger.length))
  const clause=clean(prefix)||rest.split(/[，,：:]/,1)[0]
  const paired=isPair(clause)&&/消耗/.test(clause)
  const conditional=prefix||paired||uncertain.test(rest)
  const text=conditional?clause:''
  const op=pairOperator(text)??(conditional||!trigger?'unknown':'always')
  if(!prefix&&conditional&&rest!==clause&&(uncertain.test(clause)||paired))
    rest=clean(rest.slice(clause.length))
  const actions=rest.split(/(?:，|,)?(?:然后|随后|再接着)/).map(clean).filter(Boolean)
  const cleanup=/^(?:清空|清除|移除|重置)/.test(actions.at(-1))?actions.pop():''
  const names=quotedNames(quote).filter(s=>s!==name)
  return {line,quote,trigger,origin:'inferred',actions,cleanup,condition:{op,keys:paired?keysFor(text):[],text},
    dependencies:[...new Set(names)],assets:[]}
}

function fromExcerpt(item,start,lines,excluded){
  const behaviors=[]
  for(const [index,raw] of lines.entries()){
    const line=start+index
    if(excluded[line-1])continue
    let segment=raw.trim()
    if(!index&&segment.includes(item.name))segment=segment.slice(segment.indexOf(item.name)+item.name.length)
    segment=clean(segment.replace(/^[\s】》」*#]+/,''))
    if(!segment)continue
    const matches=[...segment.matchAll(marker)]
    if(!matches.length){
      if(action.test(segment))
        behaviors.push(localBehavior(segment,line,'',item.name))
      continue
    }
    for(const [i,m] of matches.entries()){
      const at=m.index+m[0].length-m[1].length
      const before=i===0?segment.slice(0,at):''
      const prefix=uncertain.test(before)||pairOperator(before)?before:''
      const quote=segment.slice(at-prefix.length,matches[i+1]?.index).trim()
      behaviors.push(localBehavior(quote,line,m[1],item.name,prefix))
    }
  }
  return behaviors
}

export function rulesForItem(doc,item){
  if(!doc||!item||doc.id!==item.docId||typeof doc.content!=='string'||typeof item.excerpt!=='string')return []
  const range=sourceRange(doc,item)
  if(!range)return []
  const content=doc.content.replaceAll('\r\n','\n')
  const start=content.slice(0,range.start).split('\n').length
  if(item.line!=null&&item.line!==start)return []
  const physical=content.split('\n'),excluded=excludedLines(physical)
  const segments=item.behaviorSegments
  if(segments!==undefined&&(item.kind!=='events'||!Array.isArray(segments)||
     segments.some(s=>!Number.isSafeInteger(s?.line)||!s.text||physical[s.line-1]!==s.text||excluded[s.line-1])))return []
  const lines=segments?[]:item.excerpt.split(/\r?\n/)
  if(segments)for(const s of segments)lines[s.line-1]=s.text
  const rows=item.behaviors===undefined?fromExcerpt(item,start,lines,excluded):
    Array.isArray(item.behaviors)?item.behaviors.filter(b=>validBehavior(b)&&
      !excluded[b.line-1]&&behaviorInExcerpt(b,segments?1:start,lines))
      .map(b=>checkedCondition(b,lines[b.line-(segments?1:start)])):[]
  const counts=new Map(),revision=ruleRevision(doc)
  const rules=rows.map(({line,quote,origin,trigger,condition,actions,cleanup,dependencies,assets})=>{
    // Model result IDs are renumbered on import. Bind to the definition
    // and source instead, so a saved review still points at the same rule.
    const anchor=fingerprint(JSON.stringify([doc.id,item.kind,item.name,line-start,quote,trigger]))
    const ordinal=counts.get(anchor)??0
    counts.set(anchor,ordinal+1)
    return {id:'rule-'+anchor+'-'+ordinal,source:{docId:doc.id,revision,line,quote},origin,trigger,
      condition:{op:condition.op,keys:[...condition.keys],text:condition.text},
      actions:[...actions],cleanup,dependencies:[...dependencies],assets:[...assets]}
  })
  const owns=n=>segments?lines[n-1]!==undefined:n>=start&&n<start+lines.length
  return rules.concat(insightRules(item,physical,excluded,owns,revision,fingerprint))
}

// Whole-document diagnostics need an explicit inventory. A panel inspecting
// just one rule must never label the rest of a document as missing.
function auditInventory(doc,{lines,excluded,covered},names,issues){
  const owners=new Map()
  const problem=(code,line,item)=>issues.push({ruleId:'',docId:doc.id,code,line,itemId:item?.id})
  for(const item of doc.items){
    if(item.docId!==doc.id||typeof item.excerpt!=='string'||!sourceRange(doc,item))continue
    const key=JSON.stringify([item.kind,item.name.trim().toLowerCase()])
    if(names.has(key))problem('duplicate-name',item.line,item)
    names.add(key)
    if(item.alias||item.aliases?.length)problem('alias',item.line,item)
    for(const [i] of item.excerpt.split(/\r?\n/).entries())owners.set(item.line+i,item)
    if(item.kind==='events'&&Array.isArray(item.behaviorSegments))for(const row of item.behaviorSegments)
      if(lines[row?.line-1]===row?.text)owners.set(row.line,item)
  }
  for(const [i,raw] of lines.entries()){
    const line=i+1,s=raw.trim(),item=owners.get(line)
    if(!s||excluded[i])continue
    if(/^(?:别名|又名|又称)\s*[:：]/.test(s))problem('alias',line,item)
    if(/^(?:升级后?|强化后)\s*[:：]/.test(s)&&(!item||item.line===line))
      problem('upgrade-mismatch',line,item)
    else{
      // A broad quote does not prove every effect in it was extracted.
      // Mask only represented fields, preserving offsets for adjacent rules.
      let rest=raw
      for(const rule of covered.get(line)??[]){
        const {quote}=rule.source
        const start=raw.indexOf(quote),end=start+quote.length
        let part=rest.slice(start,end)
        for(const value of [rule.trigger,rule.condition?.text,...(rule.actions??[]),rule.cleanup]){
          if(value&&quote.includes(value))part=part.replace(value,'；'.repeat(value.length))
        }
        rest=rest.slice(0,start)+part+rest.slice(end)
      }
      if(item?.line===line)rest=rest.replace(item.name,'')
      if(!item&&!covered.has(line)&&!/^#{1,6}\s/.test(s)||rest.match(marker)?.length||item&&action.test(rest))
        problem('uncovered',line,item)
    }
  }
}

export function auditRules(docs,rules){
  const issues=[],sources=new Map(),seen=new Map()
  for(const doc of docs){
    if(!doc?.id||typeof doc.content!=='string')continue
    const lines=doc.content.split(/\r?\n/)
    sources.set(doc.id,sources.has(doc.id)?null:{lines,excluded:excludedLines(lines),revision:ruleRevision(doc),covered:new Map()})
  }
  for(const rule of rules){
    if(rule.kind==='insight')continue
    const {docId,revision,line,quote}=rule.source??{}
    const issue=code=>issues.push({ruleId:rule.id,docId,code,line})
    const doc=sources.get(docId)
    if(!doc)issue('missing-document')
    else if(revision!==doc.revision)issue('revision-mismatch')
    else if(!Number.isSafeInteger(line)||!text(quote)||!quote||doc.excluded[line-1]||
      !doc.lines[line-1]?.includes(quote))issue('quote-mismatch')
    else{
      if(!doc.covered.has(line))doc.covered.set(line,[])
      doc.covered.get(line).push(rule)
      const key=JSON.stringify([docId,line,quote,rule.trigger,rule.condition?.text])
      const value=JSON.stringify([rule.condition?.op,rule.condition?.keys,rule.actions,rule.cleanup])
      const first=seen.get(key)
      if(first){
        const code=first.value===value?'duplicate-rule':'conflict'
        if(!first.marked.has(code)){
          first.issue(code)
          first.marked.add(code)
        }
        issue(code)
      }else seen.set(key,{value,issue,marked:new Set()})
    }
    if(rule.origin==='inferred')issue('inferred')
    if(rule.condition?.op==='unknown')issue('unknown-condition')
    if(!rule.actions?.length&&!rule.cleanup)issue('description-only')
  }
  const names=new Set()
  for(const doc of docs)if(Array.isArray(doc?.items)&&sources.get(doc.id))
    auditInventory(doc,sources.get(doc.id),names,issues)
  return issues
}
