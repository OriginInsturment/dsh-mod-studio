import {fileKey} from './model.mjs'

export const titles={cards:'卡牌',powers:'状态',relics:'遗物',potions:'药水',events:'事件',enchantments:'附魔',keywords:'关键词',tips:'提示',variables:'动态数值'}
export const targetFile=(kind,item)=>'Scripts/'+kind[0].toUpperCase()+kind.slice(1)+'/'+item.className+'.cs'
export function libraryRows(kind,drafts,project,conflicts=[]){
  const code=new Map(),files=new Map()
  const sources=[...new Map((project[kind]||[]).map(item=>[JSON.stringify([item.namespace,item.className]),item])).values()]
  for(const item of sources){
    code.set(item.className,code.has(item.className)?null:item)
    files.set(item.file,(files.get(item.file)||0)+1)
  }
  const presets=drafts[kind]||[], names=new Set(presets.map(item=>item.className))
  const blocked=new Set(conflicts.map(fileKey))
  const row=(draft,source)=>{
    const item=draft||source
    const file=source?.file||targetFile(kind,item)
    return {item,draft,code:source,file,id:draft?.uid||'code:'+file+(files.get(file)>1?'#'+[item.namespace,item.className].filter(Boolean).join('.') : ''),conflict:!!draft&&blocked.has(item.className)||blocked.has(fileKey(file))||blocked.has(targetFile(kind,item))}
  }
  return [...presets.map(item=>row(item,code.get(item.className))),...sources.filter(item=>!names.has(item.className)||!code.get(item.className)).map(item=>row(null,item))]
}

export const actions={damage:['造成伤害','upgradeDamage','hasAttack'],block:['获得格挡','upgradeBlock','hasBlock'],draw:['抽牌','upgradeDraw'],energy:['获得能量','upgradeEnergy']}
export const appearances={pool:'奖励、商店（随卡池）',starter:'只作为起始牌',generated:'只由其他牌或效果生成'}
export function effectRows(card){
  const rows=[]
  for(const [field,[label,upgrade,flag]] of Object.entries(actions)){
    if(flag?!card[flag]:!card[field]&&!card[upgrade])continue
    const value=Number(card[field])||0
    rows.push({field,label,value,after:value+(Number(card[upgrade])||0)})
  }
  for(const [index,power] of (card.powers||[]).entries()){
    const value=Number(power.amount)||0
    rows.push({field:'power',label:power.name,index,value,after:value+(Number(power.upgrade)||0)})
  }
  return rows
}
export function patchEffect(card,row,patch){
  const {field,index}=row
  const value=Number(patch.value??row.value)
  const delta=patch.after==null?row.after-row.value:Number(patch.after)-value
  if(field==='power')return {...card,powers:patch.remove?card.powers.filter((_,i)=>i!==index):card.powers.map((power,i)=>i===index?{...power,amount:value,upgrade:delta,...patch.power}:power)}
  const [,upgrade,flag]=actions[field]
  return {...card,[field]:patch.remove?0:value,[upgrade]:patch.remove?0:delta,...(flag?{[flag]:!patch.remove}:{})}
}
export function starterRows(kind,hero,code,items){
  const key=kind==='cards'?'startingCard':'startingRelic'
  const rows=items.filter(x=>x.enabled!==false&&x.starter&&(kind==='relics'||!x.starterFor||x.starterFor===hero.className))
    .map(x=>({name:x.className,draft:x,count:kind==='cards'?x.starterCount||1:1}))
  const counts=code?.[key+'Counts']
  const existing=counts?.length?counts:(code?.[key+'s']||[]).map(name=>({name,count:1}))
  for(const x of existing){
    const name=x.name||x.className
    if(!items.some(item=>item.className===name))rows.push({name,count:x.count||1})
  }
  return rows
}
export function changeStarter(items,kind,uid,count,hero){
  return items.map(x=>x.uid!==uid?x:{...x,starter:count>0,...(kind==='cards'?{starterCount:Math.max(1,count),starterFor:count>0?hero.className:''}:{})})
}
export function designExcerpt(docs,item){
  const names=[item.title,item.label,item.fieldName,item.className].filter(Boolean)
  for(const doc of docs||[]){
    const text=String(doc.content||doc.text||'')
    for(const name of names){
      const at=text.indexOf(name)
      if(at>=0)return text.slice(Math.max(0,text.lastIndexOf('\n',at)+1),at+220).trim()
    }
  }
  return ''
}

