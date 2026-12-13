import {libraryRows} from './content-model.mjs'
import {fileKey} from './model.mjs'
import {currentDesign} from './design-model.mjs'

export const pools={cards:'cardPool',relics:'relicPool',potions:'potionPool'}
export const labels={Buff:'增益',Debuff:'减益',Single:'单次',Counter:'层数',None:'无',Instanced:'独立实例',CombatOnly:'战斗中',Self:'自身','turn-start':'回合开始','combat-victory':'战斗胜利','combat-start':'战斗开始','combat-end':'战斗结束','turn-end':'回合结束','card-played':'打出卡牌','card-drawn':'抽到卡牌','damage-taken':'受到伤害','damage-dealt':'造成伤害',removed:'移除时',multiple:'多种时机',AnyTime:'随时',Automatic:'自动',AnyEnemy:'任意敌人',AllEnemies:'所有敌人',pickup:'拾取时'}
export const source=row=>[row.draft&&'预设',row.code&&'代码',row.conflict&&'冲突',row.draft?.enabled===false&&'停用'].filter(Boolean).join(' · ')
export const timings=x=>!x.uid&&x.timings?.length?x.timings:x.timing?[x.timing]:[]
export const triggerText=x=>timings(x).map(k=>labels[k]||k).join('、')||'未识别'
export const simpleTrigger=x=>{
  const expected={'turn-start':'AfterPlayerTurnStart','combat-victory':'AfterCombatVictory',pickup:'AfterObtained'}[x.timing]
  return !(x.timings?.length>1)&&!!expected&&(!x.hooks?.length||x.hooks.length===1&&x.hooks[0]===expected)
}
export function meta(ctx,x){
  const {RARITY_LABEL,TYPE_LABEL}=ctx.contentTools
  const values={
    cards:[x.type,x.rarity],
    relics:[x.rarity||'稀有度未识别',triggerText(x)],
    powers:[x.powerType,x.stackType,x.instanceType==='Instanced'&&x.instanceType],
    potions:[x.rarity,x.usage,x.target],
    events:[x.shared?'共享事件':x.act],
    enchantments:[x.showAmount===true?'显示数值':x.showAmount===false?'隐藏数值':'']
  }
  return values[ctx.tab].filter(Boolean).map(v=>TYPE_LABEL[v]||RARITY_LABEL[v]||labels[v]||v).join(' · ')
}
export function poolOf(ctx,item){
  const {tab,drafts,state:{project}}=ctx
  const key=pools[tab],active=drafts.character?.enabled!==false&&drafts.character
  if(tab==='cards'&&item.excludedPools?.includes(item.pool))return ''
  if(item.pool)return item.pool
  if(!key)return ''
  if(tab==='potions'){
    if(!item.uid&&item.file)return /(?:Pool|RegisterPotion)\s*\(\s*typeof\s*\(\s*([\w.]+)/.exec((item.attributes||[]).join(' '))?.[1]||''
    return active?.className?active.className+'PotionPool':'SharedPotionPool'
  }
  if(item.file&&!item.uid)return ''
  if(tab==='cards'){
    const auto=active?.className&&active.className+'CardPool'
    if(project.library==='base')return active?.cardPool&&active.cardPool!==auto?active.cardPool:project.cardPool||'ColorlessCardPool'
    return active?.cardPool||auto||'ColorlessCardPool'
  }
  if(active&&project.library!=='base')return active.className+'RelicPool'
  return project[key]||(tab==='cards'?'ColorlessCardPool':'SharedRelicPool')
}
export const unknownPool=':unknown'
export function importSource(ctx,code){
  if(ctx.tab!=='cards')return code
  const {pools,excludedPools,...source}=code
  if(excludedPools?.includes(source.pool)||ctx.state.project.extraCardPools?.some(p=>p.className===source.pool))delete source.pool
  return source
}
function poolDirectory(tab,project){
  const list=project[pools[tab]+'s']||[]
  const directory=new Map(list.map(x=>[x.className,x]))
  if(tab==='cards')for(const x of project.extraCardPools||[]){
    directory.set(x.className,{...x,readOnly:true,special:true})
  }
  return directory
}
export function inPool(row,pool){
  return !pool||(pool===unknownPool?!row.poolNames.length:row.poolNames.includes(pool))
}
export function kindOf(ctx,x,pool=poolOf(ctx,x),directory){
  const {tab,state:{project},drafts}=ctx
  if(tab==='events')return x.shared?'共享事件':x.act||'unknown'
  if(tab==='powers')return x.powerType||'unknown'
  if(tab==='enchantments')return x.showAmount===true?'amount':x.showAmount===false?'hidden':'unknown'
  if(tab==='cards'&&x.rarity==='Token')return 'derived'
  if(tab==='relics'&&x.rarity==='Event')return 'event'
  if(!pool)return 'unknown'
  const entry=directory?.get(pool)
  if(entry?.special)return 'special'
  if(entry?.readOnly&&entry.kind)return entry.kind
  const hero=[drafts.character,...(drafts.characters||[]),...(project.characters||[])].some(h=>h?.[pools[tab]]===pool)
  const kind=entry?.kind||project[pools[tab]+'s']?.find(p=>p.className===pool)?.kind
  if(hero||kind==='character'||drafts.character?.enabled!==false&&drafts.character?.className&&pool===drafts.character.className+({cards:'CardPool',potions:'PotionPool',relics:'RelicPool'})[tab])return 'character'
  if(/Colorless|Neutral/.test(pool))return 'colorless'
  if(/^Shared/.test(pool))return 'shared'
  return kind||'unknown'
}
const defaults={cards:['character','colorless','derived'],powers:['Buff','Debuff'],potions:['character','shared'],relics:['character','shared','event'],enchantments:['amount','hidden']}
const groupNames={...labels,all:'全部',special:'特殊卡池',unknown:'未识别',shared:'共享',colorless:'无色',derived:'生成牌',event:'事件',amount:'显示数值',hidden:'隐藏数值',other:'其他',vanilla:'原版'}
const basicRanks=['Basic','Common','Uncommon','Rare','Ancient','Event','Token','Status','Curse','Quest']
function libraryRarities(rows,card){
  const present=new Set(rows.map(x=>x.item.rarity).filter(Boolean))
  if(!card)return [...present]
  const known=basicRanks.filter(k=>present.delete(k))
  return [...known,...[...present].sort()]
}
export function catalog(ctx,filters={}){
  const {tab,drafts,state:{project}}=ctx
  const {query='',type,source:from,group,pool}=filters
  const rows=libraryRows(tab,drafts,project,ctx.pending?.conflicts)
  const rarities=libraryRarities(rows,tab==='cards')
  const rarity=tab==='cards'&&!rarities.includes(filters.rarity)?'':filters.rarity
  const directory=poolDirectory(tab,project)
  for(const row of rows){
    const scanned=tab==='cards'?row.code?.pools||[]:[]
    const excluded=tab==='cards'?row.code?.excludedPools||[]:[]
    const primary=poolOf(ctx,row.item)
    row.poolNames=[...new Set([primary,...scanned].filter(name=>name&&!excluded.includes(name)))]
    for(const name of row.poolNames)if(!directory.has(name))directory.set(name,{className:name,inferred:true,readOnly:name!==primary})
    row.poolLabels=row.poolNames.map(name=>directory.get(name).label||name)
    row.excludedLabels=excluded.map(name=>directory.get(name)?.label||name)
    const names=pool&&inPool(row,pool)&&pool!==unknownPool?[pool]:row.poolNames
    row.groups=names.length?names.map(name=>kindOf(ctx,row.item,name,directory)):[kindOf(ctx,row.item,'')]
  }
  const typeKey=({cards:'type',powers:'powerType',potions:'usage',events:'act'})[tab]
  const matches=rows.filter(row=>{
    const x=row.item
    if(from&&!row[from]||type&&!(tab==='relics'?timings(x).includes(type):x[typeKey]===type)||rarity&&rarity!==x.rarity||!inPool(row,pool))return false
    if(!query.trim())return true
    if(tab==='cards'&&[...row.poolNames,...row.poolLabels,...(row.code?.customTags||[])].some(name=>name.toLowerCase().includes(query.trim().toLowerCase())))return true
    return [x.title,x.className,x.image,x.portrait,/(?:^|[\\/])(?:testcard|placeholder|card[-_]default)\.(?:png|jpe?g|webp|svg)$/i.test(x.image||x.portrait||'')?'占位图':'',x.description,x.descriptionPlain,x.descriptionUpgraded,x.smartDescription,x.remoteDescription,x.extraText,x.flavor,x.pool,meta(ctx,x),...(x.hooks||[]),...(x.stages||[]).flatMap(s=>[s.title,s.description,...(s.options||[]).flatMap(o=>[o.title,o.description])])].join(' ').toLowerCase().includes(query.trim().toLowerCase())
  })
  const groups=['all',...new Set([...(defaults[tab]||[]),...rows.flatMap(x=>x.groups)])].map(id=>({
    id,label:id==='character'?({cards:'角色卡池',relics:'角色遗物池',potions:'角色药水池'})[tab]:groupNames[id]||id,
    count:id==='all'?matches.length:matches.filter(x=>x.groups.includes(id)).length
  }))
  const visible=group&&group!=='all'?matches.filter(x=>x.groups.includes(group)):matches
  if(tab==='cards'){
    // Sort only the filtered view. Equal ranks preserve their source order
    // (including same-title drafts), and missing values stay last both ways.
    const ranks=new Map(rarities.map((v,i)=>[v,i]))
    visible.sort((a,b)=>{
      const x=ranks.get(a.item.rarity),y=ranks.get(b.item.rarity)
      if(x===undefined||y===undefined)return Number(x===undefined)-Number(y===undefined)
      return filters.descending?y-x:x-y
    })
  }
  const counts={total:rows.length,code:rows.filter(x=>x.code).length,draft:rows.filter(x=>x.draft).length,conflict:rows.filter(x=>x.conflict).length}
  return {rows,visible,counts,groups,typeKey,directory,rarities,rarity}
}

export function itemLanguages(kind,row,project,languages=[]){
  const mod=String(project.modId||'MOD').toUpperCase().replace(/[^A-Z0-9_]/g,'_')
  const base=String(project.namespace||'').split('.')[0].toUpperCase().replace(/[^A-Z0-9_]/g,'')||mod
  const snake=row.item.className?.replace(/([a-z0-9])([A-Z])/g,'$1_$2').replace(/[^A-Za-z0-9]+/g,'_').replace(/^_+|_+$/g,'').toUpperCase()
  const cat=kind.slice(0,-1).toUpperCase()
  const prefixes=[row.code?.localizationKey,row.item.localizationKey,base+'-'+snake,mod+'-'+snake,mod+'_'+cat+'_'+snake,mod+'_'+snake,snake].filter(Boolean)
  const primary=languages.find(x=>x.code==='zhs')
  const keys=primary?.keys||[]
  const prefix=prefixes.map(x=>kind+'.json#'+x+'.').find(p=>keys.some(k=>k.startsWith(p)))
  const relevant=prefix?keys.filter(k=>k.startsWith(prefix)):null
  return languages.map(({code,keys=[]})=>{
    const present=new Set(keys)
    return {code,total:relevant?.length??null,covered:relevant?relevant.filter(k=>present.has(k)).length:null}
  })
}
export function designSource(kind,row,w){
  const identity=row.code?.className||row.draft?.className
  const matches=currentDesign(w).items.filter(x=>x.kind===kind&&
    (!identity||[x.className,x.candidate?.preset?.className].every(name=>!name||name===identity))&&
    (row.code?.file&&Array.isArray(x.files)&&x.files.some(f=>fileKey(f)===fileKey(row.code.file))||
      row.draft?.className&&x.candidate?.preset?.className===row.draft.className))
  return matches.length===1?matches[0]:undefined
}
