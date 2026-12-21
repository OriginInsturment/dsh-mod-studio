import {maskCSharp} from './card-scan.mjs'

// ModelDb.GetEntry uses StringHelper.Slugify. The model category is defined by
// inheritance, not the folder (AncientEventModel uses its own LocTable).
const models=new Map(Object.entries({
  AbstractModel:['模型基类'],CardModel:['卡牌','cards'],PowerModel:['能力','powers'],
  CharacterModel:['角色','characters'],RelicModel:['遗物','relics'],PotionModel:['药水','potions'],
  EventModel:['事件','events'],AncientEventModel:['先古之民','ancients'],ActModel:['阶段','acts'],
  AfflictionModel:['侵蚀','afflictions'],EnchantmentModel:['附魔','enchantments'],
  EncounterModel:['遭遇','encounters'],MonsterModel:['怪物','monsters'],OrbModel:['充能球','orbs'],
  ModifierModel:['调整项','modifiers'],CardPoolModel:['卡牌池'],RelicPoolModel:['遗物池'],
  PotionPoolModel:['药水池'],SingletonModel:['单例'],AchievementModel:['成就监听'],BadgeModel:['徽章监听'],
  Badge:['徽章','badges'],EpochModel:['历史节点','epochs'],StoryModel:['故事','epochs']
}))
const enums=new Map(Object.entries({
  CardKeyword:['关键词','card_keywords'],CardTag:['卡牌标签'],StaticHoverTip:['悬浮提示','static_hover_tips'],
  IntentType:['意图','intents'],Achievement:['成就','achievements'],AscensionLevel:['进阶','ascension'],
  EpochEra:['年代','eras'],CardType:['卡牌类型'],CardRarity:['卡牌稀有度'],TargetType:['目标类型'],
  PowerType:['能力类型'],PowerStackType:['能力叠加'],RelicRarity:['遗物稀有度'],PotionRarity:['药水稀有度'],
  PotionUsage:['药水用法'],RoomType:['房间类型'],PileType:['牌堆'],OrbEvokeType:['激发类型'],
  CardMultiplayerConstraint:['卡牌人数限制'],EncounterTag:['遭遇标签']
}))
const tables=new Map([...models.values(),...enums.values()].filter(x=>x[1]).map(([group,table])=>[table,group]))
tables.set('epochs','历史节点')
const slug=name=>name.replace(/([A-Za-z0-9])(?=[A-Z])/g,'$1_').toUpperCase()
const lineAt=(text,index)=>1+(text.slice(0,index).match(/\n/g)?.length||0)

// The game's localization tables are flat. Scan keys in the original text
// to retain exact lines even with escaped quotes or several entries per line.
function readLocales(files,warnings){
  const entries=new Map()
  for(const {path,text} of files){
    const match=path.match(/(?:^|\/)localization\/(zhs|eng)\/(\w+)\.json$/i)
    if(!match)continue
    const [,lang,table]=match.map(s=>s.toLowerCase())
    if(!tables.has(table))continue
    let values
    try{
      values=JSON.parse(text.replace(/^\uFEFF/,''))
      if(!values||Array.isArray(values)||typeof values!=='object')throw Error()
    }catch{
      warnings.push('本地化表解析失败，已跳过 '+path)
      continue
    }
    let offset=0,line=1
    for(const token of text.matchAll(/"(?:\\.|[^"\\])*"\s*:?/g)){
      if(!token[0].endsWith(':'))continue
      const field=JSON.parse(token[0].slice(0,-1))
      if(!Object.hasOwn(values,field)||typeof values[field]!=='string'||!values[field].trim())continue
      const [key,...parts]=field.split('.')
      if(!parts.length&&!(table==='epochs'&&key.startsWith('STORY_')))continue
      line+=text.slice(offset,token.index).match(/\n/g)?.length||0
      offset=token.index
      const id=table+'/'+key
      if(!entries.has(id))entries.set(id,{table,key,zhs:new Map(),eng:new Map()})
      entries.get(id)[lang].set(parts.join('.')||'title',{path,line,value:values[field]})
    }
  }
  return entries
}

