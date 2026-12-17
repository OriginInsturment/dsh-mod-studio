import {useRef,useState} from 'react'
import {studioElement as h} from '../client-bridge.mjs'
import {cleanPath} from './media-model.mjs'

const initial={zoom:100,x:0,y:0,flip:false}
const backgrounds={scene:'选人',dark:'深色',light:'浅色',alpha:'透明格'}
const dataPrefix='data:image/png;base64,'
const clamp=n=>Math.max(-50,Math.min(50,Math.round(n)))
const display=v=>v==null||v===''?'—':v
const normalized=p=>cleanPath(p).normalize('NFC').toLowerCase()
const copyStem=file=>(Array.from(cleanPath(file.path).split('/').at(-1).replace(/\.[^.]*$/,'').replace(/[^\p{L}\p{N}_-]/gu,'_')).slice(0,72).join('')||'image')+'_portrait'

export function portraitRoster({state,drafts={},focus},file){
 const rows=new Map()
 function add(hero,source){
  if(!hero?.className||rows.has(hero.className))return
  rows.set(hero.className,{...hero,source})
 }
 add(drafts.character,'当前草稿')
 for(const hero of drafts.characters||[])add(hero,'角色预设')
 for(const hero of state.project.characters||[])add(hero,'工程扫描')
 const all=[...rows.values()]
 const preferred=focus?.sourceTab==='character'&&all.find(hero=>[hero.title,hero.className].includes(focus.sourceName)&&focus.sourceName)
 const match=preferred||all.find(hero=>hero.image&&normalized(hero.image)===normalized(file.path))
 return match?[match,...all.filter(x=>x!==match)]:all
}

// Both preview and output use contain, then scale about the centre and translate in frame percentages.
export function portraitCopy(image,stem,{zoom,x,y,flip},canvas=document.createElement('canvas')){
 const {naturalWidth:w,naturalHeight:h}=image
 if(!w||!h||w*h>33554432)throw Error('原图尺寸无效或超过 3200 万像素。')
 if(!/^[\p{L}\p{N}_-]{1,90}$/u.test(stem))throw Error('副本名称限 1 至 90 个文字、数字、下划线或连字符。')
 for(const width of [800,720,640,560,480,400]){
  const height=width*5/4
  canvas.width=width
  canvas.height=height
  const g=canvas.getContext('2d')
  if(!g)throw Error('当前宿主不支持 PNG 导出。')
  const ratio=Math.min(width/w,height/h)*zoom/100
  g.imageSmoothingQuality='high'
  g.translate(width*(.5+x/100),height*(.5+y/100))
  g.scale(flip?-1:1,1)
  g.drawImage(image,-w*ratio/2,-h*ratio/2,w*ratio,h*ratio)
  const url=canvas.toDataURL('image/png')
  if(!url.startsWith(dataPrefix))throw Error('PNG 编码失败，请重试。')
  const content=url.slice(dataPrefix.length)
  if(content.length*3/4-(content.match(/=+$/)?.[0].length||0)>1048576)continue
  const pixels=g.getImageData(0,0,width,height).data
  for(let i=3;i<pixels.length;i+=4){
   if(pixels[i])return {filename:stem+'_'+width+'x'+height+'.png',category:'portraits',content}
  }
  throw Error('画框内没有可见内容，请重置构图或检查原图。')
 }
 throw Error('PNG 仍超过 1 MiB，请先精简原图。')
}