export function termRows(kind,drafts,project){
  const key=x=>kind==='keywords'?[(x.className||x.holder),(x.fieldName||x.field||x.code)].join('.'):x.key||x.locKey
  const list=(drafts[kind]||[]).map(x=>({...x,editable:true,id:x.uid}))
  const known=new Set(list.map(key))
  for(const x of project.keywordLibrary?.[kind]||[]){
    if(x.source!=='game'&&known.has(key(x)))continue
    list.push({...x,editable:false,id:(x.source||'mod')+':'+key(x)})
  }
  return list
}
const powerKey=name=>String(name||'').split('.').at(-1).replace(/Power$/,'')
function appliesPower(item,term){
  const key=powerKey(term.className)
  return !!key&&(item.powers?.some(p=>powerKey(p.name)===key)||
    item.effect==='power'&&powerKey(item.powerName)===key||
    item.semanticEffects?.some(e=>e.action==='power'&&powerKey(e.power)===key))
}
export function powerSources(term,drafts,project){
  return ['cards','relics','powers','potions','events','enchantments'].flatMap(tab=>
    libraryRows(tab,drafts,project).filter(row=>appliesPower(row.item,term)).map(row=>({tab,id:row.id,item:row.item})))
}
export function termUsers(kind,term,drafts,project){
  if(kind==='powers')return powerSources(term,drafts,project).map(row=>row.item)
  const results=kind==='variables'&&term.uid?(drafts.keywords||[]).filter(x=>x.levelVariableUid===term.uid):[]
  const field=term.fieldName||term.field||term.code
  const holder=term.className||term.holder
  const keys=new Set([field,term.code,holder&&field&&holder+'.'+field].filter(Boolean))
  const key=term.key||term.locKey
  for(const category of ['cards','relics','powers','potions','events','enchantments']){
    for(const {item} of libraryRows(category,drafts,project)){
      const used=kind==='keywords'?['keywords','upgradeKeywordsAdded','upgradeKeywordsRemoved'].some(k=>item[k]?.some(ref=>keys.has(ref)))||item.hoverTips?.some(ref=>ref.startsWith('keyword:')&&keys.has(ref.slice(8))):
        kind==='variables'?item.dynamicVars?.some(x=>(term.className&&x.className===term.className)||(key&&(x.key===key||x.name===key))):
        item.hoverTips?.some(ref=>ref===(term.ref||'custom:'+key)||ref==='static:'+key)
      if(used)results.push(item)
    }
  }
  return results
}
export function levelVariable(keyword,uid){
  const base=keyword.className+'_'+keyword.fieldName+'Level'
  return {uid,enabled:true,className:base+'Var',key:base,label:keyword.label+'等级',value:1,description:keyword.description||''}
}
export function attachLevel(card,variable,level){
  const vars=(card.dynamicVars||[]).filter(x=>x.className!==variable.className)
  if(level!==''){
    const old=card.dynamicVars?.find(x=>x.className===variable.className)
    vars.push({className:variable.className,key:variable.key,upgrade:0,...old,value:Number(level)})
  }
  return {...card,dynamicVars:vars}
}
export function upsert(items=[],value){
  return items.some(x=>x.uid===value.uid)?items.map(x=>x.uid===value.uid?value:x):[...items,value]
}

