import {KEYWORD_ALIASES} from '../../../../semantic.js'
import {rankField,typeField,parseCardPrice} from './plain-card.mjs'

const price=/^(\d+|X)\s*费\s*(?:[,，]\s*)?(?:(\d+)\s*FP\s*[,，]?)?$/i
const classField=/^(?:类名|类名\/英文名|英文名|class(?:\s*name)?)\s*[:：]/i
const keyword=s=>Object.hasOwn(KEYWORD_ALIASES,s.toLowerCase())||s==='耗尽'||s==='易逝'
const inRange=n=>Number.isSafeInteger(n)&&n>=0&&n<=2147483647
// Fold width for matching only. Unlike NFKC this preserves offsets and
// never turns e.g. the list marker ① into a cost or effect value.
const narrow=s=>s.replace(/[！-～]/g,c=>String.fromCharCode(c.charCodeAt(0)-0xfee0)).replaceAll('費','费')
const arrow=text=>/^(\d+)[ \t　]*(?:[-=]>|→|⇒)[ \t　]*(\d+)(点|张)?$/.exec(narrow(text))

function suffix(raw){
  const match=/\(\s*(?:\+\s*:|升级\s*(?:[-=]>|→))[^()]+\)[。.]?\s*$/.exec(narrow(raw))
  if(!match)return
  const end=match.index+match[0].lastIndexOf(')')
  const text=raw.slice(match.index+1,end).trim().replace(/^[+＋]\s*[:：]\s*/,'')
  if(text)return {text,base:raw.slice(0,match.index).trimEnd()+raw.slice(end+1)}
}

// A parenthesis alone is not a declaration. Require a named trigger/rule
// on its own line, not a parenthesized value, example or choice.
function mechanismName(text,card){
  const match=/^(\p{L}[\p{L}·]{0,15})\s*(?:（([^（）()]+)）|\(([^（）()]+)\))(?:[。.]|\s*[:：].+)?$/u.exec(text)
  if(!match)return
  const [,name,wide,ascii]=match
  if(/^(?:触发|条件|被动|时机|阶段|分支|前提|生效|限制|第.+阶段)/.test(name))return
  if(/^(?:每回合|本回合|下回合|下一回合|每次|(?:打出|使用|回合开始|回合结束|战斗开始|战斗结束)[时后]?)$/.test(name))return
  if(name===card.name||name===card.fields.type||keyword(name)||/^(?:可使用|可以|使用后|可通过|当你|如果)/.test(name))return
  if(/提到|提及|选项|选择|卡牌|卡名|示例|说明|备注|^(?:打击|防御|攻击|技能|造成|获得|抽牌|伤害|格挡|效果|升级|机制|例如)/.test(name))return
  const rule=(wide||ascii).trim()
  if(/^(?:每(?:回合|当|次|场)|(?:打出|获得|失去|受到|使用|回合|战斗|抽到|弃置|消耗).*?[时后]|[当在].+?时|(?:若|如果).+?[，,])/.test(rule))return name
}

const actions=[
  ['damage',/^(?:对\s*(?:一名|一个)?敌人\s*)?造成\s*(\d+)(?:\s*[x×]\s*(\d+))?\s*点\s*伤害(?:\s*(\d+)\s*次)?$/i],
  ['block',/^获得\s*(\d+)\s*(?:点\s*(?:-\s*)?)?格挡$/],
  ['draw',/^抽\s*(\d+)\s*张\s*牌$/],
  ['energy',/^获得\s*(\d+)\s*(?:点\s*)?能量$/]
]

function actionValues(text){
  const clause=narrow(text).trim()
  for(const [key,pattern] of actions){
    const match=pattern.exec(clause)
    if(!match)continue
    const [,amount,multiplier,times]=match
    if(!inRange(Number(amount))||multiplier&&times)return
    if(!multiplier&&!times)return {[key]:Number(amount)}
    const hits=Number(multiplier??times)
    if(inRange(hits)&&hits>0)return {damage:Number(amount),hits}
  }
}

