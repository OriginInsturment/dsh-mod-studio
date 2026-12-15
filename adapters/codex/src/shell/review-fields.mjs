import {CARD_RARITIES,CARD_TARGETS,CARD_TYPES,KIND_REQUIREMENTS,RELIC_RARITIES,
  parseAmount,parseDesignText} from '../../../../design.js'
import {EFFECT_ACTIONS,EFFECT_TARGETS,KEYWORD_ALIASES,POWER_ALIASES,parseEffectText,parseUpgradeText} from '../../../../semantic.js'
import {actions,cardIssue} from './content-model.mjs'

const options=map=>[...new Set(Object.values(map))]
const text=(key,label)=>({key,label,type:'text'})
const number=(key,label)=>({key,label,type:'number'})
const select=(key,label,options)=>({key,label,type:'select',options})
const json=(key,label)=>({key,label,type:'json'})
const description=text('description','描述')
const semantic=json('semanticEffects','其他效果')
const relicEffects=['draw','energy','block','heal','maxhp','gold','power','none']
const fields={
  cards:[{key:'cost',label:'费用',type:'cost'},select('type','类型',options(CARD_TYPES)),
    select('rarity','稀有度',options(CARD_RARITIES)),select('target','目标',options(CARD_TARGETS)),
    number('costUpgrade','升级后费用'),number('damage','伤害'),number('upgradeDamage','升级后伤害'),
    number('hits','攻击次数'),number('block','格挡'),number('upgradeBlock','升级后格挡'),
    number('draw','抽牌'),number('upgradeDraw','升级后抽牌'),number('energy','能量'),number('upgradeEnergy','升级后能量'),
    json('powers','施加状态'),json('keywords','关键词'),json('upgradeKeywordsAdded','升级新增关键词'),
    json('upgradeKeywordsRemoved','升级移除关键词'),semantic,text('customText','额外文本'),description],
  character:[number('maxHp','最大生命'),number('startingGold','初始金币'),
    select('gender','性别',['Feminine','Masculine','Neutral']),text('color','颜色'),description],
  relics:[select('rarity','稀有度',options(RELIC_RARITIES)),select('timing','触发时机',['pickup','combat-victory','turn-start']),
    select('effect','效果',relicEffects),number('value','效果数值'),text('powerName','状态类名'),semantic,text('flavor','风味'),description],
  potions:[select('rarity','稀有度',['Common','Uncommon','Rare']),select('usage','使用方式',['CombatOnly','AnyTime','Automatic','None']),
    select('target','目标',['Self','AnyEnemy','AllEnemies','None']),number('cards','抽牌'),number('energy','能量'),number('heal','回复生命'),semantic,description],
  powers:[description,select('powerType','状态类型',['Buff','Debuff','None']),select('stackType','叠层方式',['Counter','Single','None']),
    select('instanceType','实例类型',['Instanced','None']),text('smartDescription','智能描述'),text('remoteDescription','多人描述')],
  events:[text('description','事件文本'),text('act','幕'),json('stages','页面与选项')],
  enchantments:[description,text('extraText','附魔文本'),select('showAmount','显示数值',['是','否'])]
}
export function pendingFields(entry){
  const {kind}=entry
  if(!Object.hasOwn(fields,kind))throw Error('未知待补全类型。')
  const required=new Set(['className',...KIND_REQUIREMENTS[kind].map(f=>f.key)])
  if(kind==='relics')required.add('timing')
  const item=entry.item||entry
  const counts=kind==='cards'&&item.modelEvidence?.version===2
  return [text('className','类名'),...(counts?[number('starterCount','起始牌数量')]:[]),...fields[kind]].map(f=>({...f,required:required.has(f.key)}))
}
const present=x=>x!==null&&x!==undefined&&x!==''
const plain=x=>x!==null&&typeof x==='object'&&!Array.isArray(x)
export const identifier=x=>typeof x==='string'&&/^[A-Za-z_]\w*$/.test(x)
const integer=(x,min=0)=>Number.isSafeInteger(x)&&x>=min&&x<=2147483647
const str=x=>String(x??'').trim()
const lookup=(map,key)=>Object.hasOwn(map,str(key).toLowerCase())?map[str(key).toLowerCase()]:undefined
const amount=x=>/^[0-9０-９零〇一二两三四五六七八九十百]+$/.test(str(x))?parseAmount(x):undefined
const own=(value,keys)=>plain(value)&&Object.keys(value).every(k=>keys.includes(k))
const validText=x=>typeof x==='string'&&x.length<=65536

