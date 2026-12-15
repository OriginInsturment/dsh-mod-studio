import {projectPathKey,resolveImplementationPath} from '../../../design.js'
import {implementation,identity} from './entry-identity.mjs'
import {readExact,optionalText,designPath,ownership,fingerprint} from './entry-transaction.mjs'
import {hash,stale} from './review-store.mjs'
import {workspace,sourceRange,sourceStatus} from './shell/design-model.mjs'

const insufficient=()=>{throw Error('证据不足：无法完整读取已核实的主实现或选定依赖，请核对文件和关联。')}
const changed=()=>stale('所选材料已变化或失效，请重新核对范围。')
const clean=s=>typeof s==='string'?s.replaceAll('\\','/'):''
const list=x=>Array.isArray(x)?x:[]
const boundDesign=kind=>kind==='mechanism'||kind==='monsterRule'
export const entryKey=(current,ref)=>hash([current.root,current.project.modId,identity(ref),ref.name,ref.files])

function embeddedCredentials(text){
  if(/:\/\/[^\s/?#@"<>]+@/.test(text))return true
  // Basic auth encodes "user:password". Do not block ordinary prose like "Basic attack".
  for(const [,encoded] of text.matchAll(/\bbasic\s+([a-z0-9+/_-]+={0,2})/gi))
    if(Buffer.from(encoded,'base64').includes(0x3a))return true
  return false
}

// Refuse rather than silently changing submitted lines or sending partial code.
export function safe(text){
  if(!text.trim()||text.length>90000||text.includes('\0'))insufficient()
  if(embeddedCredentials(text)||/(?:\b[a-z]:[\\/]|\\\\[^\\/\s]+\\|(?:^|[\s"'=])\/(?:[^/\s]+\/)+|-----BEGIN [^-\n]*PRIVATE KEY|(?:password|passwd|authorization|credential|secret|token|api[_-]?key|connectionstring)["']?\s*(?::|=)\s*\S|bearer\s+\S+|(?:gh[pousr]_|github_pat_|sk-|AKIA)[a-z0-9_-]{10,})/im.test(text))
    throw Error('材料中可能含绝对路径或凭据，已停止分析。请先在本地核对。')
  return text
}
async function read(root,file){
  let source
  try{source=await readExact(root,file)}catch{insufficient()}
  return safe(source)
}
// Reviewed AI entries intentionally omit private preset IDs in the shared
// workspace. Rebuild the link from the original request, never a display name.
async function reviewedSource(current,actual,ref,text,reviews){
  const {kind,file,className}=actual
  const {root,project,scan}=current
  const kinds=['characters','cards','relics','powers','potions','events','enchantments']
  const bucket=kind==='character'?'characters':kind
  if(!reviews||!kinds.includes(bucket)||!className)return
  const declarations=list(scan?.items).filter(i=>i.className===className)
  if(declarations.length!==1||!declarations[0].isGenerated||clean(declarations[0].file)!==file)return
  const ledger=await reviews.unlocked(root)
  const bindings=ledger.bindings.filter(b=>b.className===className)
  if(bindings.length!==1)return
  const binding=bindings[0],{uid,designId,docId,seq}=binding
  if(binding.kind!==kind||!uid||!docId||ref.uid!=null&&ref.uid!==uid||
    ledger.bindings.some(b=>b!==binding&&b.uid===uid)||ledger.pending.some(p=>p.id===uid||p.designId===designId))return
  const requests=ledger.requests.filter(r=>r.seq===seq)
  const request=requests[0]
  if(requests.length!==1||request.source!=='model'||request.modId!==project.modId||!request.docIds.includes(docId))return
  const processed=ledger.processed.filter(p=>p.designId===designId&&p.batchId==='model-'+request.requestId)
  if(processed.length!==1)return
  const items=list(request.pages).filter(p=>p.docId===docId).flatMap(p=>list(p.parsed?.items))
    .filter(i=>i.id===processed[0].id&&i.kind===kind&&i.docId===docId)
  if(items.length!==1)return
  const drafts=await reviews.readDrafts(current)
  const active=drafts.character
  const matches=kinds.flatMap(key=>list(drafts[key]).filter(p=>p.uid===uid||p.className===className))
  if(active&&(active.uid===uid||active.className===className)&&
    !list(drafts.characters).some(p=>p.uid===active.uid&&p.className===active.className))matches.push(active)
  if(matches.length!==1||matches[0].uid!==uid||matches[0].className!==className||
    !(list(drafts[bucket]).includes(matches[0])||kind==='character'&&active===matches[0]))return
  if((await ownership(root)).files[file]!==fingerprint(text))return
  return {designId,docId,excerpt:items[0].excerpt,line:items[0].line,version:hash([request.requestId,binding])}
}
function designs(w,actual,ref,scan,reviewed){
  const matches=[]
  const counts=new Map()
  for(const item of w.items)counts.set(item.id,1+(counts.get(item.id)||0))
  for(const item of w.items){
    if(item.kind!==ref.kind||counts.get(item.id)!==1)continue
    if(boundDesign(ref.kind)&&(item.id!==ref.designId||item.docId!==ref.docId))continue
    const preset=item.candidate?.preset?.className
    if([item.className,preset].some(name=>name&&actual.className&&name!==actual.className))continue
    const linked=list(item.files).some(f=>projectPathKey(f)===projectPathKey(actual.file))
    const confirmed=reviewed&&item.id===reviewed.designId&&item.docId===reviewed.docId&&
      item.line===reviewed.line&&item.excerpt===reviewed.excerpt
    if(!linked&&(item.files?.length||!confirmed&&(!preset||preset!==actual.className||scan.filter(x=>x.className===preset).length!==1)))continue
    const doc=w.docs.find(d=>d.id===item.docId)
    if(!doc||doc.referenceOnly||sourceStatus(w,item)!=='已核对')continue
    const range=sourceRange(doc,item)
    const content=doc.content.replaceAll('\r\n','\n')
    const line=content.slice(0,range.start).split('\n').length
    matches.push({id:'design-'+hash([doc.id,item.id]),role:'design',label:(doc.title||'设计')+' · '+item.name+' · 第 '+line+' 行',
      docId:doc.id,designId:item.id,line,text:content.slice(range.start,range.end),version:hash([doc,item,confirmed&&reviewed.version]),files:list(item.files)})
  }
  return matches
}

function referencedFiles(files,scan,actual,main){
  const code=main.replace(/\/\/[^\r\n]*|\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"/g,' ')
  const words=new Set(code.match(/[\p{L}_][\p{L}_\d]*/gu))
  const rows=[...scan,...files.filter(f=>f.className).map(f=>({file:f.path,className:f.className}))]
  const names=new Map()
  for(const {file,className} of rows){
    if(!words.has(className)||className===actual.className)continue
    const paths=names.get(className)||new Set()
    paths.add(clean(file))
    names.set(className,paths)
  }
  return [...names.values()].flatMap(paths=>paths.size===1?[...paths]:[])
}
function dependencyChoices(files,scan,actual,main,linked){
  const direct=new Set(linked.map(path=>resolveImplementationPath(files,path)).filter(Boolean))
  // Shared source files can mention types belonging to a different mechanism.
  if(!boundDesign(actual.kind))for(const file of referencedFiles(files,scan,actual,main))direct.add(file)
  return files.filter(f=>f.path!==actual.file&&/\.(cs|gd)$/i.test(f.path)&&direct.has(f.path))
    .map(f=>({id:'dep-'+hash(f.path),label:f.path,file:f.path,role:'dependency',line:1}))
}

export async function collect(current,ref,options,reads,reviews){
  const {root}=current,scan=list(current.scan?.items)
  if(!ref.file||options.primary!==undefined&&options.primary!==ref.file)insufficient()
  const {files}=await reads.fileList()
  let actual,w
  try{
    actual=await implementation(current,ref,{fileList:async()=>({files})},{analysis:true})
    const saved=await optionalText(root,designPath)
    w=workspace(saved?JSON.parse(saved.replace(/^\uFEFF/,'')):null)
  }catch{insufficient()}
  const text=await read(root,actual.file)
  if(/\.cs$/i.test(actual.file)&&actual.className){
    const code=text.replace(/\/\/[^\r\n]*|\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"/g,' ')
    const declarations=[...code.matchAll(/\bclass\s+([\p{L}_][\p{L}\d_]*)/gu)]
    if(declarations.filter(m=>m[1]===actual.className).length!==1)insufficient()
  }
  const label=actual.className||'主实现'
  const materials=[{id:'src',role:'source',label,file:actual.file,line:1,text}]
  const reviewed=await reviewedSource(current,actual,ref,text,reviews)
  const choices=designs(w,actual,ref,scan,reviewed)
  const selected=options.designId===undefined?choices.length===1?choices[0]:null:choices.find(m=>m.id===options.designId)
  if(options.designId!==undefined&&options.designId!==''&&!selected)changed()
  const linked=choices.find(m=>m.designId===ref.designId&&m.docId===ref.docId)
  if(boundDesign(ref.kind)&&!linked)insufficient()
  const deps=dependencyChoices(files,scan,actual,text,(linked||selected)?.files||[])
  const ids=options.dependencies??[]
  if(!Array.isArray(ids)||ids.length>10||new Set(ids).size!==ids.length||ids.some(id=>!deps.some(d=>d.id===id)))changed()
  for(const dep of deps)if(ids.includes(dep.id))materials.push({...dep,text:await read(root,dep.file)})
  if(selected)materials.push({...selected,text:safe(selected.text)})
  if(materials.reduce((sum,m)=>sum+m.text.length,0)>100000)insufficient()
  const available=[...choices,...deps].map(({id,label,role})=>({id,label,role}))
  const preview=materials.map(({id,label,file,line,role,text})=>({id,label,file,line,role,chars:text.length,
    ...(role==='design'?{text}:{})}))
  const payload={kind:ref.kind,className:actual.className&&/^[\p{L}_][\p{L}\d_]*$/u.test(actual.className)?actual.className:null,
    materials:materials.map(({id,role,line,text})=>({id,role,line,text}))}
  const version=hash([entryKey(current,ref),actual.namespace,materials,linked?.version])
  return {available,preview,payload,version,materials}
}