// Read-only observations for a mixed effect. Do not merge these numbers
// into a preset: an adjacent custom keyword can change the meaning.
export function effectChecks(effect,values){
  if(!effect)return []
  const checks=[]
  if(values.damage!=null&&values.damage!==''){
    const first=effect.split(/\r?\n/).map(s=>s.split(/[/／]{2}/,1)[0]).join('\n')
    if(/(?:^|[\n，,。．.；;：:])\s*对\s*(?:一名|一个)?敌人\s*造成/.test(first))values.target='AnyEnemy'
    else if(values.type!=='Attack'){
      for(const key of ['damage','upgradeDamage','hits'])delete values[key]
      checks.push('非攻击牌未注明伤害目标，伤害和次数仅保留在原文。')
    }
  }
  if(checks.length||['damage','draw','block','energy'].some(key=>values[key]!=null&&values[key]!==''))return checks
  const body=effect.split('\n').map(s=>s.split(/[/／]{2}/,1)[0].trim()).filter(Boolean)
  if(!body.some(s=>/伤害|格挡|抽.*牌|能量/.test(s)&&/[XＸ\d０-９一二三四五六七八九十]/i.test(s)))return []
  const reason=body.some(s=>/若|如果|每当|每回合|下回合|选择|选项|二选一|否则|或|触发|随机|所有|战斗开始|不能|[时后][,，：:]|(?:才|则|不)造成/.test(s))
  if(!reason){
    for(const line of body){
      const n=actionValues((suffix(line)?.base??line).replace(/[。.]$/,''))
      if(!n)continue
      if(n.damage!=null)checks.push(n.hits?'每次 '+n.damage+' 点伤害 × '+n.hits+' 次':'伤害 '+n.damage+' 点')
      if(n.draw!=null)checks.push('抽 '+n.draw+' 张牌')
      if(n.block!=null)checks.push('格挡 '+n.block+' 点')
      if(n.energy!=null)checks.push('获得 '+n.energy+' 点能量')
    }
  }
  if(checks.length)return ['混合效果中的独立语句：'+checks.slice(0,4).join('；')+'。数值未自动填入。']
  return [reason?'含条件、选项或特殊目标，未按固定效果填入数值。':'数值或升级关系不明确，保留原句核对。']
}

// A hit count competes with a damage value for the same annotation, but
// pending fields have no upgradeHits. Never reinterpret it as damage.
function applyUpgrade(scope,text,changes){
  const change=arrow(text)
  if(!change)return keyword(text)
  const matches=Object.keys(scope).filter(key=>scope[key]===Number(change[1]))
  const [key]=matches,value=Number(change[2])
  if(matches.length!==1||key==='hits'||!inRange(value))return false
  if(change[3]&&change[3]!== (key==='draw'?'张':'点'))return false
  changes['upgrade'+key[0].toUpperCase()+key.slice(1)]=value
  return true
}