// A synthetic category heading is a parsing aid, not independent evidence of kind.
// Inspect the author's fields before intersecting them with the AI's claims.
const kindMarkers={
  cards:['cost','keywords','upgrade'],character:['maxHp','startingGold','gender','color'],
  powers:['powerType','stackType','instanceType','smartDescription','remoteDescription'],
  potions:['usage','cards','energy','heal'],events:['act','options','story'],
  enchantments:['extraText','showAmount'],relics:['timing','flavor']
}
export function kindMismatch(kind,fields){
  if(Object.entries(kindMarkers).some(([k,keys])=>k!==kind&&keys.some(key=>str(fields[key]))))return true
  if(fields.rarity&&!['cards','relics','potions'].includes(kind))return true
  return str(fields.type).split('\n').some(value=>{
    if(lookup(CARD_TYPES,value))return kind!=='cards'
    if(/^(?:增益|减益|正面|负面|Buff|Debuff)$/i.test(value.trim()))return kind!=='powers'
    return false
  })
}

function validStages(stages,draft=false){
  if(!Array.isArray(stages))return false
  const ids=new Set(stages.map(s=>s?.id))
  return stages.length>0&&ids.size===stages.length&&stages[0]?.id==='INITIAL'&&!stages[0].terminal&&
    stages.every(s=>own(s,['id','title','description','options','terminal'])&&identifier(s.id)&&validText(s.title)&&s.title.trim()&&
      validText(s.description)&&typeof s.terminal==='boolean'&&Array.isArray(s.options)&&(s.terminal?!s.options.length:draft||s.options.length>0)&&
      new Set(s.options.map(o=>o?.id)).size===s.options.length&&s.options.every(o=>own(o,['id','title','description','target'])&&
        identifier(o.id)&&validText(o.title)&&o.title.trim()&&validText(o.description)&&(ids.has(o.target)||draft&&o.target==='')))
}
function validList(key,list){
  if(!Array.isArray(list))return false
  if(key==='stages')return validStages(list)
  if(key==='powers')return list.every(p=>own(p,['name','amount','upgrade','target'])&&identifier(p.name)&&integer(p.amount,1)&&
    integer(p.upgrade)&&['card','self','enemy',...EFFECT_TARGETS].includes(p.target))
  if(key==='semanticEffects')return list.every(e=>own(e,['action','amount','power','target','times'])&&
    EFFECT_ACTIONS.includes(e.action)&&integer(e.amount,1)&&EFFECT_TARGETS.includes(e.target)&&
    (e.times===undefined||integer(e.times,1))&&(e.action==='power'?identifier(e.power):e.power===undefined))
  return list.every(x=>Object.values(KEYWORD_ALIASES).includes(x))&&new Set(list).size===list.length
}

