import {maskCSharp} from './card-scan.mjs'

const colorLabels={
  NameColor:'角色名称', EnergyLabelOutlineColor:'能量数字描边', DialogueColor:'先古之民对话',
  MapDrawingColor:'地图绘制', RemoteTargetingLineColor:'远程指向线', RemoteTargetingLineOutline:'远程指向线描边'
}
const assetLabels={
  VisualsPath:'战斗形象', IconPath:'角色图标场景', IconTexturePath:'顶栏图标', IconOutlineTexturePath:'顶栏图标描边',
  EnergyCounterPath:'能量计', MerchantAnimPath:'商店动画', RestSiteAnimPath:'休息处动画', TrailPath:'卡牌拖尾',
  CharacterSelectBg:'选角背景', CharacterSelectIconPath:'选角头像', CharacterSelectLockedIconPath:'未解锁头像',
  CharacterSelectTransitionPath:'选角转场', MapMarkerPath:'地图标记', ArmPointingTexturePath:'多人指向手势',
  ArmRockTexturePath:'多人石头手势', ArmPaperTexturePath:'多人布手势', ArmScissorsTexturePath:'多人剪刀手势',
  ExtraAssetPaths:'附加资源'
}
const godotColors=new Map([['Colors.Black','#000000'],['Colors.Magenta','#FF00FF']])
const lineAt=(source,index)=>(source.bodyLine??1)+(source.raw.slice(0,index).match(/\n/g)?.length||0)