const titleKeys=['title','name','bronzeTitle','silverTitle','goldTitle']
const descKeys=['description','pages.INITIAL.description','epithet','bronzeDescription','silverDescription','goldDescription','smartDescription','customRewardDescription']
function applyLocale(row,entry){
  if(!entry)return false
  const {table,key,zhs,eng}=entry
  const title=titleKeys.find(k=>zhs.has(k)||eng.has(k))
  const description=descKeys.find(k=>zhs.has(k)||eng.has(k))
  if(!title&&!description)return false
  entry.used=true
  row.key=key
  row.name=zhs.get(title)?.value||eng.get(title)?.value||row.name
  if(eng.has(title))row.english=eng.get(title).value
  if(zhs.has(description))row.description=zhs.get(description).value
  for(const [locale,label] of [[zhs,'中文'],[eng,'英文']]){
    for(const suffix of new Set([title,description,'smartDescription','extraCardText','flavor','unlockInfo'])){
      const ref=locale.get(suffix)
      if(ref)row.links.push({path:ref.path,line:ref.line,label:label+' '+suffix})
    }
  }
  if(!zhs.has(title))row.detail+=' · 未匹配中文名'
  if(table==='badges'&&title==='bronzeTitle')row.detail+=' · 铜级文本'
  return true
}

const types={Attack:'攻击',Skill:'技能',Power:'能力',Curse:'诅咒',Status:'状态',Quest:'任务'}
const rarities={Basic:'基础',Common:'普通',Uncommon:'罕见',Rare:'稀有',Ancient:'先古',Event:'事件',
  Token:'衍生',Starter:'初始',Shop:'商店',Status:'状态',Curse:'诅咒',Quest:'任务'}
const label=(dict,key)=>Object.hasOwn(dict,key)?dict[key]:key
function facts(base,code,row){
  const parts=[]
  if(base==='CardModel'){
    const card=code.match(/:\s*base\s*\(\s*(-?\d+)\s*,\s*CardType\.(\w+)\s*,\s*CardRarity\.(\w+)\s*,\s*TargetType\.(\w+)\s*[,)]/)
    if(card){
      const [,cost,type,rarity,target]=card
      const energy=/\bHasEnergyCostX\s*=>\s*true\s*;/.test(code)?'X':cost
      const stars=/\bHasStarCostX\s*=>\s*true\s*;/.test(code)?'X':code.match(/\bCanonicalStarCost\s*=>\s*(\d+)\s*;/)?.[1]
      parts.push(energy.startsWith('-')?'费用参数 '+energy:energy+' 费',stars&&stars+' 星',
        label(types,type),label(rarities,rarity),'目标 '+target)
      Object.assign(row,{cost:energy,type,rarity,target})
      if(stars)row.stars=stars
    }else parts.push('构造参数待核对')
    for(const property of ['CanonicalKeywords','CanonicalTags']){
      const body=code.match(new RegExp('\\b'+property+'\\s*=>\\s*([^;]+);'))?.[1]||''
      for(const term of body.matchAll(/\bCard(?:Keyword|Tag)\.(\w+)/g))parts.push(term[1])
    }
  }
  if(base==='CharacterModel'&&/\bIsPlayable\s*=>\s*false\s*;/.test(code))parts.push('不可选')
  for(const match of code.matchAll(/\boverride\s+int\s+(StartingHp|StartingGold)\s*=>\s*(\d+)\s*;/g))
    parts.push((match[1]==='StartingHp'?'初始生命 ':'初始金币 ')+match[2])
  for(const match of code.matchAll(/\boverride\s+(RelicRarity|PotionRarity|TargetType|PotionUsage|PowerType|PowerStackType|RoomType|EpochEra)\s+\w+\s*=>\s*\1\.(\w+)\s*;/g))
    parts.push(label(rarities,match[2]))
  return parts.filter(Boolean)
}

