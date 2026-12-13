import {useState,useRef,useLayoutEffect} from 'react'
import {studioElement as h} from '../client-bridge.mjs'
import {ProtoPage} from './prototype.mjs'

const parts={block:'方法体',arguments:'构造参数',expression:'表达式'}
export function LogicEditor({entry,type,fields,values,update,disabled,diff,status,actions}){
  const [selected,pick]=useState('')
  const current=fields.find(f=>f.key===selected)||fields.find(f=>f.label.startsWith('OnPlay('))||fields[0]
  const bar=useRef(null)
  useLayoutEffect(()=>{bar.current?.closest('main')?.scrollTo(0,0)},[diff])
  const dirty=f=>Object.hasOwn(values,f.key)&&values[f.key]!==f.value
  return h(ProtoPage,{page:'content',className:'ct-page ct-editor entry-logic'},
    h('div',{className:'bar3 ct-editActions',ref:bar},
      h('h2',null,'内嵌源码 · '+type+' · '+entry.name),h('span',{className:'sp'}),actions),
    h('div',{className:'panel el-notice'},
      h('strong',null,entry.file),h('div',null,'以已保存的文件为准。表单与源码草稿分开保留；只检查 C# 语法，实际效果需编译和游戏验证。'),
      status),
    !diff&&current&&h('div',{className:'el-grid'},
      h('nav',{'aria-label':'可编辑代码段',className:'panel'},
        h('h3',null,'代码段 · '+fields.length),
        ...fields.map(f=>h('button',{key:f.key,type:'button',title:f.label,disabled,'aria-pressed':current.key===f.key,
          onClick:()=>pick(f.key)},h('small',null,(dirty(f)?'● ':'')+f.line),h('span',null,f.label)))),
      h('section',{className:'panel el-body'},
        h('h3',null,current.label),h('p',null,parts[current.part]+' · 第 '+current.line+' 行 · '+(current.part==='block'?'保留外层大括号':current.part==='arguments'?'保留参数列表的括号':'不含结尾分号')),
        h('textarea',{disabled,key:current.key,className:'el-source',spellCheck:false,'aria-label':'C# 源码',wrap:'off',
          value:values[current.key]??current.value,onChange:e=>update(current.key,e.target.value)}),
        h('details',null,h('summary',null,'对照原文'),h('pre',null,current.value)))))
}
