import {useState,Fragment} from 'react'
import {studioElement as h} from '../client-bridge.mjs'
import {SourceVersions} from './source-versions.mjs'

const clean=s=>s.replace(/\r?\n/g,'')
const matches=(s,c)=>s.docId===c.docId&&(!s.contentKind||s.contentKind===c.contentKind)&&clean(s.text)===clean(c.text)
const stamp=s=>[s.name||s.docName,s.designId,'L'+(s.line||'?'),s.revision?.slice(0,10)||'旧版未标记'].join(' · ')
const note=text=>h('div',{className:'mc-text'},text)
const box=(...nodes)=>h('div',{className:'mc-card'},...nodes)

export function sourceDecision(library,itemId,sourceId,action,candidate){
 const next=structuredClone(library),item=next.items.find(x=>x.id===itemId)
 const archived=item.sourceHistory??=[]
 const active=item.sources
 const list=action==='恢复'?archived:active
 const i=list.findIndex(s=>s.sourceId===sourceId)
 if(i<0)throw Error('找不到原来源。')
 const s=list[i],at=new Date().toISOString()
 const log=item.sourceDecisions??=[]
 if(action==='续接'){
  if(!s.stale||candidate.bound||candidate.ignored||!matches(s,candidate))throw Error('来源无法续接。')
  const {anchors=[],...old}=s
  const c=candidate
  active[i]={...s,anchors:[...anchors,old],candidateId:c.id,revision:c.revision,designId:c.designId,range:c.range,
    text:c.text,line:c.line,name:c.docName,contentKind:c.contentKind,file:c.file,stale:false}
 }else if(action==='归档'){
  active.splice(i,1)
  const exceptions=item.rules.filter(r=>r.sourceId===s.sourceId)
  item.rules=item.rules.filter(r=>r.sourceId!==s.sourceId)
  archived.push({...s,archivedAt:at,exceptions})
 }else if(action==='恢复'){
  if(active.some(a=>a.sourceId===s.sourceId||s.candidateId&&a.candidateId===s.candidateId))throw Error('来源已存在，请核对当前版本。')
  const {exceptions=[],archivedAt,...rest}=s
  if(exceptions.some(r=>item.rules.some(y=>y.id===r.id||y.name===r.name)))throw Error('特例与现有细则冲突，请先核对名称和内容。')
  archived.splice(i,1)
  active.push(rest)
  item.rules.push(...exceptions.map(r=>({...r,state:'待复核',result:'待重验'})))
 }else throw Error('未知来源操作。')
 log.push({action,at,sourceId,old:s.candidateId,candidateId:candidate?.id||s.candidateId,revision:s.revision})
 return next
}