function readEnums(path,code){
  const result=[]
  for(const match of code.matchAll(/\benum\s+(\w+)\s*(?::\s*\w+\s*)?\{([^{}]*)\}/g)){
    const [,type,body]=match
    if(!enums.has(type))continue
    const [group,table]=enums.get(type)
    let value=-1
    for(const field of body.matchAll(/(?:^|,)\s*(\w+)\s*(?:=\s*(-?\d+))?\s*(?=,|$)/g)){
      const [,name,number]=field
      value=number===undefined?value+1:Number(number)
      if(name==='None'&&type!=='AscensionLevel')continue
      const line=lineAt(code,match.index+match[0].indexOf('{')+1+field.index+field[0].indexOf(name))
      const key=type==='AscensionLevel'?'LEVEL_'+String(value).padStart(2,'0'):slug(name)
      result.push({table,row:{id:'enum/'+type+'/'+name,group,kind:'enum',key,name,path,line,
        className:type,detail:'枚举 · '+type+'.'+name,links:[]}})
    }
  }
  return result
}

function collectSources(files){
  const classes=new Map(),declarations=[],terms=[],registry=new Map(),intents=new Map()
  for(const {path,text} of files){
    if(!path.endsWith('.cs'))continue
    const filename=path.split('/').pop().slice(0,-3)
    if(enums.has(filename))terms.push(...readEnums(path,maskCSharp(text)))
    if(path.includes('/MonsterMoves/Intents/')){
      const code=maskCSharp(text,true)
      const type=code.match(/\bIntentType\s*=>\s*IntentType\.(\w+)\s*;/)?.[1]
      const key=code.match(/\bIntentPrefix\s*=>\s*"(\w+)"\s*;/)
      if(type&&key)intents.set(type,{key:key[1],link:{path,line:lineAt(code,key.index),label:'意图前缀 '+filename}})
    }
    if(!/(?:^|\/)(?:Models|Timeline)\//.test(path))continue
    if(filename==='AbstractModelSubtypes'){
      const lines=text.split('\n')
      for(const [i,line] of lines.entries()){
        const type=line.match(/^\s*private static readonly Type \w+ = typeof\(([\w.]+)\)/)?.[1]
        if(type)registry.set(type,{path,line:i+1,label:'原版子类清单'})
      }
      continue
    }
    const code=maskCSharp(text,true)
    const namespace=code.match(/\bnamespace\s+([\w.]+)/)?.[1]
    for(const match of code.matchAll(/\b((?:abstract\s+)?)class\s+(\w+)\s*(?::\s*([\w.]+))?/g)){
      const [,abstract,name,parent]=match
      if(!parent&&!models.has(name))continue
      const open=code.indexOf('{',match.index+match[0].length)
      if(open<0)continue
      let depth=1,end=open+1
      while(depth&&end<code.length){
        if(code[end]==='{')depth++
        if(code[end]==='}')depth--
        end++
      }
      const item={name,parent:parent?.split('.').pop(),abstract:!!abstract,path,
        line:lineAt(code,match.index),bodyLine:lineAt(code,open),body:code.slice(open,end),
        raw:text.slice(open,end),qualified:namespace+'.'+name}
      declarations.push(item)
      // A short parent name must be unambiguous. Several models (e.g. Byrdpip)
      // share names across categories, so never use short names as row IDs.
      classes.set(name,classes.has(name)?null:item)
    }
  }
  for(const {row} of terms){
    if(row.className!=='IntentType')continue
    const intent=intents.get(row.name)
    if(intent){
      row.key=intent.key
      row.links.push(intent.link)
    }
  }
  return {classes,declarations,terms,registry}
}

function classFamily(item,classes){
  const chain=[],seen=new Set()
  let current=item
  while(current&&!seen.has(current)){
    seen.add(current)
    chain.push(current)
    if(models.has(current.name))return {base:current.name,chain}
    if(models.has(current.parent))return {base:current.parent,chain}
    current=classes.get(current.parent)
  }
}

function localeKey(base,item,chain){
  if(base==='Badge')return item.body.match(/:\s*base\s*\(\s*\w+,\s*\w+,\s*\w+,\s*"(\w+)"/)?.[1]
  if(base==='EpochModel'||base==='StoryModel'){
    const id=item.body.match(/\bstring\s+Id\s*=>\s*"(\w+)"\s*;/)?.[1]
    return id&&base==='StoryModel'?'STORY_'+id:id
  }
  if(base==='MonsterModel'){
    for(const {body,raw} of chain){
      const lookup=body.match(/\bTitle\s*=>\s*(?:MonsterModel\.)?L10NMonsterLookup\(\s*/)
      if(!lookup)continue
      const key=raw.slice(lookup.index).match(/L10NMonsterLookup\(\s*"(\w+)\.name"\s*\)/)?.[1]
      if(key)return key
    }
  }
  return slug(item.name)
}

// Temporary powers have a title from the origin model, but the description
// comes from one of two power keys selected by the inherited IsPositive.
function temporaryPower(row,item,parent,locales){
  const origin=item.body.match(/\bOriginModel\s*=>\s*ModelDb\.(Card|Potion|Relic)<(\w+)>\(\)\s*;/)
  if(!origin||!parent?.body.includes('originModel = OriginModel'))return false
  const flag=[item,parent].find(c=>/\bbool\s+IsPositive\b/.test(c.body))
  const value=flag?.body.match(/\bbool\s+IsPositive\s*=>\s*(true|false)\s*;/)?.[1]
  const start=parent.body.search(/\bDescription\s*=>\s*new LocString\("powers",\s*IsPositive/)
  if(!value||start<0)return false
  const keys=parent.raw.slice(start).match(/^Description\s*=>\s*new LocString\("powers",\s*IsPositive\s*\?\s*"(\w+)\.description"\s*:\s*"(\w+)\.description"\)/)
  if(!keys)return false
  const id=keys[value==='true'?1:2]
  const title=locales.get(origin[1].toLowerCase()+'s/'+slug(origin[2]))
  const description=locales.get('powers/'+id)
  if(!title||!description)return false
  const merged={key:row.key,table:'powers'}
  for(const lang of ['zhs','eng']){
    merged[lang]=new Map(description[lang])
    merged[lang].delete('title')
    if(title[lang].has('title'))merged[lang].set('title',title[lang].get('title'))
  }
  row.links.push({path:parent.path,line:parent.bodyLine+lineAt(parent.body,start)-1,label:'临时能力描述 '+id})
  row.detail+=' · 名称取自 '+origin[2]
  description.used=true
  return applyLocale(row,merged)
}

function addPools(rows,pools,classes){
  const members=new Map(rows.filter(r=>['卡牌','遗物','药水'].includes(r.group)&&r.kind==='model')
    .map(row=>[row.group+'/'+row.className,row]))
  for(const {row,item} of pools){
    let source=item
    let start=item.body.search(/\bGenerateAll(?:Cards|Relics|Potions)\s*\(/)
    if(start<0)continue
    const memberBody=()=>source.body.slice(start).split(/\n\s*(?:public|protected|private|internal)\s/)[0]
    const epoch=memberBody().match(/\breturn\s+(\w+Epoch)\.Potions\s*;/)?.[1]
    if(epoch){
      source=classes.get(epoch)
      if(!source)continue
      start=source.body.search(/\bstatic\s+List<PotionModel>\s+Potions\b/)
      if(start<0)continue
      row.links.push({path:source.path,line:source.bodyLine+lineAt(source.body,start)-1,label:epoch+'.Potions'})
    }
    const method=memberBody()
    const found=new Set()
    for(const ref of method.matchAll(/\bModelDb\.(Card|Relic|Potion)\s*<\s*(?:\w+\.)*(\w+)\s*>/g)){
      const group={Card:'卡牌',Relic:'遗物',Potion:'药水'}[ref[1]]
      const member=members.get(group+'/'+ref[2])
      if(!member||found.has(member))continue
      found.add(member)
      if(group==='卡牌')(member.memberships??=[]).push({name:item.name,path:source.path,line:source.bodyLine+lineAt(source.body,start+ref.index)-1})
      if(epoch)member.links.push({path:row.path,line:row.line,label:'所属池 '+item.name})
      member.links.push({path:source.path,line:source.bodyLine+lineAt(source.body,start+ref.index)-1,label:'池引用 '+source.name})
      member.detail+=' · '+item.name
    }
    if(found.size)row.detail+=' · '+(epoch?'节点引用 ':'直接引用 ')+found.size+' 项'
  }
}

export function indexModels(files,declarationByRow){
  const warnings=[],rows=[],pools=[]
  const locales=readLocales(files,warnings)
  const {classes,declarations,terms,registry}=collectSources(files)
  const stats={models:0,abstracts:0,mocks:0,enums:0,localized:0,unmatched:0,localeOnly:0,registered:0}
  for(const item of declarations){
    const family=classFamily(item,classes)
    if(!family)continue
    const {base,chain}=family
    const [group,defaultTable]=models.get(base)
    const {path,line,name,body,parent}=item
    const table=body.match(/\bstring\s+LocTable\s*=>\s*"(\w+)"\s*;/)?.[1]||defaultTable
    const kind=item.abstract?'abstract':/\/Mocks?\//.test(path)||name.startsWith('Mock')?'mock':'model'
    const row={id:'model/'+path+'#'+line+'/'+name,group,kind,name,className:name,path,line,links:[]}
    declarationByRow?.set(row,item)
    const baseClass=classes.get(parent)
    if(baseClass)row.links.push({path:baseClass.path,line:baseClass.line,label:'基类 '+parent})
    const registration=registry.get(item.qualified)||registry.get(name)
    if(registration){
      row.links.push(registration)
      stats.registered++
    }
    const detail=[name]
    if(item.abstract){
      stats.abstracts++
      detail.push('抽象类')
    }else{
      if(kind==='mock'){detail.push('测试模型');stats.mocks++}
      else stats.models++
      if(name.startsWith('Deprecated'))detail.push('弃用占位')
      detail.push(...facts(base,body,row))
      if(base.endsWith('PoolModel'))pools.push({row,item})
      row.key=localeKey(base,item,chain)
    }
    row.detail=detail.join(' · ')
    if(!item.abstract&&table){
      if((base==='PowerModel'&&temporaryPower(row,item,baseClass,locales))||
        (row.key&&applyLocale(row,locales.get(table+'/'+row.key))))stats.localized++
      else{
        stats.unmatched++
        row.detail+=' · 未关联文本'
      }
    }
    rows.push(row)
  }
  addPools(rows,pools,classes)
  for(const {row,table} of terms){
    stats.enums++
    if(table){
      if(applyLocale(row,locales.get(table+'/'+row.key)))stats.localized++
      else{row.detail+=' · 未关联文本';stats.unmatched++}
    }
    rows.push(row)
  }
  for(const [id,entry] of locales){
    if(entry.used)continue
    const {table,key}=entry
    const row={id:'locale/'+id,group:tables.get(table),name:key,kind:'locale',detail:'仅文本 · 未关联源码 · '+key,links:[]}
    if(!applyLocale(row,entry))continue
    const {path,line}=row.links[0]
    rows.push({...row,path,line})
    stats.localeOnly++
  }
  if(stats.registered<registry.size)warnings.push('原版子类清单中有 '+(registry.size-stats.registered)+' 项未关联源码')
  return {rows,stats,warnings}
}
