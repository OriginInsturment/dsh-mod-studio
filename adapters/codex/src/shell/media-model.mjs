export const categories={
 all:'全部素材',images:'全部图片',cards:'卡面',frames:'卡框',portraits:'角色立绘',effects:'战斗特效',relics:'遗物',powers:'状态',potions:'药水',icons:'通用图标',ui:'界面',backgrounds:'背景',
 audio:'全部音频',music:'音乐',sfx:'音效',scene:'场景与动画',other:'其他资源'
}
export const pictureKinds=['images','cards','frames','portraits','effects','relics','powers','potions','icons','ui','backgrounds']
export const audioKinds=['audio','music','sfx']
export const cleanPath=p=>String(p||'').replaceAll('\\','/').replace(/^res:\/\//i,'').replace(/^\/+/,'')
export const isAudio=p=>/\.(mp3|wav|ogg)$/i.test(p)
export const isPicture=p=>/\.(png|webp|jpe?g)$/i.test(p)
export function categoryOf(file){
 const p='/'+cleanPath(file.path).toLowerCase()
 const canonical=p.match(/^\/[^/]+\/(audio|images)\/([^/]+)\//)
 if(canonical?.[1]==='audio'&&isAudio(p)&&['music','sfx'].includes(canonical[2]))return canonical[2]
 if(canonical?.[1]==='images'&&isPicture(p)&&pictureKinds.includes(canonical[2]))return canonical[2]
 if(file.type==='音频'||isAudio(p)){
  if(/\/(sound_effects?|effects?|sfx|se|voices?|音效|语音)\//.test(p))return 'sfx'
  if(/\/(music|bgm|soundtrack|音乐|配乐)\//.test(p))return 'music'
  return 'audio'
 }
 if(file.type==='图片'||isPicture(p)||p.endsWith('.svg')){
  if(/\/(card_frames?|frames?|卡框)\//.test(p))return 'frames'
  if(/\/(effects?|vfx|特效)\//.test(p))return 'effects'
  if(/\/(card_portraits?|card_art|cards?|卡面|卡图)\//.test(p))return 'cards'
  if(/\/(relics?|relic_icons?|遗物)\//.test(p))return 'relics'
  if(/\/(powers?|power_icons?|buffs?|状态)\//.test(p))return 'powers'
  if(/\/(potions?|potion_icons?|药水)\//.test(p))return 'potions'
  if(/\/(backgrounds?|events?|bg|背景)\//.test(p))return 'backgrounds'
  if(/\/(icons?|图标)\//.test(p))return 'icons'
  if(/\/(portraits?|characters?|character_portraits?|heroes|立绘)\//.test(p))return 'portraits'
  if(/\/(ui|interface|frames?|界面)\//.test(p))return 'ui'
  return 'images'
 }
 return ['Spine','动画','场景','着色器','资源'].includes(file.type)||/\.(tscn|tres|gdshader|gdshaderinc|anim|scn|res)$/i.test(p)?'scene':'other'
}
export const mediaRows=(files,category,query='',filter='全部')=>files.filter(f=>{
 const role=categoryOf(f)
 return (category==='all'||category===role||category==='images'&&pictureKinds.includes(role)||category==='audio'&&audioKinds.includes(role))&&
 f.path.toLowerCase().includes(query.trim().toLowerCase())&&
 (filter==='全部'||filter===f.type||filter==='缺失'&&f.missing||filter==='重复内容'&&f.duplicate||filter==='待核对'&&f.unknown)
})
export function sizeOf(n){
 return n==null?'大小未知':n<1024?n+' B':n<1048576?Math.ceil(n/1024)+' KiB':(n/1048576).toFixed(1)+' MiB'
}

export function mediaItemName(items,id){
 const item=items?.find(x=>x.id===id)
 if(!item)return '对象已失效 · '+String(id).slice(0,8)
 const label=item.name+' · '+(item.kindName||item.kind)
 const twins=items.filter(x=>x.name===item.name&&(x.kindName||x.kind)===(item.kindName||item.kind))
 if(twins.length===1)return label
 let length=6
 while(length<id.length&&twins.some(x=>x!==item&&x.id.slice(0,length)===id.slice(0,length)))length++
 return label+' · '+id.slice(0,length)
}
