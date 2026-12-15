import {hash,stale} from './review-store.mjs'
import {safe} from './entry-materials.mjs'
import {selectedDesignDocs,sourceRange,safeResult,names} from './shell/design-model.mjs'
import {liveOutline} from './shell/live-outline.mjs'
import {instantItems} from './shell/instant-items.mjs'

const lf=value=>value.replaceAll('\r\n','\n').replaceAll('\r','\n')
const lineAt=(text,pos)=>text.slice(0,pos).split('\n').length
const stamp=doc=>hash([doc.id,doc.title,doc.category,doc.status,doc.content])
const unavailable=()=>stale('原文已变化或位置不唯一，请重新选取并核对。')
export function approvedReferences(w,ids=[],docId){
  if(!Array.isArray(ids)||new Set(ids).size!==ids.length)throw Error('参考文档编号重复或无效。')
  return ids.map(id=>{
    const matches=w.docs.filter(doc=>doc.id===id)
    const [doc]=matches
    if(typeof id!=='string'||id===docId||matches.length!==1||!['设计','参考'].includes(doc.category)||doc.referenceOnly)
      throw Error('请重新选择已保存的参考文档。')
    return {id,revision:stamp(doc),text:safe(lf(doc.content))}
  })
}

// Offsets are browser UTF-16 units after textarea newline normalization.
// Store only a digest of each flank, never the adjacent prose.
function context(content,start,end){
  return [hash(content.slice(Math.max(0,start-48),start)),hash(content.slice(end,end+48))]
}
export function captureSelection(savedDoc,range,references=[]){
  const [doc]=selectedDesignDocs({docs:[savedDoc]},[savedDoc.id])
  const content=lf(doc.content)
  const {start,end}=range
  if(range.docId!==doc.id||typeof range.content!=='string'||lf(range.content)!==content)
    stale('正文未保存或版本已变化，请保存后重新核对。')
  if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||end>content.length||start>=end)
    throw Error('选区无效，请重新选择正文。')
  const text=content.slice(start,end)
  if(!text.trim()||!text.isWellFormed())throw Error('请选择完整的文字。')
  const cutsLine=(start>0&&content[start-1]!=='\n'&&content.slice(content.lastIndexOf('\n',start-1)+1,start).trim())||
    (end<content.length&&content[end]!=='\n'&&content[end-1]!=='\n'&&content.slice(end).split('\n',1)[0].trim())
  const partial=liveOutline({...doc,content}).some(row=>row.start<end&&row.end>start&&
    (row.start<start&&content.slice(row.start,start).trim()||row.end>end&&content.slice(end,row.end).trim()))
  if(cutsLine||partial)throw Error('选区只覆盖部分条目，请补全范围后重试。')
  const startLine=lineAt(content,start),endLine=lineAt(content,end-1)
  return {docId:doc.id,revision:stamp(doc),start,end,startLine,endLine,text:safe(text),digest:hash(text),
    originalUnique:content.indexOf(text)===start&&content.lastIndexOf(text)===start,
    context:context(content,start,end),references}
}

export function locateSelection(w,snapshot){
  const [doc]=selectedDesignDocs(w,[snapshot.docId])
  const content=lf(doc.content)
  const {text}=snapshot
  let {start,end}=snapshot
  if(stamp(doc)!==snapshot.revision){
    if(!snapshot.originalUnique)unavailable()
    start=content.indexOf(text)
    if(start<0||content.indexOf(text,start+1)!==-1)unavailable()
    end=start+text.length
    const next=context(content,start,end)
    if(next.every((side,i)=>side===hash('')||side!==snapshot.context[i]))unavailable()
  }
  const current=captureSelection(doc,{docId:doc.id,content,start,end})
  if(current.digest!==snapshot.digest||current.text!==text)unavailable()
  return current
}

export function extractItems(snapshot,result,taskId){
  if(!Array.isArray(result?.items)||!result.items.length||result.items.length>200)throw Error('缺少有效的选区条目。')
  const {text,docId,startLine}=snapshot
  const doc={id:docId,category:'设计',content:text}
  const local=instantItems([doc]).items
  const lines=text.split('\n'),seen=new Set()
  const items=result.items.map((row,index)=>{
    const {kind,name,line,excerpt}=row
    if(!Object.hasOwn(names,kind)||typeof name!=='string'||!name.trim()||name.length>128||!Number.isSafeInteger(line)||
      line<1||line>lines.length||typeof excerpt!=='string'||!excerpt.includes(name)||!lines[line-1].includes(name)||
      row.docId!=null&&row.docId!==docId||row.source!=null&&row.source!=='selection')
      throw Error('条目不属于所选正文，已阻止导入。')
    const range=sourceRange(doc,{name,line,excerpt})
    if(!range||lineAt(text,range.start)!==line)throw Error('条目原文与选区行号不符，请重新核对。')
    const key=hash([kind,name.trim(),line,excerpt])
    if(seen.has(key))return null
    seen.add(key)
    // Never trust a supplied preset, code path or item ID. Reparse only the
    // approved excerpt with Studio's existing field and preset rules.
    let parsed=local.find(x=>x.line===line&&x.kind===kind&&x.name===name&&x.excerpt===excerpt)
    // A selected block often starts below its section heading. Supply
    // only the category locally and reparse the exact checked quotation.
    if(!parsed?.candidate&&/^###\s/.test(excerpt)){
      const isolated={...doc,content:'## '+names[kind]+'\n'+excerpt}
      parsed=instantItems([isolated]).items.find(x=>x.line===2&&x.kind===kind&&x.name===name&&x.excerpt===excerpt)||parsed
    }
    const absolute=line+startLine-1
    const candidate=parsed?.candidate
    return {id:'bridge-'+taskId+'-'+index,docId,name,kind,line:absolute,excerpt,status:parsed?.status||'待确认',
      ...(candidate?{candidate:{...candidate,line:absolute}}:{}),aiTaskId:taskId}
  })
  return safeResult({id:taskId,designDigest:snapshot.digest,items:items.filter(Boolean)}).items
}