export function sourceRows(library,candidates){
 const rows=[],waiting=candidates.filter(c=>!c.bound&&!c.ignored)
 const nameKey=name=>String(name||'').trim().normalize('NFC').toLowerCase()
 const counts=new Map()
 for(const c of waiting){
  const k=nameKey(c.name)
  counts.set(k,(counts.get(k)||0)+1)
 }
 for(const x of library.items){
  for(const source of x.sources.filter(s=>s.stale))rows.push({type:source.status==='删段'?'删段':'歧义',x,source,id:'s:'+source.sourceId})
  for(const source of x.sourceHistory||[])rows.push({type:'已废弃',x,source,id:'a:'+source.sourceId})
 }
 for(const c of waiting){
  const same=library.items.filter(i=>nameKey(i.name)===nameKey(c.name)||i.aliases?.some(a=>nameKey(a)===nameKey(c.name)))
  const owners=library.items.filter(i=>i.sources.some(s=>s.docId===c.docId&&s.designId===c.designId))
  const other=counts.get(nameKey(c.name))>1
  const archived=library.items.some(i=>i.sourceHistory?.some(s=>matches(s,c)))
  const anchors=library.items.filter(i=>i.sources.some(s=>matches(s,c)))
  const ambiguous=anchors.length&&(!owners.length||anchors.some(i=>!owners.includes(i)))||c.legacyIgnored||other||same.length>1||owners.length>1||owners.length&&same.length&&same[0]!==owners[0]
  const x=owners[0]||same[0]||anchors[0]
  const type=archived?'已废弃':ambiguous?'歧义':owners.length?clean(x.text||'')===clean(c.text)?'重复':'改动':same.length?'歧义':'新增'
  rows.push({type,x,c,id:c.id})
 }
 return rows
}
export function newSource(c){
 return {candidateId:c.id,sourceId:crypto.randomUUID(),revision:c.revision,range:c.range,line:c.line,contentKind:c.contentKind,file:c.file,designId:c.designId,docId:c.docId,name:c.docName||c.name,text:c.text||''}
}
export function sourceBatch(library,candidates,ids){
 const rows=sourceRows(library,candidates).filter(r=>ids.includes(r.id))
 if(!ids.length||new Set(ids).size!==ids.length||rows.length!==ids.length||rows.some(r=>r.type!=='新增'||!r.c.name?.trim()))throw Error('请选择无同名冲突的新增条目。')
 return {...library,items:[...library.items,...rows.map(({c})=>{
  const t=library.types.find(t=>t.name===c.kind)
  if(t?.disabled)throw Error(c.name+' 的对象类型已停用。')
  return {id:crypto.randomUUID(),name:c.name.trim(),kind:t?.id||c.kind,values:{},sources:[newSource(c)],text:c.text||'',rules:[],primaryGroupId:null,sharedGroupIds:[],groupIds:[]}
 })]}
}
function Review({data,save,ctx,busy,modal}){
 const [open,setOpen]=useState(false),[error,setError]=useState(''),[filter,setFilter]=useState('全部')
 const {library,candidates}=data
 const button=(label,fn,disabled=false)=>h('button',{type:'button',className:'mc-action',disabled:busy||disabled,onClick:fn},label)
 const close=()=>{setOpen(false);setError('')}
 const trigger=button('来源复核 · '+library.items.filter(x=>x.needsSourceReview).length,()=>setOpen(true))
 if(!open)return trigger
 const rows=[]
 function add(type,node){rows.push({type,node})}
 function commit(fn){
  try{const next=fn();close();save(next)}catch(e){setError(e.message)}
 }
 const decision=(x,s,action,c)=>()=>commit(()=>sourceDecision(library,x.id,s.sourceId,action,c))
 for(const x of library.items){
  for(const s of x.sources){
   const possible=s.stale?candidates.filter(c=>!c.bound&&!c.ignored&&matches(s,c)):[]
   const type=possible.length>1?'歧义':s.status==='删段'?'删段':s.stale?'改动':'有效'
   const files=[...new Set(x.rules.flatMap(r=>[r,...r.extraBindings||[]].map(b=>b.file)).filter(Boolean))]
   add(type,box(h('strong',null,x.name+' · '+s.status),note(stamp(s)),note(s.text),
    note('其他来源 '+(x.sources.length-1)+' · 细则 '+(x.rules.map(r=>r.name).join('、')||'无')+' · 绑定文件 '+(files.join('、')||'无')),
    s.anchors?.length?h('details',null,h('summary',null,'旧锚点 '+s.anchors.length),...s.anchors.map(a=>note(stamp(a)))):null,
    possible.length?note('同文档、同类别、同片段。请核对上下文后指定新锚点。续接保留对象、归属与同内容验证。'):null,
    ...possible.map(c=>box(note(stamp(c)),note(c.before+'【'+c.text+'】'+c.after),button('确认续接此锚点',decision(x,s,'续接',c)))),
    !s.stale&&button('定位原文',()=>{close();ctx.navigate('design',{id:s.docId,section:s.designId})}),
    h('details',null,h('summary',null,'归档来源或撤销该来源的特例'),note('保留对象和代码，关联特例移入历史，原验证需重验。无其他来源时转人工复核。'),button('确认归档',decision(x,s,'归档')))))
  }
  for(const s of x.sourceHistory||[])add('已废弃',box(note(x.name+' · '+stamp(s)),note(s.text),note(s.archivedAt||'旧版归档'),button('恢复并复核',decision(x,s,'恢复'))))
 }
 const classifications=new Map(sourceRows(library,candidates).map(r=>[r.id,r.type]))
 for(const c of candidates.filter(c=>!c.bound&&!c.archived)){
  const type=c.ignored?'已忽略':classifications.get(c.id)
  add(type,box(note(c.name+' · '+stamp(c)),note(c.text),c.legacyIgnored&&note('旧忽略记录无法唯一回溯，请重新核对。'),
   !c.ignored&&button('核对归属',()=>{close();modal('inbox',{}, {filter:c.name})}),
   button(c.ignored?'撤回忽略':'忽略本次候选',()=>commit(()=>({...library,ignored:c.ignored?library.ignored.filter(id=>id!==c.id):[...library.ignored,c.id]})))))
 }
 const visible=rows.filter(r=>filter==='全部'||r.type===filter)
 return h(Fragment,null,trigger,h(ctx.Modal,{title:'来源复核与历史',wide:true,onClose:close},
  note('暂缓可直接关闭。只列已采纳的文档条目，缺少完整识别依据时不判定删段。'),
  h('div',{className:'mc-row'},...['全部','新增','重复','改动','歧义','删段','已废弃','有效','已忽略'].map(k=>button(k+' '+(k==='全部'?rows.length:rows.filter(r=>r.type===k).length),()=>setFilter(k),filter===k)),button('版本对比',()=>setFilter('版本'),filter==='版本')),
  error&&note(error),filter==='版本'?h(SourceVersions,{data}):h('div',{style:{maxHeight:'55vh',overflow:'auto'}},...visible.map(r=>r.node),!visible.length&&note('暂无记录。')),button('暂缓并关闭',close)))
}
export function sourceReview(props){return h(Review,props)}
