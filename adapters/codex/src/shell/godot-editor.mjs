import {Fragment,useEffect,useRef,useState} from 'react'
import {studioElement as h} from '../client-bridge.mjs'
import {portal} from './collaboration.mjs'
import {btn} from './content-ui.mjs'

export function GodotEditorButton({ctx,disabled=false,triggerRef}){
 const projectRoot=ctx.state?.root,modId=ctx.state?.project?.modId
 const [dialog,setDialog]=useState(null)
 const locked=disabled||!projectRoot||!modId
 const active=dialog&&dialog.projectRoot===projectRoot&&dialog.modId===modId
 useEffect(()=>{setDialog(null)},[projectRoot,modId])
 return h(Fragment,null,
  btn('在 Godot 中打开',()=>setDialog({projectRoot,modId}),'tiny',{
   ref:triggerRef,'data-godot-editor':'open','aria-haspopup':'dialog',disabled:locked||!!active,
   title:'使用 Godot 4 .NET 编辑器打开当前工程'}),
  active&&portal(h(GodotDialog,{ctx,projectRoot,modId,disabled:locked,close:()=>setDialog(null)})))
}

function GodotDialog({ctx,projectRoot,modId,disabled,close}){
 const [preview,setPreview]=useState(),[error,warn]=useState(''),[retry,reload]=useState(0)
 const [starting,start]=useState(false),[started,done]=useState(false)
 const submitting=useRef(false)
 useEffect(()=>{
  let live=true
  ctx.api('b2-godot-preview',{projectRoot,modId}).then(data=>{
   if(data.projectRoot!==projectRoot||data.modId!==modId||!data.executable||!data.token)throw Error('当前工程已变化，请关闭后重试。')
   if(live)setPreview(data)
  }).catch(e=>{if(live)warn(e.message||'未能检查编辑器路径。')})
  return ()=>{live=false}
 },[projectRoot,modId,retry])
 async function confirm(){
  if(!preview||disabled||submitting.current||ctx.isCurrentProject?.()===false)return
  submitting.current=true
  start(true)
  try{
   const result=await ctx.api('b2-godot-open',{projectRoot,modId,confirmed:true,token:preview.token})
   if(!result.started)throw Error('未能启动 Godot。')
   done(true)
  }catch(e){
   setPreview(null)
   warn(e.message||'未能启动 Godot。')
  }finally{
   submitting.current=false
   start(false)
  }
 }
 return h(ctx.Modal,{title:'在 Godot 中打开 · '+modId,onClose:()=>{if(!submitting.current)close()}},
  h('div',{className:'godot-editor-dialog'},
   h('div',null,'当前工程',h('code',null,projectRoot)),
   error?h('div',{role:'alert'},error):!preview?h('div',{role:'status'},'正在查找 Godot 4 .NET 编辑器…'):
   h(Fragment,null,
    h('div',null,'Godot '+preview.version+' .NET',h('code',null,preview.executable)),
    started?h('div',{role:'status'},'已启动 Godot 进程，请在编辑器中查看工程。'):
    h('div',{className:'godot-trust'},'打开工程时，Godot 可能执行工具脚本和插件，并导入磁盘上已保存的资源。请确认你信任此工程和编辑器。')),
   h('div',{className:'ms2-modalActions'},
    btn(started?'关闭':'取消',close,'',{'data-godot-editor':'cancel',disabled:starting}),
    error?btn('重新检查',()=>{warn('');reload(retry+1)},'accent',{disabled}):
    !started&&preview&&btn(starting?'正在启动…':'信任并打开',confirm,'accent',{
     'data-godot-editor':'confirm',disabled:disabled||starting})) ))
}
