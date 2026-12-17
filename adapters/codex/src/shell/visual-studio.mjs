import {useEffect,useRef,useState,useMemo} from 'react'
import {h,btn,hint,input,row,select,check} from './design-ui.mjs'
import {libraryRows} from './content-model.mjs'
import {mediaItemName,cleanPath} from './media-model.mjs'

export function FrameStudio({ctx,file,close}){
 const {project}=ctx.state,tools=ctx.contentTools
 const cards=libraryRows('cards',ctx.drafts||{},project)
 const [id,pick]=useState(cards[0]?.id||''),[up,upgrade]=useState(false)
 const card=cards.find(r=>r.id===id)?.item||{type:'Attack',rarity:'Common',title:'卡框预览',cost:1,keywords:[]}
 const show=(frame,title)=>h('div',{className:'vs-card'},h('strong',null,title),
  h('div',null,h(tools.GameCard,{t:ctx.t,card:{...card,frame},keywordIndex:tools.keywordLibraryIndex(project,ctx.drafts?.keywords||[]),upgraded:up,size:'large',showStatus:false})))
 return h('div',{className:'vs-panel'},
  row(select('对照卡牌',id,['',...cards.map(r=>r.id)],pick,k=>{const r=cards.find(x=>x.id===k);return r?(r.item.title||r.item.className)+' · '+(r.draft?'预设':'工程'):'通用卡牌'}),check('升级后',up,upgrade)),
  h('div',{className:'vs-pair'},show('','默认卡框'),show(file.path,'自定义卡框')),
  hint('仅比较显示。要应用到卡牌，请在卡牌预设中选择卡框并核对生成差异。'),
  row(h('code',null,file.path),btn('关闭',close)))
}

const roleText={portrait:'角色立绘',effect:'战斗特效'}
const presets={portrait:['默认','待机','攻击','受击','胜利','战败'],effect:['打出','命中','触发','损毁','结束']}
function effectIssue(f,m){
 if(!m||f.role!=='effect')return ''
 const between=(n,max)=>Number.isInteger(+n)&&n>=1&&n<=max
 if(!between(f.frames,128)||!between(f.columns,+f.frames)||!between(f.fps,60)||!between(f.repeat,10))return '请检查帧数、列数、帧率和播放次数。'
 if(+f.frames>1&&(!/\.png$/i.test(m.path)||!m.width||!m.height||m.width%f.columns||m.height%Math.ceil(f.frames/f.columns)))return '多帧图请使用 PNG，宽高应能被网格整除。'
 return ''
}
function EffectPreview({form,src,issue}){
 const [playing,play]=useState(false),[index,frame]=useState(0)
 const total=+form.frames,columns=+form.columns,rows=Math.ceil(total/columns)
 useEffect(()=>{play(false);frame(0)},[form,src])
 useEffect(()=>{
  if(!playing||issue)return
  const start=performance.now()
  let animation
  function tick(now){
   const n=Math.floor(Math.max(0,now-start)*form.fps/1000)
   if(n>=total*form.repeat){play(false);frame(total-1);return}
   frame(n%total);animation=requestAnimationFrame(tick)
  }
  animation=requestAnimationFrame(tick)
  return ()=>cancelAnimationFrame(animation)
 },[form,playing,issue,total])
 const left=({施放者:25,目标:75,全屏:50})[form.anchor]
 return h('div',{className:'vs-stage-wrap'},
  h('div',{className:'vs-stage'},
   ...['施放者','目标'].map((s,i)=>h('div',{key:i,className:'vs-mark',style:{left:(i?75:25)+'%'}},h('span',null,s))),
   src&&!issue&&h('div',{className:'vs-sprite',style:{left:left+'%',width:(form.anchor==='全屏'?100:34)*form.scale+'%',aspectRatio:(form.width||1)*rows/((form.height||1)*columns),
     backgroundImage:'url("'+src+'")',backgroundSize:columns*100+'% '+rows*100+'%',backgroundPosition:(columns===1?0:index%columns*100/(columns-1))+'% '+(rows===1?0:Math.floor(index/columns)*100/(rows-1))+'%'}})),
  row(btn(playing?'停止':'播放预览',()=>{if(!playing)frame(0);play(!playing)},true,!!issue||!src||total<=1),
   h('input',{type:'range',min:0,max:Math.max(0,total-1),value:index,'aria-label':'预览帧',disabled:!!issue||total<=1,onChange:e=>{play(false);frame(+e.target.value)}}),
   hint(issue||('第 '+(index+1)+' / '+total+' 帧'))),
  hint('按从左到右、从上到下读取等宽帧。单帧图片预览静态位置。'))
}

