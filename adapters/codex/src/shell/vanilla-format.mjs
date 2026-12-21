import {createElement as h,useRef,useState,useLayoutEffect,useEffect} from 'react'

import {checkedSwatches} from './vanilla-prefs.mjs'
function swatches(el){
  try{return checkedSwatches(JSON.parse(el?.closest('#studio')?.dataset.vrSwatches||'[]'))}catch{return []}
}
const colors=[
  ['gold','金色','#EFC851'],['blue','蓝色','#87CEEB'],['green','绿色','#7FFF00'],['red','红色','#FF5555'],
  ['purple','紫色','#EE82EE'],['aqua','青色','#2AEBBE'],['orange','橙色','#FFA518'],['pink','粉色','#FF78A0']
]
const tags=new Set([...colors.map(([tag])=>tag),'b','i'])
export const hexColor=value=>typeof value==='string'&&/^#?[\da-f]{6}$/i.test(value)?'#'+value.replace(/^#/,'').toUpperCase():null

// Keep edits wholly inside a plain-text run. SmartFormat can nest conditionals,
// and [img] paths are data, even if only a few path characters are selected.
export function formatSelection(value,start,end,style){
  if(typeof value!=='string'||!Number.isInteger(start)||!Number.isInteger(end)||start<0||end>value.length||
    start>=end||!value.slice(start,end).trim())return {error:'请先选中要设置样式的文字。'}
  const color=hexColor(style)
  if(!color&&!tags.has(style))return {error:'请输入六位十六进制色值。'}
  const selected=value.slice(start,end)
  let braces=0,bracket=false
  for(let i=0;i<start;i++){
    const c=value[i]
    if(c==='{')braces++
    if(c==='}')braces=Math.max(0,braces-1)
    if(c==='[')bracket=true
    if(c===']')bracket=false
  }
  const prefix=value.slice(0,start)
  if(braces||bracket||/[{}[\]]/.test(selected)||!selected.isWellFormed()||
    /\[img(?:[ =][^\]]+)?\][^[]*$/i.test(prefix)||
    [...value.matchAll(/<[^<>\r\n]+>|%(?:\d+\$)?[sdif]|%\w+%/g)].some(m=>start<m.index+m[0].length&&end>m.index))
    return {error:'请只选普通文字，避开变量、条件和已有标签。'}
  const left=color?'[color='+color+']':'['+style+']'
  const right=color?'[/color]':'[/'+style+']'
  // If the selection is a complete styled run, replace that wrapper instead
  // of nesting competing colors. Bold and italic can be toggled independently.
  const toggle=style==='b'||style==='i'
  let from=start,to=end,remove=false
  const keep=[]
  // Only touch matched wrappers around exactly this text. Never cross
  // adjacent text, placeholders, images or unmatched BBCode.
  while(from>0&&to<value.length){
    const open=value.slice(Math.max(0,from-16),from).match(/\[(gold|blue|green|red|purple|aqua|orange|pink|color=#[a-f0-9]{6}|b|i)\]$/i)
    if(!open)break
    const name=open[1].toLowerCase().split('=')[0]
    const closing='[/'+name+']'
    const close=value.slice(to,to+closing.length)
    if(close.toLowerCase()!==closing)break
    if(toggle?name===style:!['b','i'].includes(name))remove=true
    else keep.push([open[0],close])
    from-=open[0].length
    to+=close.length
  }
  const off=toggle&&remove
  const before=keep.slice().reverse().map(x=>x[0]).join('')+(off?'':left)
  const after=(off?'':right)+keep.map(x=>x[1]).join('')
  const insertion=before+selected+after
  const offset=from+before.length
  return {value:value.slice(0,from)+insertion+value.slice(to),insertion,from,to,start:offset,end:offset+selected.length}
}

export function FormatArea(props){
  return h(FormatField,null,h('textarea',{'aria-label':'描述',...props}))
}

export function FormatField({children,label,full,className}){
  const scope=useRef(null),restore=useRef(null),composing=useRef(false)
  const [open,toggle]=useState(false),[hex,setHex]=useState('#EFC851'),[issue,warn]=useState('')
  const [last,remember]=useState(null)
  const {value:raw='',onChange,readOnly,disabled}=children.props
  const value=typeof raw==='string'?raw.replace(/\r\n?/g,'\n'):raw
  const [savedColors,setColors]=useState([])
  useEffect(()=>{
    if(!open)return
    const root=scope.current?.closest('#studio')
    if(!root)return
    const refresh=()=>setColors(swatches(scope.current))
    refresh()
    const observer=new MutationObserver(refresh)
    observer.observe(root,{attributes:true,attributeFilter:['data-vr-swatches']})
    return()=>observer.disconnect()
  },[open])
  const locked=!!(disabled||readOnly||!onChange)
  const editor=()=>scope.current?.querySelector('textarea,input')
  const canUndo=!!last&&last.after===value
  useLayoutEffect(()=>{
    const pending=restore.current
    restore.current=null
    if(last&&last.after!==value)remember(null)
    const el=editor()
    if(pending&&el&&el.value===pending.value){
      el.focus({preventScroll:true})
      el.setSelectionRange(pending.start,pending.end)
    }
  },[value,last])
  function apply(style){
    const el=editor()
    if(locked||composing.current||!el||el.matches(':disabled')||el.readOnly||el.value!==value)return
    const start=el.selectionStart,end=el.selectionEnd
    const undo=style==='undo'
    if(undo&&!canUndo)return
    const next=undo?last.before:formatSelection(value,start,end,style)
    if(next.error)return warn(next.error)
    if(next.value===value)return warn('选中文字已使用此样式。')
    if(el.maxLength>=0&&next.value.length>el.maxLength)return warn('加上标签后超过字段长度。')
    warn('')
    restore.current=next
    remember(undo?null:{before:{value,start,end},after:next.value})
    // Native insertion retains Chromium's undo stack and triggers the original
    // controlled onChange, including manual-description mode and event guards.
    el.focus({preventScroll:true})
    el.setSelectionRange(undo?0:next.from,undo?value.length:next.to)
    const doc=el.ownerDocument
    if(doc.activeElement===el&&typeof doc.execCommand==='function'){
      try{if(doc.execCommand('insertText',false,undo?next.value:next.insertion))return}catch{}
    }
    onChange({target:{value:next.value}})
  }
  const button=(text,title,click,extra={})=>h('button',{type:'button',title,'aria-label':title,
    onMouseDown:e=>e.preventDefault(),onClick:click,disabled:locked,...extra},text)
  const custom=hexColor(hex)
  return h('div',{className:'vr-format '+(className||(label?'ms2-field'+(full?' ms2-full':''):''))},
    h('label',{ref:scope,className:'vr-format-input',onCompositionStart:()=>{composing.current=true},
      onCompositionEnd:()=>{composing.current=false},onSelect:()=>warn('')},
      label&&h('span',{className:'ms2-label'},label),children),
    h('div',{className:'vr-format-bar',role:'group','aria-label':'选中文字设置样式'},
      button(open?'收起样式':'文字样式','选中文字设置样式',()=>toggle(!open),{'aria-expanded':open}),
      ...colors.map(([tag,name,fallback])=>button(h('span',{style:{backgroundColor:'var(--vr-'+tag+','+fallback+')'}}),
        name+' ['+tag+']',()=>apply(tag),{key:tag,className:'vr-swatch'})),
      button(h('b',null,'B'),'粗体 [b]',()=>apply('b')),
      button(h('i',null,'I'),'斜体 [i]',()=>apply('i')),
      canUndo&&button('撤销','撤销刚才的样式',()=>apply('undo')),
      open&&h('div',{className:'vr-format-custom'},
        h('input',{type:'color',disabled:locked,'aria-label':'自定义文字颜色',value:custom||'#000000',onChange:e=>setHex(e.target.value.toUpperCase())}),
        h('input',{type:'text',disabled:locked,'aria-label':'六位十六进制色值',value:hex,'aria-invalid':!custom,
          placeholder:'#EFC851',onChange:e=>setHex(e.target.value),
          onKeyDown:e=>{if(e.key==='Enter'){e.preventDefault();e.stopPropagation();apply(hexColor(hex)||'')}}}),
        button('应用颜色','将自定义颜色应用到选区',()=>apply(custom),{disabled:locked||!custom}),
        h('small',null,'选中完整词可换色，再点 B 或 I 可取消。'),
        ...savedColors.map(({name,color})=>button(h('span',{style:{borderLeft:'12px solid '+color,paddingLeft:5}},name),
          name+' '+color,()=>apply(color),{key:name}))),
      issue&&h('small',{role:'alert'},issue)))
}
