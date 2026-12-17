import {mediaItemName} from './media-model.mjs'
import {useEffect,useState} from 'react'
import {h,btn,check,hint,input,select} from './design-ui.mjs'
import {categoryOf} from './media-model.mjs'

const kinds={music:'场景音乐',sfx:'技能音效'}
const defaults={music:['战斗','首领战','地图','商店','胜利'],sfx:['打出','命中','触发','结束']}
const normalized=value=>value.normalize('NFC').toLowerCase()
function fresh(file,kind=categoryOf(file)==='sfx'?'sfx':'music'){
 return {kind,target:defaults[kind][0],itemId:'',volume:80,loop:false,start:'0',end:''}
}
function draft(c){
 return {...c,start:String(c.start),end:c.end===null?'':String(c.end)}
}
function usePlayer(player,loaded,form,setForm){
 const [length,setLength]=useState(0)
 const start=Number(form.start),end=form.end===''?length:Number(form.end)
 const invalid=form.loop&&(!length||form.start===''||!(start>=0&&end>start&&end<=length))
 useEffect(()=>{
  const audio=player?.current
  if(!audio){setLength(0);return}
  const metadata=()=>setLength(Number.isFinite(audio.duration)?audio.duration:0)
  metadata()
  audio.addEventListener('durationchange',metadata)
  return ()=>audio.removeEventListener('durationchange',metadata)
 },[player,loaded])
 useEffect(()=>{
  const audio=player?.current
  if(!audio)return
  audio.volume=form.volume/100
  const sync=()=>{
   const volume=Math.round(audio.volume*100)
   setForm(current=>current.volume===volume?current:{...current,volume})
  }
  audio.addEventListener('volumechange',sync)
  return ()=>audio.removeEventListener('volumechange',sync)
 },[player,loaded,form.volume])
 useEffect(()=>{
  const audio=player?.current
  if(!audio||!form.loop||invalid)return
  // Native looping keeps playback user-initiated, even when the endpoint is the track end.
  audio.loop=true
  let frame
  function clamp(){
   if(!audio.seeking&&(audio.currentTime<start||audio.currentTime>=end))audio.currentTime=start
  }
  function tick(){
   cancelAnimationFrame(frame)
   if(!audio.paused){clamp();frame=requestAnimationFrame(tick)}
  }
  audio.addEventListener('play',tick)
  audio.addEventListener('timeupdate',clamp)
  tick()
  return ()=>{
   cancelAnimationFrame(frame)
   audio.removeEventListener('play',tick)
   audio.removeEventListener('timeupdate',clamp)
   audio.loop=false
  }
 },[player,loaded,form.loop,invalid,start,end])
 return {length,invalid}
}

