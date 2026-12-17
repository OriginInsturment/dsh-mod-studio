// Shared labels for the two hosts. The scanner only consumes the resource index
// and its bounded project reader. Never open a path extracted from project text.
export const artGroups={
 counter:'能量表盘',cost:'费用大图',textEnergy:'文本能量',frames:'卡框',cards:'卡图',
 select:'选人',character:'角色',ui:'界面 UI',effects:'特效',background:'背景',icons:'物品与状态'
}
const asset=/\.(?:png|jpe?g|webp|svg|tscn|tres|scn|res|anim|gdshader(?:inc)?|atlas|skel|spine-json|spine-binary|ttf|otf|woff2?)$/i
const relative=p=>typeof p==='string'&&p.length<=2048&&!/[\\:\0]/.test(p)&&p.split('/').every(x=>x&&!x.startsWith('.'))
const rules=[
 ['textEnergy',/(?:text[_-]?energy|card[_-]?energy[_-]?icon[^/]*_text|\/sprite_fonts\/[^/]+_energy_icon\.png$)/i],
 ['cost',/(?:big[_-]?energy|card[_-]?energy[_-]?icon|\/card\/energy_[^/]+\.tres$)/i],
 ['ui',/\/star_counter\.tscn$/i],
 ['counter',/energy[_-]?counters?|能量表盘/i],
 ['frames',/card[_-]?(?:frames?|portrait_border)|\/(?:images|cards)\/frames?\/|\/frame\.|卡框/i],
 ['select',/char(?:acter)?[_-]?select|选人/i],
 ['effects',/\/(?:effects?|vfx|particles?|shaders?|特效)\/|vfx[._]|\.gdshader(?:inc)?$/i],
 ['icons',/\/(?:relics?|powers?|potions?|enchantments?|relic_icons|power_icons|遗物|状态|药水)\//i],
 ['ui',/\/(?:ui|charui|interface|icons?|menus?|hud|界面|图标)\/|\/(?:map_marker|icon\.)/i],
 ['cards',/\/(?:card_portraits?|card_art|cards|卡面|卡图)\//i],
 ['character',/\/(?:portraits?|characters?|character_portraits?|heroes|立绘|角色)\//i],
 ['background',/\/(?:backgrounds?|events?|bg|背景)\//i]
]
const guess=p=>rules.find(([,pattern])=>pattern.test('/'+p))?.[0]
const properties={
 EnergyCounterPath:'counter', BigEnergyIconPath:'cost', TextEnergyIconPath:'textEnergy',
 FrameMaterialPath:'frames',CardFrameMaterialPath:'frames',FramePath:'frames',CardFramePath:'frames',
 CharacterSelectIconPath:'select',CharacterSelectLockedIconPath:'select',CharacterSelectBg:'select',
 CharacterSelectBgPath:'select',CharacterSelectTransitionPath:'select',
 VisualPath:'character',MerchantAnimPath:'character',RestSiteAnimPath:'character',
 ArmPointingTexturePath:'character',ArmRockTexturePath:'character',ArmPaperTexturePath:'character',ArmScissorsTexturePath:'character',
 IconTexturePath:'ui',IconPath:'ui',MapMarkerPath:'ui'
}

// Match complete literal assignments only. Keep offsets and ignore commented
// examples, interpolations and concatenations; no C# is compiled or invoked.
function codeRefs(text,emit){
 const tokens=/\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|"{3}[\s\S]*?(?:"{3}|$)|@"(?:[^"]|"")*"|"(?:[^"\\\r\n]|\\.)*"|[A-Za-z_]\w*|=>|\S/g
 let property,assignment,previous=0,line=1
 for(const m of text.matchAll(tokens)){
  for(;previous<m.index;previous++)if(text[previous]==='\n')line++
  const word=m[0]
  if(word.startsWith('//')||word.startsWith('/*'))continue
  if(assignment&&word===';'&&assignment.target)emit(assignment)
  if(assignment&&!assignment.target&&/^@?"res:\/\//.test(word)){
   assignment={...assignment,target:word.slice(word.indexOf('res://')+6,-1),line}
  }else assignment=property&&(word==='=>'||word==='=')?property:null
  const key=word.replace(/^Custom/,'')
  property=Object.hasOwn(properties,key)?{id:properties[key],via:word}:null
 }
}

function sceneRefs(file,text,emit){
 const folder=file.split('/').slice(0,-1)
 let line=0
 for(const raw of text.split('\n')){
  line++
  if(!/^\s*\[ext_resource\s/.test(raw))continue
  const path=/\spath="([^"]+)"/.exec(raw)?.[1]
  if(!path)continue
  const absolute=path.startsWith('res://')
  const parts=absolute?[]:folder.slice()
  if(path.startsWith('/')||path.length>2048)continue
  for(const part of (absolute?path.slice(6):path).split('/')){
   if(part==='.')continue
   if(part==='..'){
    if(!parts.length)break
    parts.pop()
   }else parts.push(part)
  }
  if(parts.length)emit({target:parts.join('/'),line,file})
 }
}

// Scan scenes and character/pool code before unrelated scripts in large mods.
const priority=p=>/energy[_-]?counter|pool\.cs$|\/charac?ters?\/.*\.cs$/i.test(p)?0:/\.tscn$/i.test(p)?1:/\.cs$/i.test(p)?2:3
export async function artRoles(files,refs,reads){
 const known=new Map(files.filter(f=>!f.missing&&relative(f.path)&&asset.test(f.path)).map(f=>[f.path,f]))
 const roles={},warnings=[],edges=[]
 let skipped=0,bytes=0,limited=false
 const add=(p,id,via,file,line)=>{
  const list=roles[p]??=[]
  if(list.length>=12){limited=true;return}
  if(!list.some(r=>r.id===id&&r.file===file&&r.via===via))list.push({id,label:artGroups[id],via,...(file?{file,line}:{})})
 }
 const sources=[...new Set(refs.filter(p=>relative(p)&&/\.(?:cs|tscn|tres)$/i.test(p)))]
 sources.sort((a,b)=>priority(a)-priority(b))
 for(const file of sources.slice(0,480)){
  if(bytes>=8*1024*1024||edges.length>=6000){limited=true;break}
  if((known.get(file)?.size||0)>512*1024){skipped++;continue}
  let text
  try{text=(await reads.text(file)).text}catch{skipped++;continue}
  if(typeof text!=='string'||text.length>512*1024){skipped++;continue}
  bytes+=Buffer.byteLength(text)
  if(bytes>8*1024*1024){limited=true;break}
  if(/\.cs$/i.test(file))codeRefs(text,({target,id,via,line})=>{
   if(known.has(target))add(target,id,via,file,line)
  })
  else sceneRefs(file,text,edge=>{
   if(!known.has(edge.target)||edge.target===file)return
   if(edges.length<6000)edges.push(edge)
   else limited=true
  })
 }
 // Resolve one hop after all properties have been collected. Never let a
 // dependency cycle or shared material assign roles transitively.
 const owners=new Map()
 for(const {file} of edges){
  if(owners.has(file))continue
  const ids=roles[file]?.map(r=>r.id)||[guess(file)]
  owners.set(file,new Set(ids.filter(Boolean)))
 }
 for(const {file,target,line} of edges){
  for(const id of owners.get(file))add(target,id,/\.tscn$/i.test(file)?'场景引用':'资源引用',file,line)
 }
 for(const p of known.keys()){
  const id=guess(p)
  if(!id)continue
  // Retain an effect's own role when it is also used by e.g. a counter scene.
  if(!roles[p]||id==='effects'&&!roles[p].some(r=>r.id===id))add(p,id,'路径推测')
  if(id!=='effects'&&/\.gdshader(?:inc)?$/i.test(p)&&!roles[p].some(r=>r.id==='effects'))add(p,'effects','路径推测')
 }
 if(skipped)warnings.push(skipped+' 个文件过大或无法读取，已跳过。')
 if(limited||sources.length>480)warnings.push('达到扫描上限，仅显示部分静态引用。')
 return {roles,warnings}
}
