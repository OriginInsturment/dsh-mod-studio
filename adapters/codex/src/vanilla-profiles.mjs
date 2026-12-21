import {characterProfile} from './vanilla-character.mjs'
import {powerProfile} from './vanilla-power.mjs'
import {energyScene,energyRules} from './energy-inspect.mjs'

const ref=(r,section='models')=>r?{section,id:r.id,name:r.name,group:r.group}:undefined
const at=(d,m)=>({path:d.path,line:d.bodyLine+d.body.slice(0,m.index).split('\n').length-1})
const source=(d,re)=>{const m=d?.body.match(re);return m?at(d,m):null}
// Paths are masked in body. Anchor on an actual member before reading its literal.
function literal(d,anchor,re){
 const m=d?.body.match(anchor)
 if(!m)return
 const value=d.raw.slice(m.index).match(re)
 return value?.index===0?at(d,m):null
}
const asset=(paths,key,label,path,location)=>({key,label,path,source:location.path,line:location.line,exists:paths.has(path)})
function poolProfile(d,base,paths,helper){
 const facts=[],colors=[],assets=[],info={}
 for(const [key,label] of [['Title','卡池标识'],['EnergyColorName','费用图标标识'],['CardFrameMaterialPath','卡框材质名']]){
  const m=d.body.match(new RegExp('\\bstring\\s+'+key+'\\s*=>\\s*"([a-zA-Z0-9_-]+)"\\s*;'))
  if(!m)continue
  info[key]=m[1]
  facts.push({label,value:m[1],...at(d,m)})
 }
 for(const [key,label] of [['DeckEntryCardColor','牌组列表'],['EnergyOutlineColor','费用数字描边']]){
  const owner=new RegExp('\\bColor\\s+'+key+'\\b').test(d.body)?d:base
  const m=owner?.body.match(new RegExp('\\bColor\\s+'+key+'\\s*=>\\s*(?:new Color\\("([a-fA-F0-9]{6}(?:[a-fA-F0-9]{2})?)"\\)|Colors\\.(White|Black))\\s*;'))
  if(m)colors.push({key,label,value:'#'+(m[1]||(m[2]==='White'?'FFFFFF':'000000')),...at(owner,m)})
 }
 const frame=literal(base,/\bFrameMaterialPath\s*=>/,/FrameMaterialPath\s*=>\s*"res:\/\/materials\/cards\/frames\/"\s*\+\s*CardFrameMaterialPath\s*\+\s*"_mat\.tres"/)
 if(frame&&info.CardFrameMaterialPath)assets.push(asset(paths,'frameMaterial','卡框材质','project/materials/cards/frames/'+info.CardFrameMaterialPath+'_mat.tres',frame))
 const energy=source(helper,/"atlases\/ui_atlas\.sprites\/card\/energy_"\s*\+\s*prefix\.ToLowerInvariant\(\)\s*\+\s*"\.tres"/)
 if(energy&&info.EnergyColorName&&/EnergyIconHelper\.GetPath\(EnergyColorName\)/.test(base?.body||''))assets.push(asset(paths,'energyIcon','费用图标','project/images/atlases/ui_atlas.sprites/card/energy_'+info.EnergyColorName.toLowerCase()+'.tres',energy))
 return {facts,colors,assets,info}
}
function cardProfile(row,d,base,pools,paths){
 const facts=[],assets=[],colors=[]
 const member=row.memberships||[]
 const main=member.length===1&&!/\bCardPoolModel\s+Pool\b/.test(d.body)?pools.get(member[0].name):null
 const override=d.body.match(/\bVisualCardPool\s*=>\s*ModelDb\.CardPool<(\w+)>\(\)\s*;/)
 const visual=override?pools.get(override[1]):/\bVisualCardPool\b/.test(d.body)&&/\bCardPoolModel\s+VisualCardPool\b/.test(d.body)?null:main
 if(main)facts.push({label:'所属卡池',value:main.name,path:member[0].path,line:member[0].line,jump:main.jump})
 if(visual){
  const where=override?at(d,override):source(base,/\bVisualCardPool\s*=>\s*Pool\s*;/)
  if(where)facts.push({label:'显示卡池',value:visual.name,...where,jump:visual.jump})
  if(where)assets.push(...visual.assets)
 }
 if(main)colors.push(...main.colors.filter(x=>x.key==='EnergyOutlineColor').map(x=>({...x,label:'费用基础描边'})))
 const portrait=literal(base,/\bPortraitPath\s*=>/,/\bPortraitPath\s*=>\s*ImageHelper\.GetImagePath\(\$"atlases\/card_atlas\.sprites\/\{Pool.Title.ToLowerInvariant\(\)\}\/\{Id.Entry.ToLowerInvariant\(\)\}\.tres"/)
 if(portrait&&main?.info.Title&&/^\w+$/.test(row.key)&&!/\bstring\s+PortraitPath\b/.test(d.body))
  assets.unshift(asset(paths,'portrait','卡图图集','project/images/atlases/card_atlas.sprites/'+main.info.Title.toLowerCase()+'/'+row.key.toLowerCase()+'.tres',portrait))
 const dynamic=source(d,/\bstring\s+PortraitPath\s*=>/)
 if(dynamic)facts.push({label:'动态卡图',value:'按运行时条件选择，查看实现',...dynamic})
 const beta=literal(base,/\bBetaPortraitPngPath\s*=>/,/\bBetaPortraitPngPath\s*=>\s*ImageHelper\.GetImagePath\(\$"packed\/card_portraits\/\{Pool.Title.ToLowerInvariant\(\)\}\/beta\/\{Id.Entry.ToLowerInvariant\(\)\}\.png"/)
 if(beta&&main?.info.Title&&/^\w+$/.test(row.key)&&assets.some(a=>a.key==='portrait'&&!a.exists)){
  const path='project/images/packed/card_portraits/'+main.info.Title.toLowerCase()+'/beta/'+row.key.toLowerCase()+'.png'
  if(paths.has(path))assets.push(asset(paths,'betaPng','测试卡图候选',path,beta))
 }
 const banner=base?.body.match(/string BannerMaterialPath => Rarity switch\s*\{([^}]+)\}/)
 if(banner)banner[1]=base.raw.slice(banner.index,banner.index+banner[0].length)
 if(banner&&row.rarity){
  const choices=[...banner[1].matchAll(/(?:CardRarity\.(\w+)|_)\s*=>\s*"res:\/\/(materials\/cards\/banners\/\w+\.tres)"/g)]
  const chosen=choices.find(m=>m[1]===row.rarity)||choices.find(m=>!m[1])
  if(chosen)assets.push(asset(paths,'banner','稀有度横幅','project/'+chosen[2],at(base,{index:base.raw.indexOf(chosen[0],banner.index)})))
 }
 return {facts,assets,colors,distinct:!!(main&&visual&&main!==visual)}
}

export function attachProfiles({declarationByRow,hookByName,texts,paths,color}){
 const all=new Set(paths),classes=new Map(),pools=new Map(),targets=new Map()
 const metrics={characters:0,playable:0,opening:0,counters:0,powers:0,callbacks:0,dispatch:0,pools:0,cards:0,distinct:0}
 const unique=(map,key,value)=>map.set(key,map.has(key)?null:value)
 for(const [r,d] of declarationByRow){
  unique(classes,d.name,d)
  if(r.kind==='model')unique(targets,r.group+'/'+d.name,r)
 }
 function bases(d){
  const chain=[],seen=new Set([d])
  for(let p=classes.get(d.parent);p&&!seen.has(p);p=classes.get(p.parent)){
   seen.add(p);chain.push(p);if(p.name==='PowerModel')break
  }
  return chain
 }
 const file=end=>{
  const hits=[...texts.keys()].filter(p=>p.endsWith(end))
  if(hits.length===1)return {path:hits[0],bodyLine:1,text:texts.get(hits[0]),body:texts.get(hits[0])}
 }
 const helper=file('/Helpers/EnergyIconHelper.cs'),rules=energyRules(file('/Nodes/Combat/NEnergyCounter.cs'))
 for(const [r,d] of declarationByRow)if(r.kind==='model'&&r.group==='卡牌池'){
  const profile=poolProfile(d,classes.get('CardPoolModel'),all,helper)
  r.profile=profile
  unique(pools,d.name,{name:d.name,jump:ref(r),...profile})
  metrics.pools++
 }
 for(const [r,d] of declarationByRow){
  if(r.kind!=='model')continue
  if(r.group==='角色'){
   metrics.characters++
   const p=r.profile=characterProfile({declaration:d,base:classes.get('CharacterModel'),colors:color&&{...color,raw:color.text,bodyLine:1},paths:all})
   for(const entry of p.starting)entry.jump=ref(targets.get(entry.group+'/'+entry.name))
   if(p.facts.some(x=>x.label==='可游玩'&&x.value==='是')){
    metrics.playable++
    metrics.opening+=p.starting.filter(x=>x.group==='卡牌').reduce((n,x)=>n+x.count,0)
   }
   const scene=p.assets.find(a=>a.key==='EnergyCounterPath'&&a.exists)?.path
   const dial=scene&&texts.has(scene)&&energyScene(texts.get(scene),scene)
   if(dial){p.dial={...dial,path:scene,rules:dial.script==='NEnergyCounter.cs'?rules:null};metrics.counters++}
  }
  if(r.group==='能力'){
   const p=r.profile=powerProfile({declaration:d,bases:bases(d),paths:all})
   metrics.powers++
   for(const c of p.callbacks){
    c.targets=(hookByName.get(c.name)||[]).map(h=>ref(h,'hooks'))
    metrics.callbacks++
    if(c.targets.length)metrics.dispatch++
   }
  }
  if(r.group==='卡牌'){
   const p=r.profile=cardProfile(r,d,classes.get('CardModel'),pools,all)
   if(p.assets.length)metrics.cards++
   if(p.distinct)metrics.distinct++
  }
 }
 return metrics
}