// Stage the whole effect before detaching any annotation. A condition,
// alternative or repeated action anywhere invalidates the entire reading.
function numbers(effects,loose,noUpgrade){
  const values={},changes={},attached=[],clean=[]
  const hasTail=effects.some(e=>e.comment)
  for(const {raw,line,comment} of effects){
    const slash=raw.search(/[/／]{2}/)
    const body=slash<0?raw:raw.slice(0,slash)
    // Free-form trailing text may qualify the action. Ignore only explicit
    // notes, never an alternative or a condition after a pair of slashes.
    if(slash>=0&&!/^\s*(?:备注|注释|示例|说明)(?:[:：\s]|$)/.test(raw.slice(slash+2)))return
    const label=!clean.length&&/^\s*(?:效果|描述)\s*[:：]\s*/.exec(body)?.[0]||''
    if(!body.slice(label.length).trim()){clean.push(raw);continue}
    const parts=body.slice(label.length).split(/([,，;；]|[。．.](?!\s*[（(]))/)
    const scope={}
    for(let j=0;j<parts.length;j+=2){
      const part=parts[j]
      if(j&&j===parts.length-1&&!part.trim())break
      const change=suffix(part)
      const action=actionValues(change?change.base.trimEnd().replace(/[。．.]$/,''):part)
      if(!action||Object.keys(action).some(k=>Object.hasOwn(values,k)))return
      Object.assign(values,action)
      Object.assign(scope,action)
      if(change){
        if(noUpgrade||loose.length||comment||!applyUpgrade(action,change.text,changes))return
        parts[j]=change.base
        attached.push({line,text:change.text})
      }
    }
    if(comment&&!noUpgrade&&!loose.length)applyUpgrade(scope,comment,changes)
    clean.push(label+parts.join('')+raw.slice(body.length))
  }
  if(!Object.keys(values).length)return
  if(!noUpgrade&&!hasTail&&loose.length===1&&loose[0])applyUpgrade(values,loose[0],changes)
  return {effect:clean.join('\n'),numeric:{...values,...changes},attached}
}

export function localCardFacts(card,audit){
  const lines=card.excerpt.split('\n')
  const facts={mechanisms:[]}
  const headers=card.headerLines&&new Set(card.headerLines)
  const counts=new Set(),fp=new Set(),keywords=new Set()
  const effects=[],upgrades=[],loose=[],costNotes=[]
  const record=(i,text)=>(upgrades[i]??=[]).push(text)
  let options=false,paid=false,noUpgrade=false
  for(let i=0;i<lines.length;i++){
    let raw=lines[i]
    const slash=raw.search(/[/／]{2}/)
    const note=slash>=0&&/^\/\/\s*升级(?!\s*(?:后|时|才|版|条件))\s*:?/.exec(narrow(raw.slice(slash)))
    const comment=note&&raw.slice(slash+note[0].length).trim()
    if(note)raw=raw.slice(0,slash).trimEnd()
    const s=raw.trim()
    if(i>0&&/^(?:选项|选择|二选一)/.test(s))options=true
    const name=i&&!options&&mechanismName(s,card)
    if(name){facts.mechanisms.push({name,line:card.line+i,excerpt:lines[i]});continue}
    if(comment)record(i,comment)
    if(!s){if(comment)loose.push(comment);continue}
    if(options){effects.push({raw,line:i});continue}
    const fieldText=slash>=0&&!note?raw.slice(0,slash).trim():s
    const change=suffix(fieldText)
    const base=narrow(change?.base??fieldText)
    const declared=headers?headers.has(i):i===1
    const beforePrice=!paid&&!effects.length
    const tag=beforePrice&&card.fields.type&&/^(?:打击|防御)$/.test(s)
    const header=declared||tag||(!headers||beforePrice)&&
      (price.test(base)||s===card.fields.type||!paid&&/^\d+\s*FP$/i.test(base))
    if(!i||header){
      if(change)record(i,change.text)
      if(i&&/(?:^|[\s,])(?:无法|不能)升级(?:$|[\s,])/.test(base))noUpgrade=true
      const priceFields=i&&parseCardPrice(base)
      if(priceFields){
        paid=true
        if(priceFields.fp!=null)fp.add(Number(priceFields.fp))
        if(change)costNotes.push({base,cost:priceFields.cost,text:change.text,comment})
        continue
      }
      if(i&&/^(?:初始|基础|普通|常见|罕见|稀有|远古|先古|白卡|蓝卡|金卡|事件|衍生|状态|诅咒|任务)\s*,/.test(base)){
        for(const tag of base.split(',').slice(1).map(s=>s.trim()))if(keyword(tag))keywords.add(tag)
        continue
      }
      const count=/[x×*]\s*(\d+)$/i.exec(base)
      if(count)counts.add(Number(count[1]))
      if(!i)continue
      const fields=base.replace(/^费用\s*:\s*(\d+|X)(?=[\s,、/])/i,'$1费')
        .replace(/^(攻击牌?|技能牌?|能力牌?|状态牌?|诅咒|任务)[/,]*(?=[\dX])/i,'$1 ')
        .replace(/(费|FP)(?=攻击|技能|能力|状态|诅咒|任务|[/、])/i,'$1 ')
      const fee=/(?:^|[\s,])(\d+|X)\s*费/i.exec(fields)
      if(fee||/^\d+\s*FP$/i.test(fields))paid=true
      for(const match of fields.matchAll(/(?:^|[\s,费])(\d+)\s*FP(?=$|[\s,×*])/gi))fp.add(Number(match[1]))
      for(const tag of base.split(/[\s,]+/))if(keyword(tag))keywords.add(tag)
      if(change&&fee)costNotes.push({base,cost:fee[1],text:change.text,comment})
      continue
    }
    if(classField.test(s)||rankField.test(s)||typeField.test(s))continue
    if(change&&!change.base&&s===fieldText){
      record(i,change.text)
      // A detached parenthesis may belong to the price rather than the
      // effect. Keep it for review and veto any competing global arrow.
      if(!keyword(change.text))loose.push(null)
      continue
    }
    if(keyword(s))keywords.add(s)
    else effects.push({raw,line:i,comment})
  }
  const [count]=counts,[value]=fp
  if(counts.size===1&&inRange(count)&&count>0)facts.quantity=count
  if(fp.size===1&&inRange(value))facts.fpCost=value
  if(audit)Object.assign(audit,{lines:effects,loose,noUpgrade})
  if(keywords.size)facts.keywords=[...keywords]
  if(effects.length){
    const looseArrow=loose.length===1&&loose[0]&&arrow(loose[0])
    const priceConflict=looseArrow&&!looseArrow[3]&&[facts.fpCost,card.fields.cost].some(x=>Number(x)===Number(looseArrow[1]))
    // Preserve the literal observation. Withhold an ambiguous change in
    // the later review step, even if it is the only numeric action here.
    if(audit&&priceConflict)audit.priceConflict=true
    const parsed=/[,，、;；]\s*$/.test(effects.at(-1).raw)?null:numbers(effects,loose,noUpgrade)
    facts.effect=parsed?.effect??effects.map(e=>e.raw).join('\n')
    if(parsed){
      facts.numeric=parsed.numeric
      for(const {line,text} of parsed.attached)record(line,text)
    }
  }
  if(upgrades.length)facts.upgrade=upgrades.flat().join('\n')
  // A number on the price line never changes a matching draw/damage value.
  if(!noUpgrade&&costNotes.length===1&&!costNotes[0].comment){
    const [{base,cost,text}]=costNotes
    const change=arrow(text)
    if(change&&!change[3]&&change[1]===cost&&cost===narrow(String(card.fields.cost))&&
      base.match(/\d+/g)?.length===1&&inRange(Number(cost))&&inRange(Number(change[2]))){
      facts.numeric={...facts.numeric,costUpgrade:Number(change[2])}
    }
  }
  return facts
}
