import {replaceLiteral} from './shell/source-tools.mjs'
import path from 'node:path'
import {readdir} from 'node:fs/promises'
import {transactions,optionalText,ownership,readExact,fingerprint} from './entry-transaction.mjs'
import {checkedImplementationFile,readableProjectPart,sourceOrigin} from '../../../design.js'
import {revision,stale,withWorkspaceLock} from './review-store.mjs'
import {readRecord,writeRecord} from './project-data.mjs'
import {pendingMapping} from './mapping-batch.mjs'
import {parseClass} from './entry-csharp.mjs'

const lib='.modstudio/design/mechanism-library.json'
const marker='refactor-pending'
const msg=m=>{throw Error(m)}
const assert=(ok,m)=>{if(!ok)msg(m)}
const key=s=>s.toLowerCase()
const eq=(x,y)=>key(x)===key(y)
async function inventory({root,reads}){
 const state=new Map()
 let bytes=0
 async function walk(dir,base){
  for(const d of await readdir(dir,{withFileTypes:true})){
   const file=base+d.name
   if(!readableProjectPart(d.name))continue
   assert(!d.isSymbolicLink(),'存在链接，请先核对 · '+file)
   if(d.isDirectory())await walk(await reads.resolve(file,true),file+'/')
   else if(/\.(cs|cs\.uid|tscn|tres|gd|godot|csproj|props|targets|json|scn|res)$/i.test(file)){
    assert(!/\.(scn|res)$/i.test(file),'二进制资源需手动复核 · '+file)
    const text=await readExact(root,file)
    bytes+=Buffer.byteLength(text)
    assert(bytes<16*1024*1024&&state.size<1800,'待核对文件过多，请使用外部工具。')
    state.set(file,text)
   }
  }
 }
 await walk(root,'')
 for(const file of [lib,'.modstudio/design/workspace.json','.modstudio/manifest.json','.modstudio/layout.json']){
  const text=await optionalText(root,file)
  if(text!==null)state.set(file,text)
 }
 return state
}
const digest=state=>[...state].sort(([a],[b])=>a<b?-1:a>b?1:0).map(([f,s])=>[f,fingerprint(s)])
async function writable(ctx,files){
 const {root,local,modId}=ctx
 const manifest=await ownership(root)
 const claimed=new Set(['files','standalone','released'].flatMap(k=>Object.keys(manifest[k]||{}).map(key)))
 for(const file of new Set(files)){
  if(!file.endsWith('.cs'))continue
  checkedImplementationFile(file)
  const text=await optionalText(root,file)
  assert(!claimed.has(key(file))&&!/Pool\.cs$|^Scripts\/ModStudio\/Generated\//i.test(file)&&
    (!text||sourceOrigin(file,text,manifest,fingerprint(text))==='手写'),'生成归属或受保护文件 · '+file)
  assert(!await local.sourceDraft.get(root,JSON.stringify([modId,file]))&&
   !(await local.sourceDraft.get(root,'journal:'+modId+':'+file))?.pending&&
   !await pendingMapping(local,root,modId,file),'请先处理本机草稿或中断修改 · '+file)
 }
}
function bindings(ctx,raw,oldName,parts){
 const {args:{path:file,destination,namespace},modId}=ctx
 const data=JSON.parse(raw.replace(/^\uFEFF/,''))
 assert(data.version===2&&data.modId===modId,'请先在机制页核对并升级机制库。')
 let touched=false
 function update(b){
  if(!b?.file)return
  if(parts.has(b.file)&&b.namespace===oldName&&namespace!==oldName){
   b.namespace=namespace
   touched=true
  }
  if(b.file===file&&destination!==file){b.file=destination;touched=true}
 }
 for(const t of data.library.types||[])for(const f of [...t.fields||[],...t.archived||[]])update(f.mapping)
 for(const i of data.library.items||[]){
  for(const m of Object.values(i.mappingOverrides||{}))update(m)
  for(const r of [...i.rules||[],...(i.sourceHistory||[]).flatMap(s=>s.exceptions||[])])for(const b of [r,...r.extraBindings||[]])update(b)
 }
 if(!touched)return raw
 const result=(raw.startsWith('\uFEFF')?'\uFEFF':'')+JSON.stringify(data,null,2)
 assert(Buffer.byteLength(result)<=6*1024*1024,'机制库超出备份上限。')
 return result
}
async function batchPlan(ctx,state){
 const {args,root,modId,reads}=ctx
 const {operation,query,exact,words,replacement,targets}=args
 const all=await inventory(ctx),before=digest(all),changes=[]
 const {files}=await reads.fileList()
 const rows=new Map(files.map(f=>[f.path,f]))
 function change(file,after){
  const original=all.get(file)??null
  if(after===original)return
  changes.push({file,before:original,after})
  if(after===null)all.delete(file);else all.set(file,after)
 }
 function ordinary(file){
  checkedImplementationFile(file)
  const f=rows.get(file)
  assert(f?.origin==='手写'&&!f.large&&all.has(file)&&f.fingerprint===fingerprint(all.get(file)),'需核对文件版本或归属 · '+file)
 }
 async function vacant(file){
  checkedImplementationFile(file)
  assert(/^[\w\p{L}/-]+\.cs$/u.test(file),'目标脚本路径无效。')
  await reads.resolve(path.posix.dirname(file),true)
  for(const ext of ['', '.uid']){
   const dest=file+ext
   assert(![...all.keys()].some(x=>eq(x,dest))&&await optionalText(root,dest)===null,'目标已占用 · '+dest)
  }
 }
 if(operation==='new'){
  const {name,kind,namespace,folder}=args
  const keywords=new Map([['类','class'],['接口','interface'],['抽象类','abstract class'],['枚举','enum']])
  assert(typeof name==='string'&&/^[A-Za-z_]\w{0,79}$/.test(name)&&typeof namespace==='string'&&namespace.length<=160&&/^[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*$/.test(namespace)&&keywords.has(kind),'请核对类型、标识符及命名空间。')
  const file=folder+'/'+name+'.cs'
  await vacant(file)
  assert(!files.some(f=>f.path.endsWith('.cs')&&(f.large||f.parseFailed||f.declarations?.some(d=>d.namespace===namespace&&d.className===name))),'同名声明冲突或有无法核对的源码。')
  const code='namespace '+namespace+';\n\npublic '+keywords.get(kind)+' '+name+'\n{\n}\n'
  const parsed=await parseClass('',{kind:'structureBatch'},[code])
  assert(parsed[0]?.declarations?.length===1&&!parsed[0].parseFailed,'声明无法解析，请避开保留字。')
  change(file,code)
 }else{
  assert(Array.isArray(targets)&&targets.length&&targets.length<=100,'请选择 1–100 个手写脚本。')
  const seen=new Set()
  for(const target of targets){
   ordinary(target.file)
   assert(!seen.has(key(target.file)),'选择了重复文件。')
   seen.add(key(target.file))
  }
  if(operation==='replace'){
   let size=0
   for(const {file,hash} of targets){
    const original=all.get(file)
    if(fingerprint(original)!==hash)stale('查找后文件已改变，请重新查找。')
    const text=replaceLiteral(original,{query,exact,words,replacement})
    size+=Buffer.byteLength(original)+Buffer.byteLength(text)
    assert(size<=4*1024*1024&&Buffer.byteLength(text)<=524288,'本批比较超过 4 MiB 或单文件超过 512 KiB。')
    assert(original!==text&&text.trim()&&text.startsWith('\uFEFF')===original.startsWith('\uFEFF')&&sourceOrigin(file,text,{files:{}})==='手写','未变化、空文件、BOM 或归属变化 · '+file)
    change(file,text)
   }
  }else if(operation==='move'){
   const additions=[],removals=[]
   for(const {file,destination} of targets){
    assert(!eq(file,destination),'路径相同或仅改大小写 · '+file)
    await vacant(destination)
    assert(!additions.some(c=>eq(c.file,destination)),'多个目标重名。')
    for(const ext of ['','.uid']){
     if(!all.has(file+ext))continue
     additions.push({file:destination+ext,after:all.get(file+ext)})
     removals.push(file+ext)
    }
   }
   for(const [f,text] of all){
    if(/\.(props|targets|csproj)$/i.test(f)&&/<Compile\b/i.test(text))msg('显式编译项需手动核对 · '+f)
    let after=text
    for(const {file,destination} of targets){
     if(f===lib)after=bindings({...ctx,args:{path:file,destination}},after,'',new Set())
     else if(/\.(tscn|tres|godot)$/i.test(f))after=after.replaceAll('"res://'+file+'"',()=>'"res://'+destination+'"')
     if(key(after.replaceAll('\\','/')).includes(key(file)))msg('脚本路径仍有引用，需手动核对 · '+f)
    }
    change(f,after)
   }
   for(const c of additions)change(c.file,c.after)
   for(const file of removals)change(file,null)
  }else msg('不支持的源码操作。')
 }
 await writable(ctx,changes.map(c=>c.file))
 const after=digest(all)
 return {stamp:revision(root,[modId,operation,targets,query,exact,words,replacement,before,after,state]),changes,before,after}
}

async function plan(ctx,state){
 const {root,modId,args,reads}=ctx
 const {path:file,destination,namespace}=args
 checkedImplementationFile(file)
 checkedImplementationFile(destination)
 const move=file!==destination
 assert(!move||!eq(file,destination),'仅改大小写需人工处理。')
 assert(/^[\w\p{L}/-]+\.cs$/u.test(destination),'目标名仅支持文字、数字、下划线与短横线。')
 await reads.resolve(path.posix.dirname(destination),true)
 const all=await inventory(ctx)
 const cs=[...all.keys()].filter(f=>/\.cs$/i.test(f))
 const {files}=await reads.fileList()
 const source=files.find(x=>x.path===file)
 assert(source?.origin==='手写'&&source.declarations?.length===1&&!source.large,'请选择仅有一个类型的手写脚本。')
 const old=source.namespace||''
 const rename=namespace!==old
 assert(rename||move,'请选择新目录或修改声明。')
 assert(!rename||old&&typeof namespace==='string'&&namespace.length<=160&&/^[A-Za-z_]\w*(\.[A-Za-z_]\w*)*$/.test(namespace),'请核对命名空间。')
 for(const f of cs){
  const item=files.find(x=>x.path===f)
  assert(!item?.large&&item?.fingerprint===fingerprint(all.get(f))&&!item.parseFailed,'无法完整解析 · '+f)
 }
 if(move)for(const ext of ['', '.uid'])assert(await optionalText(root,destination+ext)===null,'目标已占用 · '+destination+ext)
 const result=await parseClass('',{kind:'relocate',className:old,namespace,key:source.declarations[0].className},cs.map(f=>all.get(f)))
 assert(result.result?.length===cs.length,result.error||'无法进行隔离编译。')
 const parts=new Set(files.filter(f=>f.declarations?.some(d=>d.namespace===old&&d.className===source.declarations[0].className)).map(f=>f.path))
 const edits=new Map(cs.map((f,i)=>[f,result.result[i]]))
 if(rename)for(const part of parts)assert(edits.get(part)!==all.get(part),'存在未解析的分部声明 · '+part)
 const changes=[]
 function change(f,after){
  const before=all.get(f)??null
  if(before!==after)changes.push({file:f,before,after})
 }
 if(move){
  change(destination,edits.get(file))
  if(all.has(file+'.uid'))change(destination+'.uid',all.get(file+'.uid'))
 }
 for(const [f,text] of all){
  if(f===file&&move)continue
  if(f===lib){change(f,bindings(ctx,text,old,parts));continue}
  let after=edits.get(f)??text
  if(move){
   if(/\.(tscn|tres|godot)$/i.test(f)){
    const token='"res://'+file+'"'
    after=after.replaceAll(token,()=>'"res://'+destination+'"')
   }
   if(/\.(props|targets|csproj)$/i.test(f)&&/<Compile\b/i.test(text))msg('发现显式编译项，请手动核对 · '+f)
   if(key(after.replaceAll('\\','/')).includes(key(file)))msg('存在未解决的脚本路径 · '+f)
  }
  if(rename&&!edits.has(f)&&old&&text.includes(old+'.'+source.declarations[0].className))msg('存在未解决的类型名 · '+f)
  if(edits.has(f)&&after!==text)assert(files.find(x=>x.path===f)?.origin==='手写','关联文件受保护 · '+f)
  change(f,after)
 }
 if(move){
  if(all.has(file+'.uid'))change(file+'.uid',null)
  change(file,null)
 }
 assert(changes.length&&changes.some(c=>c.file===file),'未能定位声明。')
 await writable(ctx,changes.map(c=>c.file))
 const before=digest(all)
 for(const c of changes)if(c.after===null)all.delete(c.file);else all.set(c.file,c.after)
 const after=digest(all)
 const stamp=revision(root,[modId,file,destination,namespace,before,after,state])
 return {stamp,changes,before,after}
}

export async function refactor(ctx){
 const {root,modId,local,args,guard}=ctx
 const store=local.projectOps,id='refactor:'+modId
 const journal=transactions({
  get:r=>store.get(r,id),
  async save(r,data){
   if(data.pending){
    await store.save(r,id,data)
    await writeRecord(r,'design',marker,{id:data.pending.id})
   }else{
    await writeRecord(r,'design',marker,null)
    await store.save(r,id,data)
   }
  }
 })
 const load=()=>journal.status(root,modId)
 async function status(state){
  const pending=await readRecord(root,'design',marker)
  const entry=state.pending||state.history[0]
  const foreign=!!pending&&pending.id!==state.pending?.id
  return {pending:!!state.pending,foreign,at:entry?.at,files:entry?.changes.map(c=>c.file)||[],stamp:revision(root,state)}
 }
 if(args.action==='source-ops-refactor-status')return status(await load())
 if(args.action==='source-ops-revert'){
  const initial=await load()
  return withWorkspaceLock(root,async()=>{
   await guard()
   const state=await load()
   const op=state.pending||state.history[0]
   if(!op||args.confirm!==true||args.stamp!==revision(root,state))stale()
   await writable(ctx,op.changes.map(c=>c.file))
   if(state.pending){await journal.recover(state);return {restored:true}}
   if(state.snapshot!==revision(root,digest(await inventory(ctx))))stale('重构后工程或绑定发生变化，未覆盖。')
   return journal.undo(state,op)
  },initial.pending?.id)
 }
 async function run(){
  await guard()
  const state=await load()
  if(state.pending||(await status(state)).foreign)stale('请先恢复中断的重构。')
  const p=await (args.operation?batchPlan:plan)(ctx,state)
  if(!args.confirm)return {stamp:p.stamp,changes:p.changes}
  if(args.confirm!==true||p.stamp!==args.preview)stale()
  const check=async list=>{
   await guard()
   if(revision(root,digest(await inventory(ctx)))!==revision(root,list))stale()
  }
  await check(p.before)
  return journal.commit({...state,snapshot:revision(root,p.after)},'refactor',p.changes,null,()=>check(p.after))
 }
 return args.confirm?withWorkspaceLock(root,run):run()
}