export const unknownCost=card=>!card.costX&&(card.cost==null||String(card.cost).trim()===''||!Number.isFinite(Number(card.cost)))
export function cardEvidence(card,project){
  const structured=card.uid?card:importPreset('cards',card,{})
  const effects=effectRows(structured).length||card.semanticEffects?.length
  const status=effects?'已配置效果':(card.description||card.descriptionPlain||card.customText)?.trim()?'仅文案 · 效果需手写或配置':'未配置基础效果'
  return [unknownCost(card)&&'费用未识别',status,project.library==='none'&&'代码需手写'].filter(Boolean).join(' · ')
}

export function cardIssue(card){
  const powers=card.powers||[],targets=new Map()
  if(Object.values(actions).some(([,k])=>Number(card[k])<0)||[...powers,...(card.dynamicVars||[])].some(x=>Number(x.upgrade)<0))
    return '生成器不支持负的效果升级增量，请调整升级后的数值。费用可以降低。'
  for(const p of powers){
    const name=String(p.name||'').replace(/Power$/,'')
    const target=!p.target||p.target==='enemy'?'card':p.target==='self'?'Self':p.target
    if(targets.has(name)&&targets.get(name)!==target)return '同一状态无法生成多个目标，请统一 '+name+' 的施加目标。'
    targets.set(name,target)
  }
  const base=new Set(card.keywords||[]),added=new Set(card.upgradeKeywordsAdded||[])
  if([...added].some(x=>base.has(x))||card.upgradeKeywordsRemoved?.some(x=>!base.has(x)||added.has(x)))return '请检查冲突的关键词，升级移除的词条必须在基础卡上。'
  return ''
}

export function editKeyword(card,group,ref,add=true){
  const groups=['keywords','upgradeKeywordsAdded','upgradeKeywordsRemoved']
  const next={...card}
  for(const k of groups){
    const values=new Set(card[k]||[])
    if(add){
      if(k===group||(k==='keywords'&&group==='upgradeKeywordsRemoved'))values.add(ref)
      else values.delete(ref)
    }else if(k===group||(group==='keywords'&&k==='upgradeKeywordsRemoved'))values.delete(ref)
    next[k]=[...values]
  }
  return next
}
export function identityChanged(before,after){
  return ['className','fieldName','key','locKey'].some(k=>before[k]!==after[k])
}

export function importPreset(kind,value,defaults,variables=[]){
  const item={...defaults,...value,descriptionManual:true,enabled:true}
  if(kind==='cards'){
    item.cost=value.cost??null
    item.portrait=value.portrait||value.image||''
    item.powers=(value.powers||[]).map(p=>({...p,upgrade:p.upgrade??value.varUpgrades?.[p.name]??0}))
    // The scanner also reports zero for missing fields and hasAttack for any Attack card.
    for(const [field,key] of Object.entries({damage:'Damage',block:'Block',draw:'Cards',energy:'Energy'})){
      const [,upgrade,flag]=actions[field]
      const native=value.dynamicVars?.find(x=>!x.className&&(x.name||x.key)===key)
      item[field]=value[field]||value[key.toLowerCase()]||native?.value||0
      item[upgrade]=value.varUpgrades?.[key]??native?.upgrade??value[upgrade]??value['upgrade'+key]??0
      if(flag)item[flag]=!!(item[field]||item[upgrade]||native)
    }
  }
  if(['relics','potions','powers','enchantments'].includes(kind))item.icon=value.imageExists&&value.image?value.image:value.icon||value.image||''
  if(kind==='cards'||kind==='relics'){
    const native=new Set(['Damage','Block','Energy','Cards','Heal','MaxHp','HpLoss','Gold',...(value.powers||[]).map(x=>x.name)])
    item.dynamicVars=(value.dynamicVars||[]).flatMap(x=>{
      const key=x.key||x.name
      if(!key||(!x.className&&native.has(key)))return []
      const definition=variables.find(v=>v.key===key&&v.className)
      const className=x.className||definition?.className
      if(!className)return []
      return [{className,key,value:x.value,upgrade:x.upgrade??value.varUpgrades?.[key]??0}]
    })
  }
  return item
}
