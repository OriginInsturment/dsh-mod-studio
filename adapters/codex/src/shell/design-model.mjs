import {CARD_TYPES,CARD_RARITIES,RELIC_RARITIES,KIND_REQUIREMENTS,missingRequirements} from '../../../../design.js'
const tasks=new Map()
export function serialize(root,name,action) {
  const key=JSON.stringify([root,name])
  const result=(tasks.get(key)||Promise.resolve()).catch(()=>{}).then(action)
  tasks.set(key,result)
  const clear=()=>{if(tasks.get(key)===result) tasks.delete(key)}
  result.then(clear,clear)
  return result
}
export const kinds={monsters:['monsterRule','monster'],ancients:['ancient'],orbs:['orb']}
export const names={monsterRule:'怪物规则',monster:'怪物',ancient:'先古',orb:'充能球',mechanism:'机制',character:'角色',cards:'卡牌',powers:'状态',relics:'遗物',potions:'药水',events:'事件',enchantments:'附魔'}
export const categories=['设计','参考','废案']
// Subgroups are for browsing only. They do not introduce new preset kinds.
export const displayGroup=item=>item.kind==='mechanism'&&['词条','器具'].includes(item.subtype)?item.subtype:item.kind
export const groupName=group=>names[group]||group
export const templates=['角色','机制','卡牌','状态','遗物','药水','事件','附魔','先古','怪物','充能球']
export function workspace(value,drafts=[]) {
  if(value!=null) {
    if(value.version!==1||!Array.isArray(value.docs)||!Array.isArray(value.items)||value.docs.some(d=>!d?.id||typeof d.content!=='string')||value.items.some(i=>!validItem(i))||value.flow&&!validFlow(value.flow)) throw Error('设计记录格式不兼容，未覆盖原文件。')
    return value
  }
  const docs=drafts.map((d,i)=>({...d,id:d.id||d.uid||'legacy-'+i,title:d.title||d.sourcePath||'未命名',content:d.content||'',
    category:d.sourcePath&&(!d.content?.trim()||/^>\s*DOCX\/PDF (?:只登记为来源引用|stays as a source reference)/m.test(d.content))?'参考':categories.includes(d.category)?d.category:'设计',status:d.status==='定稿'?'定稿':'草稿'}))
  return {version:1,docs,items:[],flow:{nodes:[],edges:[]}}
}
export const extractable=w=>(Array.isArray(w?.docs)?w.docs:[]).filter(d=>d?.category==='设计'&&typeof d.content==='string'&&d.content.trim())
export function shellDocs(w){
  if(w==null)return undefined
  return Array.isArray(w.docs)?w.docs.filter(d=>d?.category==='设计'&&typeof d.title==='string'&&typeof d.content==='string'):[]
}
export function currentDesign(w){
  if(!w)return workspace(null)
  const docs=extractable(w).filter(d=>d.id)
  return {...w,docs,items:reviewable(w,Array.isArray(w.items)?w.items:[])}
}
function mentions(item){
  if(!str(item?.name)||!str(item.excerpt))return false
  const text=item.excerpt.normalize('NFKC').toLowerCase()
    .replace(/(\*{1,3}|\x60)([^*\x60\n]+?)\1/g,'$2')
  const aliases=Array.isArray(item.aliases)?item.aliases:[]
  return [item.name,item.alias,...aliases].filter(str).some(value=>{
    const name=value.trim().normalize('NFKC').toLowerCase()
    if(!/[\p{L}\p{N}]/u.test(name))return false
    for(let p=text.indexOf(name);p>=0;p=text.indexOf(name,p+1)){
      if(/^\w/.test(name)&&/\w/.test(text[p-1]||''))continue
      if(/\w$/.test(name)&&/\w/.test(text[p+name.length]||''))continue
      return true
    }
    return false
  })
}
export function sourceRange(doc,item){
  if(!str(doc?.content)||!mentions(item))return null
  const text=doc.content.replaceAll('\r\n','\n'),snippet=item.excerpt?.replaceAll('\r\n','\n')
  if(!snippet)return null
  const first=text.indexOf(snippet)
  if(first<0)return null
  if(item.line>0){
    const start=text.split('\n').slice(0,item.line-1).reduce((n,line)=>n+line.length+1,0)
    const at=text.indexOf(snippet,start)
    const next=text.indexOf(snippet,at+1)
    if(at>=0&&!text.slice(start,at).includes('\n')&&(next<0||text.slice(at,next).includes('\n')))return {start:at,end:at+snippet.length}
  }
  if(text.indexOf(snippet,first+1)!==-1)return null
  return {start:first,end:first+snippet.length}
}
function sourceIndex(w){
  const docs=new Map()
  for(const doc of Array.isArray(w?.docs)?w.docs:[]){
    if(doc?.id)docs.set(doc.id,docs.has(doc.id)?null:doc)
  }
  return docs
}
export function sourceStatus(w,item,docs=sourceIndex(w)){
  if(!item?.docId)return '无关联'
  const doc=docs.get(item.docId)
  if(doc===null)return '来源待核对'
  if(doc?.category!=='设计'||!str(doc.content))return '来源已失效'
  if(!str(item.excerpt))return '来源待核对'
  if(!doc.content.replaceAll('\r\n','\n').includes(item.excerpt.replaceAll('\r\n','\n')))return '原文已修改'
  return sourceRange(doc,item)?'已核对':'来源待核对'
}
export function entityRows(state,w,tab){
  const types=kinds[tab],files=state?.designFiles||[],paths=new Map(files.map(f=>[f.path,f])),linked=new Set()
  const rows=currentDesign(w).items.filter(i=>types.includes(i.kind)).map(design=>{
    const valid=(design.files||[]).filter(path=>paths.has(path))
    const identity=valid.map(path=>paths.get(path)).filter(f=>
      /\.(?:cs|gd)$/i.test(f.path)&&f.kind===design.kind&&!!f.className&&
      (!design.className||f.className===design.className))
    const support=valid.filter(path=>!identity.some(f=>f.path===path))
    for(const file of identity)linked.add(file.path)
    return {...design,design,files:identity.map(f=>f.path),support,missing:(design.files||[]).filter(p=>!paths.has(p)),className:identity[0]?.className||design.className||null}
  })
  for(const file of files)if(types.includes(file.kind)&&!linked.has(file.path)){
    rows.push({id:'code:'+file.path,kind:file.kind,name:file.className||file.path,className:file.className||null,files:[file.path],design:null,missing:[]})
  }
  return rows
}
export function designCounts(state,w) {
  return Object.fromEntries(Object.keys(kinds).map(tab=>{
    const rows=entityRows(state,w,tab),known=Array.isArray(state?.designFiles)
    return [tab,{code:known?rows.filter(i=>i.files.length).length:null,preset:rows.filter(i=>i.design).length,total:known?rows.length:null}]
  }))
}
export function fromRules(doc,candidates) {
  const lines=doc.content.split(/\r?\n/)
  return candidates.map((c,i)=>({id:doc.id+'-'+c.id,docId:doc.id,name:c.name,kind:c.kind,line:c.line,
    excerpt:lines.slice(c.line-1,(candidates[i+1]?.line||lines.length+1)-1).join('\n').trim(),
    status:c.ready?'可生成预设':c.missing?.length?'缺数值':'待确认',candidate:c}))
}
export function groups(items) {
  const map=new Map()
  for(const i of items){
    const key=i.kind+'\n'+i.name.trim()
    if(!map.has(key))map.set(key,[])
    map.get(key).push(i)
  }
  return [...map.values()].sort((a,b)=>b.length-a.length)
}
export function mergeItems(existing,selected,replacements={}){
  const result=existing.slice(),ids=new Map()
  if(!unique(selected))throw Error('批次内编号重复，请重新提取。')
  for(const item of selected){
    const old=existing.find(x=>x.id===item.id)
    const target=Object.hasOwn(replacements,item.id)?replacements[item.id]:null
    const same=existing.find(x=>x.kind===item.kind&&x.name===item.name&&(target?x.id===target:x.docId===item.docId))
    if(target&&!same)throw Error('替换目标已失效，请重新选择。')
    if(old&&old!==same)throw Error('编号已被其他设计使用，请重新提取。')
    const id=same?.id||item.id
    if([...ids.values()].includes(id))throw Error('同名条目只能选一项。')
    ids.set(item.id,id)
  }
  for(const incoming of selected){
    const item={...incoming,id:ids.get(incoming.id)}
    for(const key of ['rules','mechanisms'])if(item[key])item[key]=item[key].map(ref=>ids.get(ref)||ref)
    const idx=result.findIndex(old=>old.id===item.id)
    if(idx===-1)result.push(item)
    else {
      const old=result[idx]
      const merged={...old,...item}
      for(const key of ['rules','mechanisms','files'])if(old[key]||item[key])
        merged[key]=[...new Set([...(old[key]||[]),...(item[key]||[])])]
      result[idx]=merged
    }
  }
  return result
}
export function issueContext(issue,values){
  const {id,title,steps,actual,related,frequency,attachments,log}=issue
  return {id,title,steps,actual,related,frequency,attachments:attachments?.filter(a=>typeof a.text==='string').map(({name,text})=>({name,text})),log,...Object.fromEntries(Object.entries(values).filter(([key])=>issue.context?.[key]))}
}
const str=x=>typeof x==='string'&&!!x.trim()
const unique=items=>new Set(items.map(i=>i.id)).size===items.length
function validItem(i){
  return str(i?.id)&&str(i.name)&&Object.hasOwn(names,i.kind)&&['files','rules','mechanisms'].every(k=>i[k]==null||Array.isArray(i[k])&&i[k].every(str))&&
    ['excerpt','docId','status','subtype'].every(k=>i[k]==null||typeof i[k]==='string')&&(!i.candidate||i.candidate.kind===i.kind&&typeof i.candidate.preset==='object'&&i.candidate.preset&&(!i.candidate.effectSummary||Array.isArray(i.candidate.effectSummary)&&i.candidate.effectSummary.every(str)))
}
function validFlow(f){
  return Array.isArray(f?.nodes)&&Array.isArray(f.edges)&&f.nodes.every(n=>str(n?.id)&&str(n.label)&&(!n.file||str(n.file))&&Number.isFinite(n.x)&&Number.isFinite(n.y)&&n.x>=0&&n.y>=0&&n.x<100000&&n.y<100000)&&unique(f.nodes)&&
    f.edges.every(e=>['from','to'].every(k=>f.nodes.some(n=>n.id===e?.[k])))
}
const plain=v=>v!=null&&typeof v==='object'&&!Array.isArray(v)
const text=(v,max=200)=>typeof v==='string'&&v.trim()!==''&&v.length<=max
const optionalText=(v,max=600)=>v==null||typeof v==='string'&&v.length<=max
export const GRAPH_LIMITS={nodes:240,edges:500}
function validGraphNodes(nodes,max=GRAPH_LIMITS.nodes){
  return Array.isArray(nodes)&&nodes.length>0&&nodes.length<=max&&unique(nodes)&&
    nodes.every(n=>plain(n)&&text(n.id,80)&&text(n.label,160)&&['kind','layer','lane','phase','detail'].every(k=>optionalText(n[k],120))&&optionalText(n.description,600))
}
function validGraphEdges(edges){
  return edges==null||Array.isArray(edges)&&edges.length<=GRAPH_LIMITS.edges&&
    edges.every(e=>plain(e)&&text(e.from,80)&&text(e.to,80)&&optionalText(e.label,120)&&optionalText(e.kind,40))
}
function validGraphLinks(g){
  if(g.edges==null)return true
  if(!validGraphEdges(g.edges))return false
  const ids=new Set(g.nodes.map(n=>n.id))
  return g.edges.every(e=>ids.has(e.from)&&ids.has(e.to)&&e.from!==e.to)
}
/** AI graphs: data flow and code-structure hierarchy, cached as batches. */
export function validDataflow(g){
  return plain(g)&&validGraphNodes(g.nodes)&&validGraphLinks(g)&&
    (g.lanes==null||Array.isArray(g.lanes)&&g.lanes.length<=12&&g.lanes.every(l=>typeof l==='string'&&l.trim()&&l.length<=120))
}
export function validHierarchy(g){
  if(!plain(g)||!validGraphNodes(g.nodes)||!validGraphLinks(g))return false
  if(!Array.isArray(g.layers)||g.layers.length<1||g.layers.length>12)return false
  if(!g.layers.every(l=>plain(l)&&text(l.id,80)&&text(l.label,120)&&optionalText(l.purpose,300)))return false
  if(new Set(g.layers.map(l=>l.id)).size!==g.layers.length)return false
  const layerIds=new Set(g.layers.map(l=>l.id))
  return g.nodes.every(n=>typeof n.layer==='string'&&layerIds.has(n.layer))
}
function validGraphResult(r){
  const has=(k)=>Object.hasOwn(r,k)
  if(!has('dataflow')&&!has('hierarchy'))return true
  if(has('dataflow')&&!validDataflow(r.dataflow))return false
  if(has('hierarchy')&&!validHierarchy(r.hierarchy))return false
  return true
}
const statuses=['可生成预设','部分生成','人工实现','缺数值','待确认']
function validPreset(kind,p,fields){
  const integer=(n,min=0)=>Number.isSafeInteger(n)&&n>=min
  if(kind==='cards'){
    const type=CARD_TYPES[String(fields.type).trim().toLowerCase()]
    const cost=String(fields.cost).trim()
    return integer(p.cost)&&typeof type==='string'&&p.type===type&&
      (/^x$/i.test(cost)?p.costX===true:!p.costX&&Number(cost)===p.cost)
  }
  if(kind==='character')return integer(p.maxHp,1)&&integer(p.startingGold)&&
    Number(fields.maxHp)===p.maxHp&&Number(fields.startingGold)===p.startingGold
  if(!str(p.description))return false
  if(kind==='potions'||kind==='relics'){
    const rarity=(kind==='potions'?CARD_RARITIES:RELIC_RARITIES)[String(fields.rarity).trim().toLowerCase()]
    return typeof rarity==='string'&&p.rarity===rarity
  }
  return ['powers','events','enchantments'].includes(kind)
}
function complete(i){
  const c=i.candidate
  return !!(plain(c)&&c.ready===true&&Object.hasOwn(KIND_REQUIREMENTS,i.kind)&&c.kind===i.kind&&
    c.name===i.name&&plain(c.preset)&&typeof c.preset.className==='string'&&/^[A-Za-z_]\w*$/.test(c.preset.className||'')&&plain(c.fields)&&validPreset(i.kind,c.preset,c.fields)&&
    !missingRequirements(i.kind,c.fields).length&&KIND_REQUIREMENTS[i.kind].every(({key})=>['string','number'].includes(typeof c.fields[key]))&&
    (c.missing==null||Array.isArray(c.missing)&&!c.missing.length))
}
export const canImport=i=>!i.generated&&i.status==='可生成预设'&&complete(i)
function strictItem(i){
  return validItem(i)&&str(i.docId)&&str(i.excerpt)&&Number.isSafeInteger(i.line)&&i.line>0&&statuses.includes(i.status)&&
    (i.generated==null||typeof i.generated==='boolean')&&
    (!i.candidate||plain(i.candidate)&&plain(i.candidate.preset)&&typeof i.candidate.ready==='boolean'&&
      (!i.candidate.ready||complete(i)))&&(i.status!=='可生成预设'||complete(i))
}
export function safeResult(r){
  if(!plain(r)||!str(r.id)||!['items','flow','analysis','dataflow','hierarchy'].some(k=>Object.hasOwn(r,k))||
    (Object.hasOwn(r,'items')&&(!Array.isArray(r.items)||!r.items.every(strictItem)||!unique(r.items)))||
    (Object.hasOwn(r,'flow')&&!validFlow(r.flow))||
    (Object.hasOwn(r,'analysis')&&(!str(r.issueId)||!str(r.analysis)))||
    !validGraphResult(r)||
    ((r.items?.length||r.flow||r.dataflow||r.hierarchy)&&!(typeof r.designDigest==='string'&&/^[a-f0-9]{64}$/.test(r.designDigest))))throw Error('AI 返回格式无效，请检查文档摘要、来源、状态和预设必需字段。')
  return r
}
export function selectedDesignDocs(w,docIds){
  if(!Array.isArray(docIds)||!docIds.length||new Set(docIds).size!==docIds.length)
    throw Error('请勾选有正文的设计文档。')
  const docs=sourceIndex(w),allowed=new Set(extractable(w))
  return docIds.map(id=>{
    const d=docs.get(id)
    if(!str(id)||!allowed.has(d)||d.referenceOnly||
       /^>\s*DOCX\/PDF (?:只登记为来源引用|stays as a source reference)/m.test(d.content))
      throw Error('勾选中有无效文档或仅来源引用，请重新选择。')
    return d
  })
}
export async function designDigest(w,docIds){
  const docs=docIds===undefined?extractable(w):selectedDesignDocs(w,docIds)
  const data=JSON.stringify(docs.map(({id,title,content,status})=>[id,title,content,status]))
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(data))
  return Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('')
}
export async function assertCurrent(w,batch){
  const selected=batch.scope==='selected'&&str(batch.requestId)&&batch.purpose!=='association'&&
    !batch.flow&&!batch.dataflow&&!batch.hierarchy&&!batch.analysis
  if(!w||selected&&!Array.isArray(batch.docIds)||batch.designDigest!==await designDigest(w,selected?batch.docIds:undefined))
    throw Error('设计文档已修改或摘要缺失，请重新提取。')
}
export function batches(latest,history){
  const map=new Map()
  for(const value of [latest,...(Array.isArray(history?.batches)?history.batches:[])]){
    if(!value||map.has(value.id))continue
    try{map.set(value.id,safeResult(value))}catch{ /* Ignore older incompatible batches. */ }
  }
  return [...map.values()]
}
export function batchLabel(batch,index){
  const stamp=batch.savedAt||batch.createdAt
  const date=typeof stamp==='string'?new Date(stamp):null
  const pad=n=>String(n).padStart(2,'0')
  const title=date&&Number.isFinite(date.getTime())?
    pad(date.getMonth()+1)+'-'+pad(date.getDate())+' '+pad(date.getHours())+':'+pad(date.getMinutes()):'批次 '+(index+1)
  return title+' · '+(batch.items?batch.items.length+' 项':batch.flow?'流程图':batch.dataflow?'数据流网络':batch.hierarchy?'结构分层网络':'问题分析')
}
export function checkIssues(issues){
  const value={version:1,issues}
  if(new TextEncoder().encode(JSON.stringify(value)).length>6*1024*1024)throw Error('全部问题和附件合计超过 6 MiB，请移除附件或缩短日志。')
  return value
}
export const imagesOf=issue=>(issue.attachments||[]).filter(a=>/^data:image\/(png|jpeg|webp);base64,[a-z0-9+/]+=*$/i.test(a.data)).map(({name,data})=>({name,data}))
export const codePath=path=>typeof path==='string'&&!path.includes(':')&&/\.(cs|gd)$/i.test(path)&&path.split(/[\\/]/).every(p=>p&&!p.startsWith('.')&&!/[. ]$/.test(p))
export function changedRange(before,after) {
  if(before==null||before===after)return null
  let start=0,end=after.length,oldEnd=before.length
  while(start<end&&start<oldEnd&&before[start]===after[start])start++
  while(end>start&&oldEnd>start&&before[oldEnd-1]===after[end-1]){end--;oldEnd--}
  return {start,end,line:after.slice(0,start).split('\n').length}
}
export function reviewable(w,items) {
  const sources=sourceIndex(w)
  return items.filter(i=>sourceStatus(w,i,sources)==='已核对')
}