// Blank progress is distinct from zero. Only the fields defined above can be supplied by a form.
function read(f,input,allowDraft=false){
  const {key,type}=f
  if(typeof input==='string'&&!input.trim())return ''
  if(type==='text'&&validText(input)){
    if(key==='className'||key==='powerName')return identifier(input)?input:undefined
    if(key==='color'&&!/^#[a-f0-9]{6}$/i.test(input))return
    return input
  }
  if(type==='select'&&f.options.includes(input))return input
  if(type==='cost'&&typeof input==='string'&&/^x$/i.test(input.trim()))return 'X'
  if(type==='cost'||type==='number'){
    const n=typeof input==='string'&&/^\d+$/.test(input.trim())?Number(input):input
    if(key==='starterCount')return integer(n,1)&&n<=999?n:undefined
    if(integer(n,['maxHp','hits','value'].includes(key)?1:0))return n
  }
  if(type==='json'){
    const list=typeof input==='string'?JSON.parse(input):input
    if(validList(key,list)||allowDraft&&key==='stages'&&validStages(list,true))return list
  }
}

// Model output consists only of literal, line-checked field values. No code
// identifiers, generated effects, preset objects or links cross this boundary.
const keywordFields=['keywords','upgradeKeywordsAdded','upgradeKeywordsRemoved']
export function modelFields(kind){
  if(!Object.hasOwn(fields,kind))return []
  return fields[kind].filter(f=>f.key!=='powerName'&&(f.type!=='json'||keywordFields.includes(f.key)))
}
const modelAliases={
  type:{...CARD_TYPES,打击:'Attack',防御:'Skill'},
  target:CARD_TARGETS,gender:{男:'Masculine',女:'Feminine',中性:'Neutral'},
  powerType:{增益:'Buff',减益:'Debuff',正面:'Buff',负面:'Debuff',无:'None'},
  stackType:{单层:'Single',不叠加:'Single',层数:'Counter',叠加:'Counter',无:'None'},
  instanceType:{独立:'Instanced',独立实例:'Instanced',无:'None'},
  timing:{拾取:'pickup',拾取时:'pickup',获得时:'pickup',战斗胜利:'combat-victory',战斗胜利时:'combat-victory',回合开始:'turn-start',回合开始时:'turn-start',每回合开始时:'turn-start'},
  effect:{抽牌:'draw',能量:'energy',格挡:'block',回复生命:'heal',生命上限:'maxhp',金币:'gold',施加状态:'power',无效果:'none'},
  usage:{战斗中:'CombatOnly',随时:'AnyTime',自动:'Automatic',无:'None'},
  showAmount:{是:'是',否:'否',true:'是',false:'否',1:'是',0:'否'}
}
const cardRanks={...CARD_RARITIES,初始:'Basic',白:'Common',蓝:'Uncommon',金:'Rare',
  白卡:'Common',蓝卡:'Uncommon',金卡:'Rare',白色:'Common',蓝色:'Uncommon',金色:'Rare'}
export function modelValue(kind,field,literal){
  if(kind==='cards'&&keywordFields.includes(field.key)&&literal==='无法被打出')return 'Unplayable'
  if(kind==='cards'&&field.key==='rarity'&&literal==='先古')return 'Ancient'
  if(field.type==='json')return lookup(KEYWORD_ALIASES,literal)
  const aliases=field.key==='rarity'?(kind==='relics'?RELIC_RARITIES:cardRanks):modelAliases[field.key]
  return read(field,aliases?lookup(aliases,literal)??literal:literal)
}

// Exclude random editor row UIDs and image paths from comparison. Never attach by array position.
function stageValues(stages){
  // INITIAL body is a separate review field; the options group cannot supply or replace it.
  return stages.map(({id,title,description='',terminal=false,options=[]})=>({id,title,description:id==='INITIAL'?'':description,terminal,
    options:options.map(o=>({id:o.id,title:o.title,description:o.description||'',target:o.target}))}))
}
function applyStages(stages,previous=[]){
  return stages.map(stage=>{
    const old=previous.find(s=>s.id===stage.id)
    const description=stage.id==='INITIAL'?old?.description||'':stage.description
    return {...old,...stage,description,uid:old?.uid||stage.id,options:stage.options.map(o=>{
      const prior=old?.options?.find(x=>x.id===o.id)
      return {...prior,...o,uid:prior?.uid||stage.id+'-'+o.id}
    })}
  })
}

// The semantic parser also recognizes fragments, supplies missing quantities and merges
// repeats. Only accept a whole affirmative clause with its own quantity and supported target.
const clauses=text=>str(text).split(/[，,。；;\n、]/).map(s=>s.trim()).filter(Boolean)
const uncertain=/(?:不会|不再|不能|可能|如果|若|或者?|否则|随机选择|待定|假如|除非|\b(?:if|or|not|maybe|unless)\b)/i
const verbAmount=/^(造成|获得|抽|施加|给予|回复|恢复|治疗|增加|提高|失去|铸造|召唤|deal|deals|gain|draw|apply|inflict|heal|lose|forge|summon)\s*([0-9０-９一二两三四五六七八九十百]+)\s*(?:点|层|枚|个|pts?|stacks?)?\s*(.*)$/i
const units={
  damage:/^(?:伤害|damage)(?:\s*([0-9０-９零〇一二两三四五六七八九十百]+)\s*(?:次|times?|hits?))?$/i,
  draw:/^(?:张牌?|cards?)$/i,block:/^(?:格挡|block)$/i,energy:/^(?:能量|energy)$/i,
  stars:/^(?:星星?|stars?)$/i,heal:/^(?:生命|hp|health)$/i,losehp:/^(?:生命|hp|health)$/i,
  gold:/^(?:金币|gold)$/i,maxhp:/^(?:最大生命|max(?:imum)?\s*hp)$/i,forge:/^$/,summon:/^$/
}
function checkedEffect(text){
  const target=/^对(所有敌人|全体敌人|随机敌人|一名敌人|任意敌人|敌人|所有友方|一名友方|任意友方|任意玩家|自身|自己|奥斯提)\s*/.exec(text)
  const part=target?text.slice(target[0].length):text
  const match=verbAmount.exec(part)
  if(!match)return
  const effects=parseEffectText(part).effects
  const e=effects[0]
  if(effects.length!==1||!integer(e.amount,1)||e.amount!==amount(match[2]))return
  if(e.action==='power'){
    if(lookup(POWER_ALIASES,match[3])!==e.power.replace(/Power$/,''))return
  }else{
    const unit=units[e.action]?.exec(match[3])
    if(!unit)return
    // The semantic layer elides both 0 and 1. Read the original count so that
    // explicit 1 can replace a prior multi-hit value, and 0 is never imported as 1.
    if(e.action==='damage'&&unit[1]!==undefined){
      e.times=amount(unit[1])
      if(!integer(e.times,1))return
    }
  }
  if(target){
    if(!['damage','power'].includes(e.action))return
    e.target=lookup(CARD_TARGETS,target[1])
    if(!e.target)return
  }
  return {effect:e,target:target&&e.target}
}
export function relicProseAction(clause,value){
  const effect=checkedEffect(clause)?.effect
  if(effect?.target==='Self'&&effect.amount===value&&relicEffects.includes(effect.action)&&effect.action!=='power')
    return effect.action
}
function checkedEffects(kind,raw,out){
  let text=raw.effect||(kind==='cards'&&raw.description)
  if(!text)return []
  if(uncertain.test(text)){
    out.issue='效果含否定、条件或多个备选，请明确后重新提取。'
    return []
  }
  if(kind==='relics')text=text.replace(/^(?:(?:每回合开始|每个回合开始|回合开始|战斗结束|战斗胜利|拾取)(?:时)?|获得时)[\s：:，,]*/,'')
  const effects=[],parts=clauses(text)
  for(const clause of parts){
    const check=checkedEffect(clause)
    if(!check){
      if(parseEffectText(clause).effects.length||parts.length>1||/(?:伤害|damage)\s*[0０零〇]+\s*(?:次|times?|hits?)/i.test(clause))
        out.issue='效果数量、目标或表达不明确，请先核对：'+clause
      continue
    }
    const {effect:e,target}=check
    if(target&&e.action==='damage'){
      if(kind==='relics'||raw.target&&!out.target||out.target&&out.target!==target){
        out.issue='效果目标与目标字段冲突，或当前类型不支持该目标，请先核对。'
        continue
      }
      out.target=target
    }
    if(e.action==='power'&&!target){
      if(/^(?:施加|给予|apply|inflict)/i.test(clause)){
        if(kind==='cards')e.target='card'
        else if(kind==='potions'&&out.target)e.target=out.target
        else {out.issue='施加状态的目标不明确，请先核对。';continue}
      }
    }
    const old=effects.find(x=>x.action===e.action&&x.power===e.power)
    if(old){
      if(kind!=='potions'||old.amount!==e.amount||old.target!==e.target)
        out.issue='同一效果有多次表述，请核对数值与目标。'
      continue
    }
    effects.push(e)
  }
  return effects
}

function cardSource(raw,out,effects){
  out.type=lookup(CARD_TYPES,raw.type)
  out.cost=/^x$/i.test(raw.cost)?'X':amount(raw.cost)
  const text=raw.effect||raw.description
  if(text&&!effects.length&&!raw.description)out.customText=text
  for(const [key] of Object.entries(actions)){
    const matches=effects.filter(e=>e.action===key)
    if(matches.length===1)out[key]=matches[0].amount
  }
  const damage=effects.find(e=>e.action==='damage')
  if(damage?.times)out.hits=damage.times
  const powers=effects.filter(e=>e.action==='power')
  if(powers.length){
    out.powers=powers.map(e=>({name:e.power.replace(/Power$/,''),amount:e.amount,upgrade:0,
      target:e.target===out.target?'card':e.target}))
  }
  const rest=effects.filter(e=>!Object.hasOwn(actions,e.action)&&e.action!=='power')
  if(rest.length)out.semanticEffects=rest
  if(raw.keywords){
    const keys=raw.keywords.split(/[，,。;；、\s]+/).filter(Boolean).map(k=>lookup(KEYWORD_ALIASES,k))
    if(keys.length&&keys.every(Boolean))out.keywords=[...new Set(keys)]
  }
  if(!raw.upgrade)return
  if(uncertain.test(raw.upgrade)){out.issue='升级有备选或条件，请先明确数值。';return}
  // "伤害 +3" is relative; "造成 12 点伤害" is already an absolute post-upgrade value.
  const labels={cost:'费用|费|cost',damage:'伤害|damage',draw:'抽牌|抽|draw',block:'格挡|block',energy:'能量|energy'}
  for(const clause of clauses(raw.upgrade)){
    const keyword=/^(?:获得|添加|失去|移除|gain|lose|remove)\s*(?:关键词)?\s*(\S+)$/i.exec(clause)
    if(keyword&&lookup(KEYWORD_ALIASES,keyword[1])){
      const u=parseUpgradeText(clause)
      if(u.addedKeywords.length)(out.upgradeKeywordsAdded??=[]).push(...u.addedKeywords)
      if(u.removedKeywords.length)(out.upgradeKeywordsRemoved??=[]).push(...u.removedKeywords)
      continue
    }
    const effect=checkedEffect(clause)
    let key=effect?.effect.action,value=effect?.effect.amount
    if(!effect)for(const [field,label] of Object.entries(labels)){
      const explicit=new RegExp('^(?:'+label+')\\s*(变为|改为|降至|提高至|[+:：＋－-])?\\s*([0-9０-９零一二两三四五六七八九十百]+)$','i').exec(clause)
      if(!explicit)continue
      key=field
      value=amount(explicit[2])
      if(['+','＋','-','－'].includes(explicit[1]))
        value=integer(out[key])?out[key]+value*(['-','－'].includes(explicit[1])?-1:1):undefined
      break
    }
    const dest=key==='cost'?'costUpgrade':actions[key]?.[1]
    const times=effect?.effect.times
    if(!dest||!integer(value)||present(out[dest])||effect?.target&&effect.target!==out.target||
      times!==undefined&&times!==damage?.times){
      out.issue='升级数量或目标不明确，请先核对：'+clause
      continue
    }
    out[dest]=value
  }
}
function relicSource(raw,out,effects){
  const timing=raw.timing||raw.effect||''
  if(/拾取|获得时|pickup|when obtained/i.test(timing))out.timing='pickup'
  else if(/战斗结束|战斗胜利|victory|combat end/i.test(timing))out.timing='combat-victory'
  else if(/回合开始|turn[ -]start|每回合/i.test(timing))out.timing='turn-start'
  const primary=effects.find(e=>relicEffects.includes(e.action))
  if(primary){
    // The existing relic generator always lowers the primary effect to Self.
    if(primary.target!=='Self'||raw.target&&out.target!=='Self'){
      out.issue='遗物主效果只能指向自身，不能按原目标导入，请核对设计。'
      return
    }
    out.effect=primary.action
    out.value=primary.amount
    if(primary.power)out.powerName=primary.power.replace(/Power$/,'')
    if(effects.length>1)out.semanticEffects=effects.filter(e=>e!==primary)
  }else if(/^无效果$|^none$/i.test(raw.effect))out.effect='none'
  else if(raw.effect)out.description=raw.effect
}
function potionSource(raw,out,effects){
  out.usage=lookup({'战斗中':'CombatOnly','随时':'AnyTime','自动':'Automatic','无':'None'},raw.usage)||raw.usage
  const map={draw:'cards',energy:'energy',heal:'heal'}
  for(const key of Object.values(map))out[key]=amount(raw[key])
  const rest=[]
  for(const e of effects){
    if(map[e.action]){
      const key=map[e.action]
      if(present(raw[key])&&out[key]!==e.amount){
        delete out[key]
        out.issue='药水效果与单独数值不一致，请先统一后重新提取。'
      }else out[key]=e.amount
    }
    else rest.push(e)
  }
  if(rest.length)out.semanticEffects=rest
  if(raw.effect&&!effects.length)out.description=raw.effect
}

// "source" is recomputed from the selected document, not the supplied candidate's preset/effects.
// The parser's optional defaults never enter the baseline. Both source and explicit fields must agree.
export function sourceValues(item,source){
  const {kind}=item,claimed=item.candidate?.fields
  const raw={}
  for(const [key,value] of Object.entries(source?.fields||{})){
    if(str(value)&&plain(claimed)&&Object.hasOwn(claimed,key)&&str(claimed[key])===str(value))raw[key]=str(value)
  }
  const out={...raw,issue:''}
  out.rarity=lookup(kind==='relics'?RELIC_RARITIES:CARD_RARITIES,raw.rarity)
  out.target=lookup(CARD_TARGETS,raw.target)
  const effects=['cards','relics','potions'].includes(kind)?checkedEffects(kind,raw,out):[]
  if(kind==='cards')cardSource(raw,out,effects)
  if(kind==='relics')relicSource(raw,out,effects)
  if(kind==='potions')potionSource(raw,out,effects)
  if(kind==='character'){
    out.maxHp=amount(raw.maxHp)
    out.startingGold=amount(raw.startingGold)
    out.gender=lookup({男:'Masculine',女:'Feminine',中性:'Neutral'},raw.gender)||raw.gender
  }
  if(kind==='powers'){
    const t=raw.powerType||raw.type
    out.powerType=lookup({增益:'Buff',减益:'Debuff',正面:'Buff',负面:'Debuff',无:'None'},t)||t
    out.stackType=lookup({单层:'Single',不叠加:'Single',层数:'Counter',叠加:'Counter',无:'None'},raw.stackType)||raw.stackType
    out.instanceType=lookup({独立:'Instanced',独立实例:'Instanced',无:'None'},raw.instanceType)||raw.instanceType
  }
  if(kind==='events'){
    out.description=raw.description||raw.story
    if(raw.options){
      const checked=parseDesignText('## 事件\n### Example\n选项：'+raw.options.replaceAll('\n','；')).candidates[0]
      const stages=checked?.preset.stages
      if(stages?.[0].options.some(o=>o.id!=='LEAVE'||o.description))out.stages=stageValues(stages)
    }
  }
  if(kind==='enchantments'&&raw.showAmount)out.showAmount=lookup({是:'是',否:'否',true:'是',false:'否',1:'是',0:'否'},raw.showAmount)
  const values={}
  for(const field of pendingFields(item)){
    if(field.type==='json'&&!Array.isArray(out[field.key]))continue
    const value=read(field,out[field.key])
    if(present(value))values[field.key]=value
  }
  return {values,issue:out.issue}
}

export function currentValues(kind,preset){
  if(!preset)return {}
  const values={}
  for(const {key} of pendingFields({kind}))values[key]=preset[key]??''
  if(kind==='cards'){
    if(integer(preset.starterCount,1))values.starterCount=preset.starterCount
    values.cost=preset.costX?'X':preset.cost??''
    values.costUpgrade=!preset.costX&&integer(preset.cost)&&preset.costUpgrade?preset.cost+preset.costUpgrade:''
    for(const [key,[,upgrade,flag]] of Object.entries(actions)){
      if(flag&&preset[flag]===false||!flag&&!preset[key]&&!preset[upgrade])values[key]=''
      values[upgrade]=preset[upgrade]?(preset[key]??0)+preset[upgrade]:''
    }
  }
  if(kind==='events'&&Array.isArray(preset.stages))values.stages=stageValues(preset.stages)
  if(kind==='enchantments'&&typeof preset.showAmount==='boolean')values.showAmount=preset.showAmount?'是':'否'
  return values
}

// These are only storage defaults for a new preset, not evidence and not values for a pending form.
const defaults={
  cards:{rarity:'Common',cost:null,costX:false,costUpgrade:0,hasAttack:false,damage:0,hits:1,upgradeDamage:0,
    hasBlock:false,block:0,upgradeBlock:0,draw:0,upgradeDraw:0,energy:0,upgradeEnergy:0,
    keywords:[],upgradeKeywordsAdded:[],upgradeKeywordsRemoved:[],powers:[],semanticEffects:[],dynamicVars:[],hoverTips:[],
    pool:'',starter:false,starterCount:1,customText:'',portrait:'',frame:'',descriptionManual:false},
  relics:{pool:'',starter:false,shop:true,hoverTips:[],dynamicVars:[],semanticEffects:[],descriptionManual:false},
  potions:{usage:'CombatOnly',target:'Self',cards:0,energy:0,heal:0,semanticEffects:[],descriptionManual:false},
  character:{gender:'Neutral',color:'#8d7bff',cardPool:'',relicPool:'SharedRelicPool',potionPool:'SharedPotionPool'},
  powers:{powerType:'Buff',stackType:'Counter',instanceType:'None'},
  events:{descriptionManual:true,act:'Glory',backgroundMode:'image'},
  enchantments:{descriptionManual:true,showAmount:true}
}
function cardPreset(p,values,missing){
  const {cost,costUpgrade}=values
  p.costX=cost==='X'
  p.cost=p.costX?1:present(cost)?cost:null
  if(p.costX&&present(costUpgrade))missing.push('X 费不能设置升级后费用')
  p.costUpgrade=present(costUpgrade)&&integer(cost)?costUpgrade-cost:0
  p.target??=p.type==='Attack'?'AnyEnemy':'Self'
  for(const [key,[,upgrade,flag]] of Object.entries(actions)){
    if(!present(values[key])&&!present(values[upgrade]))continue
    if(flag)p[flag]=true
    p[key]=values[key]||0
    p[upgrade]=present(values[upgrade])?values[upgrade]-p[key]:0
  }
  const issue=cardIssue(p)
  if(issue)missing.push(issue)
}
function stageIssue(stages){
  const forward=new Map(),backward=new Map(stages.map(s=>[s.id,[]]))
  for(const s of stages){
    forward.set(s.id,s.options.map(o=>o.target))
    for(const o of s.options)backward.get(o.target).push(s.id)
  }
  function reachable(graph,seeds){
    const seen=new Set(seeds)
    for(const id of seen)for(const next of graph.get(id))seen.add(next)
    return seen.size===graph.size
  }
  if(!reachable(forward,['INITIAL']))return '未连接的阶段'
  if(!reachable(backward,stages.filter(s=>s.terminal).map(s=>s.id)))return '阶段出口'
}

function eventPreset(p,values,previous,missing,allowDraft){
  if(allowDraft&&!present(values.stages)){missing.push('阶段去向');return}
  if(present(values.stages)){
    if(!validStages(values.stages)){
      if(!allowDraft||!validStages(values.stages,true)){missing.push('页面与选项');return}
      missing.push('阶段去向')
    }else if(allowDraft){
      const issue=stageIssue(values.stages)
      if(issue)missing.push(issue)
    }
    if(JSON.stringify(values.stages)!==JSON.stringify(stageValues(previous?.stages||[])))
      p.stages=applyStages(values.stages,previous?.stages)
  }
  if(!p.stages?.length){
    // Match the content editor's two-page event shell without copying generated random UIDs.
    const starter=parseDesignText('## 事件\n### Example').candidates[0]
    p.stages=applyStages(stageValues(starter.preset.stages))
  }
  if(!previous||!previous.stages?.length||p.stages[0].description===previous.description)
    p.stages[0]={...p.stages[0],description:p.description}
}

export function materialize({kind,name,item},values,previous){
  const missing=[]
  const p=previous?structuredClone(previous):{title:name,description:'',enabled:true,...structuredClone(defaults[kind])}
  for(const f of pendingFields({kind,item})){
    const value=values[f.key]
    if(!present(value)){
      if(f.required)missing.push(f.label)
      continue
    }
    // Existing lists may include custom keywords, links or editor metadata not produced by this importer.
    if(f.type!=='json'&&!present(read(f,value)))missing.push(f.label)
    if(f.key==='stages')continue
    p[f.key]=f.key==='showAmount'?value==='是':value
  }
  if(kind==='cards')cardPreset(p,values,missing)
  if(item?.modelEvidence?.version===2&&['cards','relics','potions'].includes(kind)&&
     present(values.description)&&values.description!==previous?.description)p.descriptionManual=true
  if(kind==='events')eventPreset(p,values,previous,missing,!!item?.eventParts)
  if(kind==='relics'){
    if(p.effect&&p.effect!=='none'&&!integer(p.value,1))missing.push('效果数值')
    if(p.effect==='power'&&!identifier(p.powerName))missing.push('状态类名')
  }
  if(kind==='potions'&&!['cards','energy','heal'].some(k=>integer(p[k],1))&&!p.semanticEffects?.length)missing.push('效果')
  return {values,preset:p,missing:[...new Set(missing)]}
}

export function resolvePending(entry,patch={}){
  const schema=pendingFields(entry)
  if(!own(patch,schema.map(f=>f.key)))throw Error('待补全字段无效。')
  const values={}
  for(const f of schema){
    const raw=Object.hasOwn(patch,f.key)?patch[f.key]:entry.values[f.key]??''
    let value
    try{value=read(f,raw,!!entry.item?.eventParts)}catch{ /* Field-specific error also covers invalid JSON. */ }
    if(value===undefined)throw Error(f.label+'格式无效。')
    values[f.key]=value
  }
  const resolved=materialize(entry,values)
  resolved.preset.uid=entry.id
  return resolved
}
