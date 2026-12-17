import {useState,Fragment} from 'react'
import {h,btn,hint,row} from './design-ui.mjs'
export function RecognitionContext({ctx,settings,onSettings,disabled}){
 const [data,set]=useState(),[error,warn]=useState(''),[busy,wait]=useState(false)
 const [keys,select]=useState([])
 const call=()=>ctx.api('mechanism-library-read',{projectRoot:ctx.state.root})
 async function open(){
  wait(true);warn('')
  try{set(await call());select([])}catch(e){warn(e.message)}finally{wait(false)}
 }
 const lib=data?.library
 const choices=lib?[
   ...lib.groups.map(g=>['g:'+g.id,'机制 · '+g.name,[g.name,...g.aliases||[]].join(' / ')]),
   ...lib.types.filter(t=>!t.disabled).map(t=>['t:'+t.id,'字段 · '+t.name,t.name+'（'+t.fields.map(f=>f.name+' / '+f.kind).join('、')+'）']),
   ...lib.items.filter(i=>!i.needsSourceReview&&!i.sources.some(s=>s.stale)).map(i=>['i:'+i.id,'条目 · '+i.name,[i.name,i.text,...i.rules.map(r=>r.name+' · '+r.text)].filter(Boolean).join('\n')])
 ]:[]
 const selected=choices.filter(([k])=>keys.includes(k))
 const chunks=[...new Set(selected.map(x=>x[2]))]
 const text=chunks.join('\n')
 const next=[settings.instruction,'【当前工程参考，仅用于核对术语和归属，不视为新文档原文】',text].filter(Boolean).join('\n')
 async function insert(){
  wait(true)
  try{
   if((await call()).revision!==data.revision)throw Error('工程内容已变化，请关闭并重新选取。')
   onSettings({...settings,instruction:next});set(null)
  }catch(e){warn(e.message)}finally{wait(false)}
 }
 return h(Fragment,null,btn('选取机制参考',open,false,busy||disabled),
   !data&&error&&hint(error),
   data&&h(ctx.Modal,{title:'识别前核对 · 工程参考',onClose:()=>set(null),wide:true},
    h('div',{className:'b2-panel'},hint('仅把勾选的摘要追加到本次识别要求，可再修改。会随已选文档一起发送，当前不发送。'),
     ...choices.map(([id,title,chunk])=>h('label',{key:id,style:{display:'block'}},h('input',{type:'checkbox',checked:keys.includes(id),onChange:e=>select(e.target.checked?[...keys,id]:keys.filter(k=>k!==id))}),title+' · '+chunk.length+' 字符')),
     !choices.length&&hint('本工程暂无已确认的机制或对象。'),
     hint('选中 '+selected.length+' 项，重复片段 '+(selected.length-chunks.length)+' 项。'+(next.length>4000?'超出 '+(next.length-4000)+' 字符，请减少参考范围。':'')),
     h('pre',null,next),hint('含已有要求共 '+next.length+' / 4000 字符'),
     error&&h('p',{role:'alert'},error),
     row(btn('取消',()=>set(null)),btn('追加至识别要求',insert,true,busy||disabled||!keys.length||next.length>4000)))))
}
