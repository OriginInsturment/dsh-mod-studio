import {useEffect,useMemo,useState} from 'react'
import {h,btn,input} from './design-ui.mjs'
import {isPicture} from './media-model.mjs'
import {artGroups} from '../art-roles.mjs'

const notes={
 counter:'原版由 EnergyCounterPath 加载表盘场景，包含图层、数值和前后特效。Tarnished 用多层纹理和着色器，LeiHeng 在表盘场景中引用角色目录的贴图。',
 cost:'卡牌费用位置的大图。核对卡池的 BigEnergyIconPath，Tarnished 和 LeiHeng 分别使用 CardEnergyIcon_Main.png 和 big_energy.png。',
 textEnergy:'说明文字里的小图。核对 TextEnergyIconPath，例为 text_energy.png。原版在 sprite_fonts 目录使用 *_energy_icon.png。',
 frames:'核对卡框图、边框和材质。原版按卡池的 CardFrameMaterialPath 选取材质，图集中的 card_frame_* 区分牌型。',
 cards:'核对 card_portraits 目录里的卡图。卡框和费用图可单独查看。',
 select:'核对选人头像、锁定头像、背景和过渡。LeiHeng 的 CustomCharacterSelectBg 指向选人背景场景。',
 character:'核对角色立绘、战斗动画、手势和商店等场景。CustomVisualPath 可指向角色动画场景。',
 ui:'核对角标、地图标记、按钮和面板。常见位置为 images/ui 和 images/charui。',
 effects:'核对特效场景、粒子贴图和着色器。表盘前后特效也可能被表盘场景引用。',
 background:'核对事件、背景目录里的场景与贴图。选人背景请看「选人」。',
 icons:'核对遗物、药水、能力和附魔图标。常见目录包括 relics、potions 和 powers。'
}
const name=p=>p.split('/').at(-1)
const ids=Object.keys(artGroups)
const pageSize=24

function ArtRow({file,links,ctx,active,open,locked,paths}){
 const [broken,fail]=useState(false)
 const {path,type,unknown,digest}=file
 const image=!unknown&&!broken&&isPicture(path)&&ctx?.contentTools?.assetUrl?.(path)
 const source=links.find(r=>r.file&&paths.has(r.file))
 const evidence=links.map(r=>r.file?r.via+' · '+r.file+' 第 '+r.line+' 行':r.via)
 return h('div',{className:'art-row'},
  h('button',{type:'button',className:'art-target',title:path,disabled:locked,'aria-pressed':active,onClick:()=>open(path)},
   h('span',{className:'media-thumb'},image?h('img',{key:digest,src:image,alt:'',loading:'lazy',onError:()=>fail(true)}):unknown?'待核对':type),
   h('span',{className:'art-file'},h('b',null,name(path)),h('small',null,path),
    h('span',{className:'art-via',title:evidence[0]},evidence[0]))),
  (source||links.length>1)&&h('div',{className:'art-context'},
   links.length>1&&h('details',null,h('summary',null,'另有 '+(links.length-1)+' 处引用'),...evidence.slice(1).map(s=>h('small',{key:s},s))),
   source&&btn('查看引用来源',()=>open(source.file),false,locked,{title:source.file})))
}

export function ArtRoles({report,files=[],selected,onSelect,open,ctx,locked=false}){
 const prior=ctx?.view?.roles
 const [choice,choose]=useState(prior?.choice||''),[max,count]=useState(pageSize),[query,search]=useState(prior?.query||'')
 useEffect(()=>{if(ctx?.view)ctx.view.roles={choice,query}},[ctx?.view,choice,query])
 const {groups,paths}=useMemo(()=>{
  const groups=Object.fromEntries(ids.map(id=>[id,[]])),paths=new Set()
  for(const file of files){
   if(file.missing)continue
   paths.add(file.path)
   const refs=report?.roles?.[file.path]
   if(!Array.isArray(refs))continue
   for(const id of new Set(refs.map(r=>r.id))){
    if(Object.hasOwn(groups,id))groups[id].push({file,links:refs.filter(r=>r.id===id)})
   }
  }
  for(const group of Object.values(groups))group.sort((a,b)=>Number(!!b.links[0].file)-Number(!!a.links[0].file))
  return {groups,paths}
 },[files,report])
 if(!report)return h('div',{className:'art-roles',role:'status'},'正在整理美术用途…')
 const id=choice||ids.find(k=>groups[k].length)||ids[0]
 const switchTo=k=>{choose(k);count(pageSize);search('');onSelect?.(k)}
 const term=query.trim().toLowerCase()
 const matches=!term?groups[id]:groups[id].filter(({file,links})=>[file.path,...links.map(r=>r.via+' '+(r.file||''))].some(s=>s.toLowerCase().includes(term)))
 const rows=matches.slice(0,max)
 const current=matches.find(r=>r.file.path===selected)
 if(current&&!rows.includes(current))rows.unshift(current)
 return h('div',{className:'art-roles'},
  h('div',{className:'media-caption'},h('strong',null,'美术用途'),h('small',null,'只读 · 按静态引用和路径分组')),
  h('div',{className:'art-groups',role:'group','aria-label':'美术用途分组'},
   ...ids.map(k=>h('button',{key:k,type:'button',disabled:locked,'aria-pressed':k===id,onClick:()=>switchTo(k)},artGroups[k],h('small',null,groups[k].length)))),
  h('div',{className:'art-note'},notes[id]),
  report.warnings?.length>0&&h('div',{className:'media-notice',role:'status'},report.warnings.join(' ')),
  groups[id].length>0&&input('搜索素材路径、属性或引用文件',query,v=>{search(v);count(pageSize);onSelect?.(id)},{type:'search',disabled:locked}),
  !rows.length&&h('small',null,term?'未匹配当前搜索条件。':'当前工程未识别到这类素材。动态拼接路径需手动核对。'),
  ...rows.map(({file,links})=>h(ArtRow,{key:file.path+':'+(file.digest||''),file,links,ctx,active:file.path===selected,open,locked,paths})),
  matches.length>max&&btn('显示更多 · 共 '+matches.length+' 项',()=>count(max+pageSize),false,locked))
}