export function SoundCues({ctx,file,player,loaded=true,onSaved,locked=false}){
 const projectRoot=ctx.state.root
 const [data,setData]=useState(),[form,setForm]=useState(()=>fresh(file)),[preview,review]=useState()
 const [busy,wait]=useState(false),[error,warn]=useState(''),[message,notice]=useState('')
 const call=(op,args)=>ctx.api('b2-cues-'+op,{projectRoot,...args})
 const {length,invalid}=usePlayer(player,loaded,form,setForm)
 const matches=c=>normalized(c.path)===normalized(file.path)
 useEffect(()=>{
  if(preview?.after&&preview.after.volume!==form.volume&&!busy){
   review(null);notice('试听音量已调整，请重新预览。')
  }
 },[form.volume,preview,busy])
 useEffect(()=>{
  let live=true
  setData(null);review(null);warn('');notice('')
  call('list').then(result=>{
   if(!live)return
   const first=result.cues.find(matches)
   setData(result);setForm(first?draft(first):fresh(file))
  },e=>{if(live)warn(e.message)})
  return ()=>{live=false}
 },[projectRoot,file.path,file.digest])
 if(!data)return error?h('p',{role:'alert'},error):hint('正在读取音频绑定…')
 const cues=data.cues.filter(matches)
 const name=id=>mediaItemName(data.items,id)
 const title=c=>(c.itemId?name(c.itemId)+' · ':'')+c.target
 const describe=c=>c?kinds[c.kind]+' · '+title(c)+' · '+c.path+' · '+c.volume+'% · '+
  (c.loop?c.start+'–'+(c.end??'末尾')+' 秒循环':'单次'):'无绑定'
 const patch=change=>{setForm(current=>({...current,...change}));review(null);warn('');notice('')}
 const same=c=>c.kind===form.kind&&c.itemId===form.itemId&&normalized(c.target)===normalized(form.target.trim())
 const previous=data.cues.find(same)
 async function submit(remove=false,confirm=false){
  if(busy||locked)return
  wait(true);warn('');notice('')
  try{
   const cue=remove?previous:{
    kind:form.kind,target:form.target.trim(),itemId:form.itemId,path:file.path,digest:file.digest,volume:form.volume,
    loop:form.loop,start:form.loop?Number(form.start):0,end:form.loop&&form.end!==''?Number(form.end):null
   }
   const request=confirm?preview.request:{cue,remove,revision:data.revision}
   const result=await call('save',confirm?{...request,confirm:true,stamp:preview.stamp}:request)
   if(!confirm){review({...result,request});return}
   review(null);setData(result)
   const next=request.remove?result.cues.find(matches):request.cue
   setForm(next?draft(next):fresh(file))
   notice(request.remove?'已解除音频绑定。':'已保存音频设计。')
   await onSaved?.()
  }catch(e){review(null);warn(e.message)}
  finally{wait(false)}
 }
 const field=(text,control)=>h('label',null,h('span',null,text),control)
 const point=(key,label)=>field(label,input(label,form[key],v=>patch({[key]:v}),{type:'number',step:'any',min:0,max:length||undefined,placeholder:key==='end'?'末尾':'0'}))
 const unavailable=!file.digest||file.missing||file.unknown
 return h('section',{className:'sound-cues','aria-label':'音频设计'},
  h('div',{className:'media-caption'},h('strong',null,'音频设计'),h('span',null,'已绑定 '+cues.length)),
  h('fieldset',{disabled:busy||locked||!!preview},
   !!cues.length&&h('div',{className:'sound-tags'},...cues.map((c,i)=>btn(title(c),()=>patch(draft(c)),same(c),false,{key:i,title:describe(c),'aria-pressed':same(c)}))),
   h('div',{className:'sound-kinds'},...Object.keys(kinds).map(k=>btn(kinds[k],()=>k!==form.kind&&patch({kind:k,target:defaults[k][0]}),k===form.kind,false,{key:k,'aria-pressed':k===form.kind}))),
   field(form.kind==='music'?'场景名称':'技能或触发时机',input(form.kind==='music'?'场景名称':'技能或触发时机',form.target,v=>patch({target:v}),{maxLength:80})),
   h('div',{className:'sound-suggestions'},...defaults[form.kind].map(v=>h('button',{type:'button',key:v,onClick:()=>patch({target:v}),'aria-pressed':form.target===v},v))),
   !!(data.items.length||form.itemId)&&field('关联对象',select('音频关联对象',form.itemId,['',...new Set([...data.items.map(x=>x.id),...(form.itemId?[form.itemId]:[])])],itemId=>patch({itemId}),id=>id?name(id):'不限定对象')),
   previous&&matches(previous)&&previous.digest!==file.digest&&hint('绑定文件已变化或缺失，请重新核对。'),
   previous&&!matches(previous)&&hint('该用途当前绑定 '+previous.path+'，保存将替换。'),
   !unavailable&&h('div',{className:'sound-volume'},h('span',null,'音量'),
    h('input',{type:'range',min:0,max:100,value:form.volume,'aria-label':'试听音量',onChange:e=>patch({volume:Number(e.target.value)})}),
    h('output',null,form.volume+'%')),
   !unavailable&&check('循环试听',form.loop,loop=>patch({loop})),
   form.loop&&!unavailable&&h('div',{className:'sound-range'},point('start','起点（秒）'),point('end','终点（秒）')),
   invalid&&!unavailable&&hint(length?'请将起止点依次设在 0 至 '+length.toFixed(3)+' 秒内。':'请先载入音频以核对时长。'),
   !preview&&h('div',{className:'sound-actions'},
    !unavailable&&btn('预览绑定',()=>submit(),true,invalid||!form.target.trim()),
    previous&&matches(previous)&&btn('解除绑定',()=>submit(true)))),
  preview&&h('div',{className:'sound-review'},h('strong',null,preview.after?'核对音频绑定':'核对解除绑定'),
   h('div',null,'原有 · '+describe(preview.before)),h('div',null,'变更 · '+describe(preview.after)),
   h('div',{className:'sound-actions'},btn('返回',()=>review(null),false,busy),
    btn(preview.after?'确认保存':'确认解除',()=>submit(false,true),true,busy||locked))),
  error&&h('p',{role:'alert'},error),message&&h('div',{role:'status'},message),
  hint('只保存工程设计和试听设置，不改源码，不启动游戏。'))
}