export function VisualStudio({ctx,file,src,role,close,onSaved}){
 const root=ctx.state.root,portrait=role==='portrait'
 const [data,set]=useState(),[form,edit]=useState(),[preview,review]=useState(),[error,warn]=useState(''),[busy,wait]=useState(false)
 const active=useRef(true)
 const call=(op,args)=>ctx.api('b2-visual-'+op,{projectRoot:root,...args})
 const display=useMemo(()=>({...form,width:file.width,height:file.height}),[form,file.width,file.height])
 const related=x=>x.role===role&&cleanPath(x.path)===file.path
 const fresh=(d)=>({subject:portrait?(d.heroes.find(h=>h.name===ctx.focus?.sourceName)?.id||d.heroes[0]?.id||''):(d.items.find(x=>x.id===ctx.focus?.itemId)?.id||''),
  event:presets[role][0],frames:1,columns:1,fps:12,repeat:1,scale:1,anchor:'目标'})
 useEffect(()=>{
  active.current=true
  let live=true
  call('list').then(d=>{if(live){set(d);edit(d.slots.find(related)||fresh(d))}},e=>{if(live)warn(e.message)})
  return ()=>{live=false;active.current=false}
 },[root,file.path,role])
 if(!data||!form)return hint(error||'读取中…')
 const slots=data.slots.filter(x=>x.role===role)
 const match=x=>x.subject===form.subject&&x.event.normalize('NFC').toLowerCase()===form.event.trim().normalize('NFC').toLowerCase()
 const old=slots.find(match)
 const options=portrait?data.heroes:data.items
 const name=id=>!id?'通用':portrait?(data.heroes.find(h=>h.id===id)?.name||'失效角色')+' · '+id:mediaItemName(data.items,id)
 const format=x=>x?name(x.subject)+' / '+x.event+' · '+x.path+(portrait?'':' · '+x.frames+' 帧 · '+x.fps+' fps · '+x.columns+' 列 · '+x.anchor+' · '+x.scale+' 倍 · '+x.repeat+' 次'):'无'
 const patch=v=>{if(!busy&&!preview){edit({...form,...v});review(null);warn('')}}
 const issue=effectIssue({...form,role},file)
 async function submit(remove=false,confirm=false){
  if(busy)return
  wait(true);warn('')
  try{
   const {frames,columns,fps,scale,repeat,anchor,subject,event}=form
   const slot=remove?old:{role,subject,event:event.trim(),path:file.path,digest:file.digest,...(portrait?{}:{frames:+frames,columns:+columns,fps:+fps,repeat:+repeat,scale:+scale,anchor})}
   const request=confirm?preview.request:{revision:data.revision,slot,remove}
   const result=await call('save',confirm?{...request,confirm:true,stamp:preview.stamp}:request)
   if(!active.current)return
   if(!confirm){review({...result,request});return}
   await onSaved()
   close()
  }catch(e){warn(e.message);review(null)}finally{wait(false)}
 }
 const number=(key,label,max)=>h('label',null,label,input(label,String(form[key]),v=>patch({[key]:v}),{min:1,max,type:'number'}))
 return h('div',{className:'vs-panel'},
  h('div',{className:'vs-columns'},
   h('div',null,
    portrait?h('div',{className:'vs-portrait'},src?h('img',{src,alt:'当前立绘'}):hint('图片缺失')):h(EffectPreview,{form:display,src,issue}),
    h('h3',null,portrait?'角色已有状态':'关联对象的已有特效'),
    row(...slots.filter(x=>x.subject===form.subject).map(x=>btn(x.event+(related(x)?' · 当前图':''),()=>patch({...x}),match(x),busy||!!preview,{key:x.event,title:x.path}))),
    hint('同一对象和事件只保存一份绑定。更换图片前请核对下方差异。')),
   h('fieldset',{disabled:busy||!!preview},
    h('label',null,portrait?'对照角色':'关联对象',select('绑定目标',form.subject,['',...new Set([...options.map(x=>x.id),...(form.subject?[form.subject]:[])])],v=>patch({subject:v}),id=>id?name(id):portrait?'请选择角色':'通用特效')),
    h('label',null,portrait?'角色状态':'触发事件',input('绑定事件',form.event,v=>patch({event:v}),{maxLength:80})),
    row(...presets[role].map(v=>btn(v,()=>patch({event:v}),v===form.event,false,{key:v}))),
    !portrait&&h('div',{className:'vs-numbers'},number('frames','总帧数',128),number('columns','每行列数',128),number('fps','每秒帧数',60),number('repeat','播放次数',10)),
    !portrait&&h('label',null,'显示位置',select('显示位置',form.anchor,['施放者','目标','全屏'],v=>patch({anchor:v}))),
    !portrait&&h('label',null,'缩放 · '+form.scale+'×',h('input',{type:'range',min:.25,max:3,step:.05,value:form.scale,onChange:e=>patch({scale:Number(e.target.value)})})),
    old&&hint('已绑定 · '+old.path+(old.digest!==file.digest?' · 与当前图片不同':'')),
    portrait&&!options.length&&hint('请先在角色页创建角色。'),
    row(btn('预览绑定',()=>submit(),true,!!issue||!src||!form.event.trim()||portrait&&!form.subject),
     old&&related(old)&&btn('解除绑定',()=>submit(true))))),
  preview&&h('div',{className:'vs-preview'},h('b',null,'原有'),h('span',null,format(preview.before)),h('b',null,'变更'),h('span',null,format(preview.after))),
  error&&h('p',{role:'alert'},error),
  row(hint('保存到工程设计记录，未接入游戏回调。'),btn('关闭',close,false,busy),preview&&btn('返回调整',()=>review(null),false,busy),preview&&btn(preview.after?'确认保存':'确认解除',()=>submit(false,true),true,busy)))
}
