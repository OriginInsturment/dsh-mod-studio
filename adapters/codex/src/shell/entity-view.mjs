import {PI} from './prototype.mjs'
import {Fragment,isValidElement,useLayoutEffect,useRef} from 'react'
import {h,hint,box,clickable} from './design-ui.mjs'
import {EntryActions,entryRef} from './entry-actions.mjs'
import {entityEdits} from './entity-entry.mjs'
export const arr=x=>Array.isArray(x)?x:[]
export const show=x=>x==null||x===''?'未识别':typeof x==='boolean'?x?'是':'否':Array.isArray(x)?x.map(show).join('、')||'无':typeof x==='object'?Object.entries(x).map(([k,v])=>k+' '+show(v)).join(' · '):String(x)
export const details=e=>e?.design?.details||{}
export const section=(title,...children)=>h('section',{className:'ds entity-section'},h('h5',null,title),...children)
export const pairs=values=>h(Fragment,null,...Object.entries(values).map(([k,v])=>h('div',{key:k,className:'kv3'},h('span',null,k),h('span',null,show(v)))))
export const table=(headers,rows)=>rows.length?h('div',{className:'entity-table'},h('table',{className:'mini'},h('thead',null,h('tr',null,...headers.map((v,i)=>h('th',{key:i},v)))),h('tbody',null,...rows.map((r,i)=>h('tr',{key:i},...r.map((c,j)=>h('td',{key:j},isValidElement(c)?c:show(c)))))))):hint('暂无可核对的记录。')
export function scalar(e,key){
 const files=arr(e?.files).filter(f=>f.path.endsWith('.cs'))
 const pattern=new RegExp('\\b'+key+'\\s*=>\\s*(true|false|\\d+)\\s*;','g')
 const occurrences=files.flatMap(f=>[...f.text.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"/g,' ').matchAll(pattern)].map(m=>m[1]))
 if(occurrences.length!==1)return null
 const value=occurrences[0]
 return value==='true'?true:value==='false'?false:Number(value)
}
export function entityPage({ctx,select,actions},groups,body){
 const x=actions.chosen
 const detail=useRef(null),list=useRef(null)
 useLayoutEffect(()=>{
   const panel=detail.current
   if(!panel||!ctx.view||actions.loading)return
   const positions=ctx.view.entityOffsets??=new Map()
   panel.scrollTop=positions.get(x.id)||0
   return ()=>positions.set(x.id,panel.scrollTop)
 },[x?.id,actions.loading])
 useLayoutEffect(()=>{
   const node=list.current
   if(!ctx.view||!node)return
   node.scrollTop=ctx.view.entityListTop||0
   return ()=>{ctx.view.entityListTop=node.scrollTop}
 },[])
 return h(Fragment,null,
  h('div',{ref:list,className:'panel entity-list',id:'lst'},...groups.filter(g=>g.rows.length).map(g=>h(Fragment,{key:g.name},
    box('gh',h('b',null,g.name),h('span',null,g.rows.length+' · '+g.note)),
    ...g.rows.map(r=>h('div',{key:r.id,className:'it'+(x?.id===r.id?' on':''),'aria-pressed':x?.id===r.id,...clickable(()=>select(r.id))},
      h('span',{className:'ico',style:{'--c':g.color}},h(PI,{name:g.icon})),
      h('div',null,h('b',null,r.name),h('small',null,r.design?.subtype||r.design?.excerpt||r.className||g.name)),
      box('chips2',r.design&&h('span',{className:'chip2 y'},'设计'),h('span',{className:r.files.length?'chip2 c':'chip2'},r.files.length?'代码':'无代码'))))))),
  x&&h('div',{ref:detail,className:'det entity-detail',id:'det'},box('dh2',h('b',null,x.name),h('small',null,x.design?x.files.length?'已关联设计和代码':'只有设计':'仅代码')),
    h(EntryActions,{ctx,...entityEdits(actions.open,entryRef(x.kind,x,null,x.design,x.files.filter(f=>!actions.evidence?.missing?.includes(f))),x.design)}),
    !x.design&&hint('设计来源：无关联'),
    actions.renderSource?.(),
    actions.loading?hint('核对文件中…'):body,
    !!actions.evidence?.missing?.length&&hint('文件未定位 · '+actions.evidence.missing.join('、')),
    actions.evidence?.incomplete&&hint('仅核对了部分引用文件。'),actions.renderActions()))
}
export function snippets(files,pattern){
 return arr(files).filter(f=>/\.cs$/i.test(f.path)&&typeof f.text==='string').flatMap(f=>{
   const clean=f.text.replace(/\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|"""[\s\S]*?(?:"""|$)|@"(?:""|[^"])*(?:"|$)|"(?:\\.|[^"\\\n])*"/g,s=>s.replace(/[^\n]/g,' '))
   let pos=0,line=1
   const result=[]
   for(const m of clean.matchAll(pattern)){
     line+=clean.slice(pos,m.index).split('\n').length-1
     pos=m.index
     result.push({m,source:f.path+':'+line,clean})
     if(result.length>=48)break
   }
   return result
 })
}
export function expressions(e,key){
 return snippets(e?.files,new RegExp('\\b'+key+'\\s*(?:=>|\\{\\s*get\\s*\\{\\s*return\\s+|\\{\\s*get;\\s*\\}\\s*=)\\s*([^;{}]{1,240});','g')).map(({m,source,clean})=>{
   const raw=m[1].trim()
   const constants=/^[a-z_]\w*$/i.test(raw)?[...clean.matchAll(new RegExp('\\bconst\\s+\\w+\\s+'+raw+'\\s*=\\s*(-?\\d+|true|false)\\s*;','g'))]:[]
   const value=constants.length===1?constants[0][1]:raw
   return {source,raw,value:/^-?\d+$/.test(value)?Number(value):value==='true'?true:value==='false'?false:value}
 }).filter(x=>x.raw)
}
export function compared(design,items){
 if(!items.length)return design??null
 if(design==null&&items.length===1)return items[0].value
 return [design!=null?'设计 '+show(design):'',...items.map(i=>'代码 '+show(i.value)+' · '+i.source)].filter(Boolean).join(' / ')
}
export function evidenceTable(e,pattern){
 const rows=snippets(e?.files,pattern)
 return rows.length?section('源码摘录',table(['位置','表达式'],rows.map(({source,m})=>[source,m[0].trim()]))):null
}
