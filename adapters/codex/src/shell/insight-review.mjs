import {useState} from 'react'
import {h,btn,hint,input} from './design-ui.mjs'
import {formulaPreview} from './insight-formula.mjs'

const kinds={question:'待决定',deferred:'暂缓',meaning:'设计理解',rule:'规则',exception:'例外',
  formula:'公式',test:'验收示例',relation:'关联',asset:'素材'}
export function insightSource(doc,line){
  const excerpt=doc.content.split(/\r?\n/)[line-1]
  if(!excerpt?.trim())return
  return {docId:doc.id,line,name:excerpt.trim(),excerpt}
}
export function Formula({text}){
  const [values,change]=useState({})
  const preview=formulaPreview(text)
  if(!preview)return hint('未试算 · 仅保留原式')
  const {variables,calculate,expression}=preview
  const ready=variables.every(name=>values[name]?.trim())
  const result=ready?calculate(Object.fromEntries(variables.map(name=>[name,Number(values[name])]))):null
  return h('details',{className:'insight-math'},h('summary',null,'算术试算'),
    h('div',{className:'er-row'},...variables.map(name=>h('label',{key:name},name,
      input(name,values[name],v=>change({...values,[name]:v}),{type:'number',step:'any',style:{width:'8em'}})))),
    h('output',null,!ready?'填写变量后试算':result==null?'未试算 · 请检查数值和除数':expression.replaceAll('*','×').replaceAll('/','÷')+' = '+Number(result.toPrecision(12))))
}

// All citations are one-based physical lines in the same checked document.
// Pending forms may only have a saved snapshot. Never link that to live text.
export function InsightReview({doc,item,onSource}){
  if(!Array.isArray(item?.insights)||!item.insights.length)return null
  const list=Object.keys(kinds).flatMap(kind=>item.insights.filter(x=>x.kind===kind))
  const questions=list.filter(x=>x.kind==='question').length
  return h('details',{className:'rw-evidence',open:true},
    h('summary',null,'玩法说明'+(questions?' · '+questions+' 个待决定问题':'')),
    ...list.map(({kind,text,origin,lines,target},index)=>h('div',{key:index},
      h('b',null,kinds[kind]),h('span',null,text),
      kind==='formula'&&h(Formula,{key:text,text}),
      h('small',null,origin==='explicit'?'原文明示':'AI 推断',target?' · 关联「'+target+'」':'',
        ...lines.map(line=>{
          const source=doc&&onSource&&insightSource(doc,line)
          const label='第 '+line+' 行'
          return source?btn(label,()=>onSource(source),false,false,{key:line,title:source.excerpt}):' · '+label
        })))))
}