export function PortraitStudio({ctx,file,src,onCopy,close,openBrief}){
 const roster=portraitRoster(ctx,file)
 const [id,choose]=useState(''),[back,setBack]=useState('scene'),[pose,setPose]=useState(initial)
 const [stem,rename]=useState(()=>copyStem(file))
 const [loaded,ready]=useState(null),[error,warn]=useState(''),[busy,wait]=useState(false)
 const image=useRef(null),drag=useRef(null)
 const hero=roster.find(v=>v.className===id)||roster[0]
 const tint=/^#[0-9a-f]{6}$/i.test(hero?.color)?hero.color:'#8974e1'
 const change=patch=>{setPose(old=>({...old,...patch}));warn('')}
 const start=e=>{
  if(e.button!==0||!e.isPrimary||busy||loaded!==src)return
  const {width,height}=e.currentTarget.getBoundingClientRect()
  e.currentTarget.setPointerCapture(e.pointerId)
  drag.current={id:e.pointerId,left:e.clientX,top:e.clientY,width,height,...pose}
 }
 const move=e=>{
  const d=drag.current
  if(!d||d.id!==e.pointerId||busy)return
  change({x:clamp(d.x+(e.clientX-d.left)*100/d.width),y:clamp(d.y+(e.clientY-d.top)*100/d.height)})
 }
 const nudge=e=>{
  const offset={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key]
  if(!offset||busy)return
  e.preventDefault()
  change({x:clamp(pose.x+offset[0]),y:clamp(pose.y+offset[1])})
 }
 const slider=(key,label,min,max)=>h('label',{className:'ps-slider'},label,
  h('input',{type:'range',min,max,value:pose[key],'aria-label':label,'aria-valuetext':pose[key]+'%',disabled:busy,onChange:e=>change({[key]:Number(e.target.value)})}),
  h('span',null,pose[key]+'%'))
 async function save(){
  if(busy||loaded!==src||!image.current)return
  wait(true);warn('')
  try{
   if(ctx.isCurrentProject?.()===false)throw Error('工程已切换，请重新选择立绘。')
   await onCopy(portraitCopy(image.current,stem,pose))
  }catch(e){warn(e.message)}
  finally{wait(false)}
 }
 const button=(text,onClick,props={})=>h('button',{className:'btn sm',type:'button',onClick,disabled:busy,...props},text)
 return h('div',{className:'portrait-studio'},
  h('div',{className:'ps-left'},
   h('div',{className:'ps-bar',role:'group','aria-label':'预览背景'},
    h('strong',null,'背景对照'),
    ...Object.entries(backgrounds).map(([key,name])=>button(name,()=>setBack(key),{key,'aria-pressed':back===key}))),
   h('div',{className:'ps-stage ps-'+back,style:{'--ps-tint':tint}},
    back==='scene'&&h('div',{className:'ps-bio'},
     h('small',null,hero?.source||'自由预览'),
     h('strong',{title:hero?.title||hero?.className},hero?.title||hero?.className||'未选择角色'),
     hero&&h('div',{className:'ps-stats'},h('span',null,'生命上限 ',h('b',null,display(hero.maxHp))),h('span',null,'初始金币 ',h('b',null,display(hero.startingGold)))),
     h('div',{className:'ps-desc',title:hero?.description},hero?.description||(!hero?'工程中暂无角色，仍可调整立绘。':''))),
    h('div',{className:'ps-frame',role:'group','aria-label':'立绘画框，可用方向键移动',tabIndex:0,onKeyDown:nudge,
     onPointerDown:start,onPointerMove:move,onLostPointerCapture:()=>{drag.current=null}},
     src&&h('img',{key:file.path,ref:image,src,alt:'立绘构图',draggable:false,
      onLoad:()=>ready(src),onError:()=>{ready(null);warn('无法解码立绘，请检查图片格式。')},
      style:{transform:'translate('+pose.x+'%,'+pose.y+'%) scale('+(pose.flip?-1:1)*pose.zoom/100+','+pose.zoom/100+')'}}))),
   h('div',{className:'ps-note'},'拖动立绘或用方向键微调。选人效果为设计示意，实际显示以游戏为准。')),
  h('div',{className:'ps-controls'},
   h('label',null,'对照角色',
    h('select',{value:hero?.className||'',disabled:!hero||busy,onChange:e=>choose(e.target.value)},
     ...roster.map(v=>h('option',{key:v.className,value:v.className},(v.title?v.title+' · ':'')+v.className+'（'+v.source+'）')),
     !hero&&h('option',{value:''},'暂无工程角色'))),
   h('div',{className:'ps-bar'},h('strong',null,'构图'),button('水平镜像',()=>change({flip:!pose.flip}),{'aria-pressed':pose.flip}),button('重置',()=>change(initial))),
   slider('zoom','缩放',25,300),slider('x','水平',-50,50),slider('y','垂直',-50,50),
   h('div',{className:'ps-export'},
    h('label',null,'PNG 副本名称',h('input',{type:'text',value:stem,maxLength:90,disabled:busy,onChange:e=>{rename(e.target.value);warn('')}})),
    h('div',{className:'ps-note'},'仅导出框内立绘，保留原图透明度。最大 800 × 1000，超过 1 MiB 时等比缩小，文件名附尺寸。'),
    h('div',{className:'ps-note'},'下一步确认导入，不会自动绑定角色。')),
   (error||!src)&&h('div',{role:'alert'},error||'无法读取原图。'),
   h('div',{className:'ps-actions'},openBrief&&button('提示词与参考图',openBrief),button('取消',close),button('预览另存',save,{className:'btn sm ac',disabled:busy||!src||loaded!==src||!stem}))))
}