// Scan the immediate class only. An unknown getter still shadows a base value.
function readMembers(source,members){
  if(!source?.raw)return
  const code=maskCSharp(source.raw)
  let depth=0
  for(const token of code.matchAll(/[{}]|\b(?:public|private|protected|internal)\s+(?:(?:override|virtual|sealed|abstract|static|readonly|new)\s+)*[\w<>.?]+\s+(\w+)\s*(=>|\{\s*get\s*;\s*\}\s*=|=|(?=\{))/g)){
    if(token[0]==='{'){depth++;continue}
    if(token[0]==='}'){depth--;continue}
    if(depth!==1)continue
    const start=token.index+token[0].length
    const end=token[2]?code.indexOf(';',start):-1
    const raw=end<0?'':source.raw.slice(start,end)
    members.set(token[1],{path:source.path,line:lineAt(source,token.index),raw,value:raw.trim(),start:lineAt(source,start)})
  }
}

function readFacts(members){
  const facts=[]
  function add(key,label,parse){
    const prop=members.get(key)
    const value=prop&&parse(prop.value)
    if(value)facts.push({label,value,path:prop.path,line:prop.line})
  }
  const bool=s=>s==='true'?'是':s==='false'?'否':null
  const integer=s=>/^\d+$/.test(s)&&s
  const delay=s=>/^(\d+(?:\.\d+)?)[fF]?$/.exec(s)?.[1]
  add('IsPlayable','可游玩',bool)
  add('StartingHp','初始生命',integer)
  add('StartingGold','初始金币',integer)
  add('MaxEnergy','最大能量',integer)
  add('BaseOrbSlotCount','初始充能球栏位',integer)
  add('ShouldAlwaysShowStarCounter','始终显示星星',bool)
  add('UnlocksAfterRunAs','解锁前置角色',s=>s==='null'?'无':/^ModelDb\.Character<(\w+)>\(\)$/.exec(s)?.[1])
  add('Gender','语法性别',s=>/^CharacterGender\.(\w+)$/.exec(s)?.[1])
  add('SpeechBubbleColor','气泡颜色枚举',s=>/^VfxColor\.(\w+)$/.exec(s)?.[1])
  add('AttackAnimDelay','攻击延迟 (秒)',delay)
  add('CastAnimDelay','施法延迟 (秒)',delay)
  add('PowerUpAnimDelay','能力延迟 (秒)',s=>s==='CastAnimDelay'?delay(members.get(s)?.value||''):delay(s))
  return facts
}

function readColors(members,source){
  const palette=new Map(),results=[]
  readMembers(source,palette)
  for(const [key,label] of Object.entries(colorLabels)){
    let prop=members.get(key)
    const name=/^StsColors\.(\w+)$/.exec(prop?.value)?.[1]
    if(name)prop=palette.get(name)
    if(!prop)continue
    const hex=/^new\s+Color\(\s*"#?([a-f0-9]{6}(?:[a-f0-9]{2})?)"\s*\)$/i.exec(prop.value)?.[1]
    const value=hex?'#'+hex.toUpperCase():godotColors.get(prop.value)
    if(value)results.push({key,label,value,path:prop.path,line:prop.line})
  }
  return results
}

// Accept the decompiler's read-only wrappers and explicit literal lists.
// Reject the entire collection if any element is computed or conditional.
function listItems(prop,type){
  const raw=prop.raw
  let body=raw.trim()
  const wrapper=/^new\s+_003C_003Ez__ReadOnly(Array|SingleElementList)<(\w+)>\(([\s\S]*)\)$/.exec(body)
  if(wrapper&&wrapper[2]!==type)return []
  if(wrapper)body=wrapper[3].trim()
  if(wrapper?.[1]!=='SingleElementList'){
    const array=/^new\s*(\w*)\[\d*\]\s*\{([\s\S]*)\}$/.exec(body)
    if(array&&(!array[1]||array[1]===type))body=array[2]
    else if(body.startsWith('[')&&body.endsWith(']'))body=body.slice(1,-1)
    else return []
  }
  const cursor=raw.indexOf(body)
  let line=prop.start+(raw.slice(0,cursor).match(/\n/g)?.length||0)
  return body.replace(/,\s*$/,'').split(',').map(piece=>{
    const value=piece.trim()
    const itemLine=line+(piece.slice(0,piece.indexOf(value)).match(/\n/g)?.length||0)
    line+=piece.match(/\n/g)?.length||0
    return {line:itemLine,value}
  })
}

function readStarting(members){
  const starting=[]
  for(const [kind,group,key] of [['Card','卡牌','StartingDeck'],['Relic','遗物','StartingRelics'],['Potion','药水','StartingPotions']]){
    const pool=members.get(kind+'Pool')
    const ref=/^ModelDb\.(\w+)Pool<(\w+)>\(\)$/.exec(pool?.value)
    if(ref?.[1]===kind)starting.push({group:group+'池',name:ref[2],count:1,path:pool.path,line:pool.line})
    const prop=members.get(key)
    if(!prop)continue
    const counts=new Map()
    for(const {line,value} of listItems(prop,kind+'Model')){
      const match=/^ModelDb\.(\w+)<(\w+)>\(\)$/.exec(value)
      if(match?.[1]!==kind){counts.clear();break}
      const name=match[2]
      if(!counts.has(name))counts.set(name,{group,name,count:0,path:prop.path,line})
      counts.get(name).count++
    }
    starting.push(...counts.values())
  }
  return starting
}

// ModelDb.GetEntry -> StringHelper.Slugify. Match only the literal and
// Id.Entry concatenations used by SceneHelper / ImageHelper.
function resourcePath(value,entry){
  const scene=/^SceneHelper\.GetScenePath\((.*)\)$/.exec(value)
  const image=/^ImageHelper\.GetImagePath\((.*)\)$/.exec(value)
  const parts=(scene?.[1]??image?.[1]??value).trim().split(/\s*\+\s*/)
  let path=''
  for(const part of parts){
    if(part==='Id.Entry.ToLowerInvariant()')path+=entry
    else if(/^"[\w/:.-]*"$/.test(part))path+=part.slice(1,-1)
    else return
  }
  if(scene)path='res://scenes/'+path.replace(/^\//,'')+'.tscn'
  if(image)path='res://images/'+path.replace(/^\//,'')
  if(/^res:\/\/(?:[\w-]+\/)*[\w-]+(?:\.[\w-]+)+$/.test(path))return 'project/'+path.slice(6)
}

export function characterProfile({declaration,base,colors,paths=new Set()}){
  const members=new Map(),assets=[]
  readMembers(base,members)
  readMembers(declaration,members)
  const entry=declaration.name.replace(/([A-Za-z0-9])(?=[A-Z])/g,'$1_').toLowerCase()
  for(const [key,label] of Object.entries(assetLabels)){
    const prop=members.get(key)
    if(!prop)continue
    const items=key==='ExtraAssetPaths'?listItems(prop,'string'):[prop]
    const resolved=items.map(({value,line})=>({path:resourcePath(value,entry),line}))
    if(resolved.some(item=>!item.path))continue
    for(const {path,line} of resolved)assets.push({label,key,path,exists:paths.has(path),source:prop.path,line})
  }
  return {facts:readFacts(members),colors:readColors(members,colors),assets,starting:readStarting(members)}
}
