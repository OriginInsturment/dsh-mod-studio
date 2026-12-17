import {useEffect,useRef,useState} from 'react'
import {studioElement as h} from '../client-bridge.mjs'
import {collabRequest} from './collaboration.mjs'

export function CollaborationChip({ctx,locked}){
 const [open,show]=useState(false),[state,set]=useState(null),[epoch,refresh]=useState(0)
 const trigger=useRef(null),live=useRef(ctx)
 live.current=ctx
 useEffect(()=>{
  const receive=e=>{if(e.detail?.root===ctx.state.root&&e.detail?.modId===ctx.state.project.modId)refresh(n=>n+1)}
  window.addEventListener('studio-collaboration-refresh',receive)
  return ()=>window.removeEventListener('studio-collaboration-refresh',receive)
 },[])
 useEffect(()=>{
  let active=true,timer
  async function poll(){
   try{
    const info=await collabRequest(live.current,'status')
    if(!active)return
    const tasks=info.bound&&info.online?(await collabRequest(live.current,'list')).tasks:[]
    if(active)set({info,running:tasks.filter(t=>['queued','running','applying','cancelling','waiting'].includes(t.status)).length,
      review:tasks.filter(t=>!t.purged&&(t.status==='review'||t.awaitingDependency&&t.status==='blocked')).length,
      issues:tasks.filter(t=>!t.purged&&(['unknown','failed','stale'].includes(t.status)||t.status==='blocked'&&!t.awaitingDependency)).length})
   }catch{if(active)set({info:{online:false}})}
   if(active)timer=setTimeout(poll,open||ctx.tab==='collaboration'?10000:45000)
  }
  poll()
  return ()=>{active=false;clearTimeout(timer)}
 },[open,epoch,ctx.tab==='collaboration'])
 const {info,running,review,issues}=state||{}
 const online=host=>!!(info?.online&&info.hosts?.[host]?.available)
 const text=!info?'检查连接中':!info.online?'服务未连接':!info.bound?'工程未绑定':'进行中 '+running+' · 待复核 '+review+' · 异常 '+issues
 const host=(key,label)=>h('span',{className:'ca-host','data-live':online(key),title:label+' · '+(!info?'检查中':online(key)?'在线':'不可用')},h('i'),label)
 function go(section){show(false);ctx.navigate('collaboration',{section})}
 return h('div',{className:'ca-chip',onKeyDown:e=>{if(open&&e.key==='Escape'){show(false);trigger.current?.focus()}},
   onBlur:e=>{if(!e.currentTarget.contains(e.relatedTarget))show(false)}},
  h('button',{type:'button',className:'btn',disabled:locked,ref:trigger,'aria-label':'协作状态','aria-expanded':open,title:text,onClick:()=>show(!open)},
    h('span',{className:'ca-pair'},host('codex','Codex'),host('dsh','DSH')),
    h('span',{className:'ca-short'},'协作'),
    info&&(!info.online||!info.bound||issues||review||running)?h('small',null,!info.online?'离线':!info.bound?'未绑定':issues?'异常 '+issues:review?'待复核 '+review:'进行中 '+running):null),
  open&&h('section',{className:'ca-pop'},
    h('strong',null,'协作状态'),h('div',null,host('codex','Codex'),host('dsh','DSH')),h('p',null,text),
    info?.online&&!online('dsh')&&h('p',null,'检查普通版 DSH、AI Bridge 插件与默认模型。'),
    h('div',null,h('button',{type:'button',className:'btn sm',onClick:()=>refresh(n=>n+1)},'刷新状态'),
      h('button',{type:'button',className:'btn sm',onClick:()=>go('assign')},'任务分配'),
      h('button',{type:'button',className:'btn sm ac',onClick:()=>go('board')},'任务看板'))))
}
