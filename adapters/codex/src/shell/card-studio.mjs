import {useState,useRef,useEffect,useMemo} from 'react'
import {h,btn,row,input,select,hint,check} from './design-ui.mjs'
import {libraryRows,titles} from './content-model.mjs'
import {cleanPath} from './media-model.mjs'

// Keep in sync with the two art windows in game-card.css (300 × 422).
export const cardSize=rarity=>rarity==='Ancient'?[600,844]:[500,380]
const clamp=v=>Math.min(1,Math.max(0,v))
export function cropRect(sw,sh,dw,dh,zoom,x,y){
 const scale=Math.min(sw/dw,sh/dh)/Math.max(1,zoom)
 const w=Math.min(sw,scale*dw),h=Math.min(sh,scale*dh)
 return {x:(sw-w)*clamp(x),y:(sh-h)*clamp(y),w,h}
}
export const copyName=path=>path.split('/').at(-1).replace(/\.[^.]+$/,'').slice(0,82)+'-card.png'
const norm=v=>cleanPath(v).normalize('NFC').toLowerCase()
export function mediaRelations(drafts,project,path){
 const found=[],wanted=norm(path)
 for(const tab of ['cards','relics','powers','potions','enchantments','events']){
  for(const {item,id,draft,code} of libraryRows(tab,drafts||{},project||{})){
   const refs=[]
   for(const [v,from] of [[draft,'预设'],[code,'代码']]){
    if(!v)continue
    const hits=[v.portrait,v.frame,v.icon,v.bigIcon,v.backgroundImage,...(v.imageExists===false?[]:[v.image,v.imageResPath]),...(v.stages||[]).map(x=>x.backgroundImage)]
    if(hits.some(p=>typeof p==='string'&&p&&norm(p)===wanted))refs.push(from)
   }
   if(refs.length)found.push({tab,id,title:item.title||item.className,kind:titles[tab],via:refs.join('、')})
  }
 }
 const seen=new Set()
 for(const hero of [drafts?.character,...drafts?.characters||[],...project?.characters||[]]){
  if(!hero?.className||seen.has(hero.className))continue
  const match=[hero.portrait,hero.icon,hero.background,hero.backgroundImage,...(hero.imageExists===false?[]:[hero.image,hero.imageResPath])].some(v=>typeof v==='string'&&v&&norm(v)===wanted)
  if(!match)continue
  seen.add(hero.className)
  found.push({id:hero.uid||hero.className,file:hero.file,tab:'character',title:hero.title||hero.className,kind:hero.file?'角色':'角色预设',via:hero.file?'代码':'定位角色预设'})
 }
 return found
}
const initial={x:.5,y:.5,zoom:1}
function slider(label,k,crop,update,disabled=false){
 return h('label',{className:'art-slider'},h('span',null,label),
  h('input',{type:'range',min:k==='zoom'?1:0,max:k==='zoom'?4:1,step:.01,value:crop[k],disabled,
    'aria-label':label,onChange:e=>update({...crop,[k]:+e.target.value})}),
  h('output',null,Math.round(crop[k]*100)+'%'))
}
export function CardStudio({ctx,file,src,onCopy,close,frames=[],openBrief}){
 const tools=ctx.contentTools,project=ctx.state.project
 const rows=useMemo(()=>libraryRows('cards',ctx.drafts||{},project),[ctx.drafts,project])
 const suggested=rows.find(r=>ctx.focus?.sourceTab==='cards'&&r.id===ctx.focus?.sourceId)||
   rows.find(r=>[r.item.portrait,r.item.image,r.item.imageResPath].some(p=>p&&norm(p)===norm(file.path)))
 const [id,choose]=useState(suggested?.id||rows[0]?.id||''),[up,upgrade]=useState(false)
 const selected=rows.find(r=>r.id===id)
 const [type,kind]=useState('Attack'),[rare,rarity]=useState('Common')
 const [frame,border]=useState('original')
 const [filename,name]=useState(copyName(file.path)),[crop,update]=useState(initial)
 const [error,warn]=useState(''),[working,wait]=useState(false),[image,load]=useState(null)
 const drag=useRef(null)
 const card=selected?.item||{type,rarity:rare,cost:1,title:'卡面预览',description:'仅用于检查构图',keywords:[]}
 const [width,height]=cardSize(card.rarity)

 useEffect(()=>{
  const img=new Image()
  img.onload=()=>{if(img.naturalWidth*img.naturalHeight>33554432)warn('图片尺寸过大，请先缩小原图。');else load(img)}
  img.onerror=()=>warn('图片解码失败，请核对原文件。')
  img.src=src
  return ()=>{img.onload=null;img.onerror=null}
 },[src])
 const rect=useMemo(()=>image&&cropRect(image.width,image.height,width,height,crop.zoom,crop.x,crop.y),[image,width,height,crop])
 const preview=useMemo(()=>{
  if(!image)return ''
  const c=document.createElement('canvas')
  c.width=width;c.height=height
  const g=c.getContext('2d')
  g.imageSmoothingQuality='high'
  g.drawImage(image,rect.x,rect.y,rect.w,rect.h,0,0,width,height)
  return c.toDataURL('image/png')
 },[image,rect,width,height])
 const pan=(dx,dy)=>update(v=>({...v,x:clamp(v.x+dx),y:clamp(v.y+dy)}))
 async function save(){
  if(!preview||working)return
  wait(true);warn('')
  try{
   const content=preview.split(',')[1]
   if(atob(content).length>1048576)throw Error('副本超过 1 MiB。请换用较小或细节较少的原图。')
   await onCopy({filename:filename.trim(),content,category:'cards'})
  }catch(e){warn(e.message)}finally{wait(false)}
 }
 return h('div',{className:'art-workbench'},
  h('div',{className:'art-columns'},
   h('div',{className:'art-editor'},
    h('div',{className:'art-heading'},h('b',null,'原图取景'),hint(image?image.width+' × '+image.height:'正在解码')),
    image&&h('div',{className:'art-stage'},
     h('div',{className:'art-crop',tabIndex:0,role:'group','aria-label':'取景框，拖动或用方向键移动',
      onPointerDown:e=>{
       const el=e.currentTarget,b=el.getBoundingClientRect()
       el.setPointerCapture(e.pointerId);drag.current={id:e.pointerId,x:e.clientX,y:e.clientY,crop,w:b.width*(1-rect.w/image.width),h:b.height*(1-rect.h/image.height)}
      },onPointerMove:e=>{
       const d=drag.current
       if(!d||d.id!==e.pointerId)return
       update({...d.crop,x:d.w>.1?clamp(d.crop.x+(e.clientX-d.x)/d.w):.5,y:d.h>.1?clamp(d.crop.y+(e.clientY-d.y)/d.h):.5})
      },onLostPointerCapture:()=>{drag.current=null},
      onKeyDown:e=>{
       const a={ArrowLeft:[-.02,0],ArrowRight:[.02,0],ArrowUp:[0,-.02],ArrowDown:[0,.02]}[e.key]
       if(a){e.preventDefault();pan(...a)}
      }},
      h('img',{src,alt:'原始素材',draggable:false}),
      h('div',{className:'art-frame',style:{left:100*rect.x/image.width+'%',top:100*rect.y/image.height+'%',width:100*rect.w/image.width+'%',height:100*rect.h/image.height+'%'}}))),
    hint('拖动取景框或用方向键微调。卡框和文字只用于预览。'),
    slider('缩放','zoom',crop,update),slider('水平','x',crop,update,image&&rect.w>=image.width),slider('垂直','y',crop,update,image&&rect.h>=image.height),
    row(btn('重置取景',()=>update(initial)),openBrief&&btn('提示词与参考图',openBrief),hint('PNG · '+width+' × '+height))),
   h('div',{className:'art-composite'},
    h('div',{className:'art-heading'},h('b',null,'带框预览'),check('升级后',up,upgrade)),
    select('预览卡牌',id,['',...rows.map(x=>x.id)],choose,k=>{const v=rows.find(x=>x.id===k);return v?(v.item.title||v.item.className)+' · '+(v.draft?'预设':'源码'):'通用卡框'}),
    select('对照卡框',frame,['original','default',...frames],border,k=>k==='original'?'沿用卡牌的卡框':k==='default'?'默认卡框':k),
    !selected&&row(select('卡牌类型',type,['Attack','Skill','Power'],kind,k=>({Attack:'攻击',Skill:'技能',Power:'能力'})[k]),
     select('稀有度',rare,['Common','Uncommon','Rare','Ancient'],rarity,k=>({Common:'普通',Uncommon:'罕见',Rare:'稀有',Ancient:'先古'})[k])),
    h('div',{className:'art-card'},preview&&h(tools.GameCard,{card:{...card,frame:frame==='original'?card.frame||ctx.drafts?.settings?.cardFrame:frame==='default'?'':frame,image:file.path,imageExists:true},croppedArt:preview,keywordIndex:tools.keywordLibraryIndex(project,ctx.drafts?.keywords||[]),size:'large',upgraded:up,t:ctx.t,showStatus:false})))),
  error&&h('p',{role:'alert'},error),
  h('div',{className:'art-footer'},h('label',null,'副本文件名',input('副本文件名',filename,name,{maxLength:96})),
   btn('取消',close,false,working),btn('预览另存',save,true,working||!preview||!filename.trim())))
}
