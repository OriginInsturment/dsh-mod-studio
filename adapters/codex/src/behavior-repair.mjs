import {behaviorInExcerpt,checkedCondition,validBehavior} from './rule-evidence.mjs'
import {excludedLines} from './shell/recognition-lines.mjs'

// Repair only a complete antecedent of the same quoted sentence. A substring
// of a premise or a condition copied from another sentence is not enough.
function supplement(b,line,name){
  const {op,keys,text}=b.condition
  if(keys.length||!(op==='all'&&text||op==='always'))return
  const {quote,trigger}=b
  // The model occasionally puts the antecedent into actions. Only split a
  // whole, unambiguous if/then sentence. Never synthesize an effect.
  if(line.trim()===quote&&op==='always'&&!text&&!b.cleanup){
    const m=/^(?:若|如果)([^，,；。！？或]+)[，,](?:那么|则)([^；。！？]+)[。]?$/.exec(quote)
    if(m&&trigger&&quote.startsWith(trigger)&&b.actions.length===2&&
      trigger+b.actions[0]===quote.split(/[，,]/)[0]&&b.actions[1]===quote.split(/[，,]/)[1]&&
      !/[【「《“（(]|除非|否则|如果|若|仅当|那么|则/.test(m[1]+m[2])){
      const parts=m[1].split(/并且|而且|且/).map(s=>s.trim())
      if(parts.every(Boolean)&&new Set(parts).size===parts.length)
        return {...b,trigger:'',condition:{op:'all',text:quote.split(/[，,]/)[0],keys:parts},actions:[m[2]]}
    }
  }
  const at=line.indexOf(quote)
  if(!quote||at<0||at!==line.lastIndexOf(quote))return
  const before=line.slice(0,at).split(/[。；;！？!?]/).at(-1)
  if(before.trim()){
    const label=before.trim().replace(/[：:]$/,'').trim()
    if(!/[：:]\s*$/.test(before)||![name,'效果','说明','规则'].includes(label))return
  }
  let clause=quote
  if(name&&clause.startsWith(name)&&/^\s*[：:]/.test(clause.slice(name.length)))
    clause=clause.slice(name.length).replace(/^\s*[：:]\s*/,'')
  if(trigger&&clause.startsWith(trigger)&&!(text&&trigger.includes(text))&&!/若|如果|否则|仅当|除非|只要/.test(trigger))
    clause=clause.slice(trigger.length).replace(/^[，,：:\s]+/,'')
  if(/否则|除非|仅当|只要|[或?？]|[。；;！!].+/.test(clause))return
  const first=b.actions[0]||b.cleanup
  if(!first)return
  // A quoted threshold may run directly into the effect without punctuation.
  // Only accept the exact join; never skip another qualifier in between.
  const atEffect=clause.indexOf(first)
  if(atEffect<1)return
  const prefix=clause.slice(0,atEffect).trimEnd()
  const premise=prefix.replace(/(?:[，,：:]\s*)?(?:那么|则)$|[，,：:]$/,'').trimEnd()
  if(prefix===premise&&op!=='all')return
  if(/[，,：:]/.test(premise))return
  const effect=clause.slice(atEffect)
  const content=premise.replace(/^(?:若|如果)\s*/,'')
  if(op==='all'&&trigger&&text&&content===trigger+text&&first&&effect.startsWith(first)&&
     !/若|如果|则|且|或/.test(content)&&b.actions.every(a=>effect.includes(a)))
    return {...b,condition:{...b.condition,keys:[text]}}
  if(op==='always'&&content===premise)return
  if(text&&text!==premise&&text!==content&&text+'时'!==content)return
  if(/若|如果|那么|则|[（()）]|[【「《“][^【「《“】」》”]*且/.test(content)||/若|如果|那么|则/.test(effect))return
  const operands=(text&&text+'时'===content?text:content).split(/并且|而且|且/).map(s=>s.trim())
  if(operands.some(k=>!k)||new Set(operands).size!==operands.length)return
  // Even when an action also appears in the premise, we need a complete,
  // ordered copy in the consequent. Never rewrite the model's actions.
  let from=0
  for(const action of b.actions){
    const pos=effect.indexOf(action,from)
    if(pos<0)return
    from=pos+action.length
  }
  if(b.cleanup&&b.cleanup!==b.actions.at(-1)&&!effect.includes(b.cleanup,from))return
  return {...b,condition:{op:'all',keys:operands,text:text||premise}}
}

// Only called on new replies. An optional precomputed excerpt restricts
// split lines and linked events to the same evidence as checkedEntry.
export function repairBehaviors(entry,lines,{start=entry.line,excerpt=lines.slice(start-1,entry.end),excluded=excludedLines(lines)}={}){
  const behaviors=[],notes=[]
  if(!Array.isArray(entry.behaviors))return {behaviors,notes}
  for(const [index,b] of entry.behaviors.entries()){
    const skip=reason=>notes.push('第 '+entry.line+' 行条目的第 '+(index+1)+' 条行为'+reason+'，已跳过该行为。')
    if(!validBehavior(b)){
      skip('格式无效')
      continue
    }
    const line=excerpt[b.line-start]
    if(!line||excluded[b.line-1]||!lines[b.line-1]?.includes(line)){
      skip('超出本条有效摘录')
      continue
    }
    let candidate=b
    if(!behaviorInExcerpt(b,start,excerpt)){
      candidate=supplement(b,line,entry.name)
      // A condition in a preceding comma clause can govern a later trigger.
      // Retain the sentence as uncertain evidence, never as an unconditional effect.
      if(!candidate&&b.condition.op==='always'&&!b.condition.text&&!b.condition.keys.length&&
         b.trigger&&b.quote.startsWith(b.trigger)&&line.endsWith(b.quote)&&
         line.indexOf(b.quote)===line.length-b.quote.length){
        const before=line.slice(0,-b.quote.length).split(/[。；;！？!?]/).at(-1)
        if(/[，,]$/.test(before)&&/若|如果|仅当/.test(before))
          candidate={...b,condition:{op:'unknown',text:'',keys:[]}}
      }
      if(candidate&&!behaviorInExcerpt(candidate,start,excerpt))candidate=null
    }
    const checked=candidate&&checkedCondition(candidate,line)
    if(!checked||checked!==candidate&&(!validBehavior(checked)||!behaviorInExcerpt(checked,start,excerpt))){
      skip('原句、条件、动作顺序或引用与原文不符')
      continue
    }
    behaviors.push(checked)
  }
  behaviors.sort((a,b)=>a.line-b.line||excerpt[a.line-start].indexOf(a.quote)-excerpt[b.line-start].indexOf(b.quote))
  return {behaviors,notes}
}
