import {useState} from 'react'
import {studioElement as h} from '../client-bridge.mjs'
import {instantiate} from '../template-profile.mjs'
import {layoutDefaults,templates,layoutKinds} from '../project-layout.mjs'
export function LayoutPicker({form,set,busy}){
 const [external,load]=useState(''),[error,warn]=useState('')
 const [selected,select]=useState('cards'),[confirm,ask]=useState('')
 const layout=form.layout||layoutDefaults(),row=layout.modules[selected]
 const update=patch=>set({layout:{...layout,modules:{...layout.modules,[selected]:{...row,...patch}}}})
 const resource=['images','audio','scenes','localization'].includes(selected)
 const fixed=['images','localization'].includes(selected)
 const choices=(items,value,onChange,disabled=false)=>h('select',{value,disabled:busy||disabled,onChange:e=>onChange(e.target.value)},Object.entries(items).map(([key,title])=>h('option',{key,value:key},title)))
 const strategy={pre:'预建',auto:'按需',off:'停用'}
 const change=type=>{if(JSON.stringify(layout)!==JSON.stringify(layoutDefaults(layout.type)))ask(type);else set({layout:layoutDefaults(type)})}
 const prefix=form.namespace.trim()||form.modId.trim()
 return h('div',{style:{gridColumn:'1/-1',display:'grid',gap:6,minWidth:0}},
  h('div',{className:'ms2-actionsRow'},'工程结构',choices(templates,layout.type,change),h('small',null,'预建目录不生成占位类')),
  h('details',null,h('summary',null,'从个人模板文本载入'),
    h('textarea',{className:'ms2-input',rows:3,placeholder:'粘贴从工程结构设置导出的模板',value:external,onChange:e=>load(e.target.value)}),
    h('button',{type:'button',className:'ms2-btn',disabled:busy||!prefix,onClick:()=>{try{set({layout:instantiate(JSON.parse(external),prefix)});warn('');ask('')}catch(e){warn(e.message)}}},'应用至当前表单'),error&&h('p',{role:'alert'},error)),
  confirm&&h('div',{className:'ms2-actionsRow'},'切换模板将重置目录修改。',h('button',{type:'button',className:'ms2-btn tiny',onClick:()=>{set({layout:layoutDefaults(confirm)});ask('')}},'确认切换'),h('button',{type:'button',className:'ms2-btn tiny',onClick:()=>ask('')},'取消')),
  h('details',null,h('summary',{style:{cursor:'pointer'}},'目录与命名空间 · 查看创建清单'),
   h('button',{type:'button',className:'ms2-btn tiny',disabled:busy,onClick:()=>update(layoutDefaults(layout.type).modules[selected])},'恢复当前模块默认'),
   h('div',{className:'ms2-actionsRow'},choices(layoutKinds,selected,select),choices(strategy,row.mode,mode=>update({mode}),fixed)),
   h('label',null,resource?'资源子目录':'工程相对目录',h('input',{style:{width:'100%'},value:row.dir,disabled:busy||fixed,onChange:e=>update({dir:e.target.value})})),
   !resource&&h('label',null,'命名空间',h('input',{style:{width:'100%'},value:row.ns,placeholder:prefix+(['keywords','dynamicVars','enums'].includes(selected)?'.'+layoutDefaults().modules[selected].dir.split('/')[1]:''),disabled:busy||!['characters','cards','powers','relics','potions','events','enchantments','mechanisms'].includes(selected),onChange:e=>update({ns:e.target.value})})),
   h('div',{className:'ms2-hint'},'按需目录在对应生成器首次写入时创建。无生成器的模块仅规划目录。'),
   h('div',{style:{maxHeight:180,overflow:'auto'}},Object.entries(layout.modules).map(([key,m])=>h('div',{key,style:{borderBottom:'1px '+(m.mode==='pre'?'solid':'dashed')+' currentColor',opacity:m.mode==='off'?.55:1,padding:4,overflowWrap:'anywhere'}},layoutKinds[key]+' · '+strategy[m.mode]+'　'+(m.dir.startsWith('Scripts/')?'':form.modId+'/')+m.dir+(key==='cards'&&layout.type==='classified'?'/[Basic, Common, Uncommon, Rare, Special]':'')+(m.ns?'　'+m.ns:''))))))
}
