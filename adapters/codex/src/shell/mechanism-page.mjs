import {useState,Fragment} from 'react'
import {studioElement as h} from '../client-bridge.mjs'
import {B2Dialog} from './studio-plans.mjs'
import {MechanismCenter} from './mechanism-center.mjs'
import {ImplementationAction} from './implementation.mjs'

export function MechanismPage({ctx}){
 const [panel,open]=useState(null),[epoch,refresh]=useState(0)
 const [request,set]=useState(null)
 const openCode=(file,signature,returnId,field)=>ctx.navigate('code',{file,signature,returnId,field,returnTo:'mechanisms'})
 const openImplementation=(id,ruleId,materials,scoped=[],item,revision)=>{
   const files=[...new Set(scoped.flatMap(r=>[r,...(r.extraBindings||[])]).map(b=>b.file).filter(Boolean))]
   set({id,ruleId,materials,files,item,revision})
 }
 const reviewRules=()=>ctx.navigate('code',{section:'rules'})
 const blocked=request?.item?.needsSourceReview||request?.item?.sources?.some(s=>s.stale)
 return h(Fragment,null,h(MechanismCenter,{ctx:{...ctx,focusDesignId:ctx.focus?.designId,focusItem:ctx.focus?.id,openCode,openImplementation,reviewRules,epoch,openGroup:(groupId,direct)=>open({mode:'plan',initial:{groupId,direct}}),checkRule:(itemId,ruleId)=>open({mode:'verify',initial:{itemId,ruleId}}),openPlan:x=>open({mode:'plan',initial:x.id}),openVerify:x=>open({mode:'verify',initial:x.id})}}),
   panel&&h(B2Dialog,{ctx,...panel,close:()=>{refresh(x=>x+1);open(null)}}),
   request&&h(ctx.Modal,{title:'实现区 · 目标文件',wide:true,onClose:()=>set(null)},
     h('div',{className:'ms2-form'},
       h('p',null,blocked?'来源已变化，请先核对设计。':request.files.length?'每次操作一个文件。请核对材料和修改范围，确认后才会发送。':'暂无绑定文件。请先在工程结构中创建或绑定目标。'),
       h('textarea',{className:'ms2-input',readOnly:true,rows:8,value:request.materials}),
       ...request.files.map(file=>h('div',{className:'ms2-inputRow',key:file},
         h('button',{className:'ms2-btn',onClick:()=>openCode(file,'',request.id)},file),
         h(ImplementationAction,{ctx:{...ctx,mechanismRevision:request.revision},target:{mode:'source',file,context:request.materials,mechanismRevision:request.revision},disabled:blocked,requiresInstruction:true,label:'核对实现材料',onChanged:()=>set(null)}))),
       !request.files.length&&h('button',{className:'ms2-btn',onClick:()=>ctx.navigate('code',{returnTo:'mechanisms',returnId:request.id})},'前往工程结构'),
       h('button',{className:'ms2-btn',onClick:()=>set(null)},'返回'))))
}
