import {flowWrite} from './flow-write.mjs'
import {refactor} from './refactor.mjs'
import {mappingBatch,pendingMapping} from './mapping-batch.mjs'
import {constantEdit} from './constant-target.mjs'
import {mechanismLibrary} from './mechanism-library.mjs'
import {open,lstat} from 'node:fs/promises'
import path from 'node:path'
import {checkedImplementationFile,readableProjectPart,sourceOrigin} from '../../../design.js'
import {transactions,fingerprint,ownership} from './entry-transaction.mjs'
import {revision,stale,withWorkspaceLock} from './review-store.mjs'

const max=512*1024
function validatePath(file){
 if(typeof file!=='string'||!file.split('/').every(readableProjectPart)||!/[.](cs|gd|json|csproj|godot|tscn|tres|gdshader|sln|props|targets|md|txt|toml|yaml|yml|csv|xml)$/i.test(file))
  throw Error('仅允许工程内公开文本。')
}
const identity=s=>[s.dev,s.ino,s.size,s.ctimeNs,s.mtimeNs].join(':')
async function part(reads,{path:file,offset=0,token}){
 if(!Number.isSafeInteger(offset)||offset<0)throw Error('读取位置无效。')
 const handle=await open(await reads.resolve(file),'r')
 try{
  const stat=await handle.stat({bigint:true}),size=Number(stat.size),version=identity(stat)
  if(!stat.isFile()||stat.nlink!==1n||offset>size||(offset||token)&&token!==version)stale('文件已变化，请重新加载。')
  const raw=Buffer.alloc(Math.min(128*1024,size-offset))
  let i=0
  while(i<raw.length){
   const {bytesRead}=await handle.read(raw,i,raw.length-i,offset+i)
   if(!bytesRead)stale()
   i+=bytesRead
  }
  if(identity(await handle.stat({bigint:true}))!==version)stale('读取期间文件发生变化。')
  if(raw.includes(0))throw Error('请使用外部工具打开二进制文件。')
  const decoder=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true})
  let text
  try{text=decoder.decode(raw,{stream:offset+i<size})}catch{throw Error('无法完整解码 UTF-8，请使用外部编辑器。')}
  return {text,size,next:offset+Buffer.byteLength(text),token:version}
 }finally{await handle.close()}
}
async function inspect(root,reads,args){
 const {path:file,destination,namespace}=args
 checkedImplementationFile(destination)
 if(typeof namespace!=='string'||namespace&&!/^[a-z_]\w*(\.[a-z_]\w*)*$/i.test(namespace))throw Error('请填写有效命名空间。')
 const {files}=await reads.fileList()
 const source=files.find(f=>f.path===file)
 if(!source||source.large)throw Error('未能读取完整来源。')
 const blockers=[],matches=[],failed=[]
 if(file!==destination&&file.toLowerCase()===destination.toLowerCase())blockers.push('仅大小写变化，需要临时目录中转。')
 for(const suffix of ['','.uid']){
  const target=destination+suffix
  if(destination===file)continue
  let current=root
  for(const name of target.split('/')){
   current=path.join(current,name)
   const info=await lstat(current).catch(e=>{if(e.code!=='ENOENT')throw e})
   if(!info)break
   if(info.isSymbolicLink()||!info.isDirectory()||current===path.join(root,target)){
    blockers.push('目标已占用、存在链接或路径冲突 · '+target);break
   }
  }
 }
 if(await lstat(path.join(root,file+'.uid')).catch(e=>{if(e.code!=='ENOENT')throw e}))matches.push(file+'.uid · 需保留 UID')
 const symbols=new Set((source.declarations||[]).map(d=>d.className))
 if(!symbols.size)blockers.push('缺少可核对的类型声明。')
 if(namespace&&namespace!==source.namespace&&new Set(source.declarations?.map(d=>d.namespace)).size!==1)blockers.push('声明空间不唯一。')
 for(const f of files){
  if(f.path===file||!/[.](cs|gd|tscn|tres|csproj|godot|props|targets|json)$/i.test(f.path))continue
  if(f.large){failed.push(f.path);continue}
  const data=await reads.text(f.path).catch(()=>null)
  if(!data){failed.push(f.path);continue}
  const lines=data.text.split(/\r?\n/),hits=[]
  for(const [i,line] of lines.entries())if(line.includes(file)||source.namespace&&line.includes(source.namespace)||line.split(/[^\p{L}\p{N}_]+/u).some(x=>symbols.has(x)))hits.push(i+1)
  if(hits.length)matches.push(f.path+' · L'+hits.slice(0,20).join(', ')+(hits.length>20?' 等 '+hits.length+' 行':''))
 }
 return {matches,failed,blockers,count:files.length,sourceHash:fingerprint((await reads.text(file)).text)}
}
function validText(text,limit){
 if(typeof text!=='string'||text.includes('\0')||text.includes('\uFFFD')||!text.isWellFormed()||Buffer.byteLength(text)>limit)throw Error('文本编码无效或超过允许长度。')
}
export async function sourceOperations({root,modId,args,reads,guard,local}){
 const {path:file,action}=args
 if(['source-ops-refactor','source-ops-refactor-status','source-ops-revert'].includes(action))return refactor({root,modId,args,reads,guard,local})
 if(action==='source-ops-batch')return mappingBatch({root,modId,args,reads,guard,local})
 validatePath(file)
 await guard()
 if(action==='source-ops-part')return part(reads,args)
 if(action==='source-ops-inspect')return inspect(root,reads,args)
 const id=JSON.stringify([modId,file])
 const key='journal:'+modId+':'+file
 const journal=transactions({get:r=>local.sourceDraft.get(r,key),save:(r,value)=>local.sourceDraft.save(r,key,value)})
 const run=async()=>{
  await guard()
  if(action!=='source-ops-read'&&await pendingMapping(local,root,modId,file))stale('请先在机制管理中恢复字段批次。')
  const record=await local.sourceDraft.get(root,id)
  const version=revision(root,[id,record])
  if(action==='source-ops-draft'){
   if(args.revision!==version)stale('另一窗口已保存草稿，请先复制当前输入再重新加载。')
   validText(args.base,max);validText(args.text,2*max)
   const next={base:args.base,text:args.text,at:new Date().toISOString()}
   await local.sourceDraft.save(root,id,next)
   return {revision:revision(root,[id,next])}
  }
  const disk=await reads.text(file)
  validText(disk.text,max)
  const history=await journal.status(root,modId),last=history.history[0]
  const manifest=await ownership(root)
  let writable=true
  try{checkedImplementationFile(file)}catch{writable=false}
  writable=writable&&!/Pool\.cs$/i.test(file)&&sourceOrigin(file,disk.text,manifest,fingerprint(disk.text))==='手写'&&!Object.hasOwn(manifest.files,file)&&!Object.hasOwn(manifest.standalone||{},file)
  const stamp=revision(root,[id,disk.text,manifest,history])
  if(action==='source-ops-flow')return flowWrite({root,modId,args,reads,guard,local,history,journal,writable,record,manifest,disk,stamp})
  if(action==='source-ops-constant'){
   if(!writable||history.pending||record)throw Error('仅可写入无待处理修改、无草稿的手写 Scripts 常量。')
   const listing=await reads.fileList()
   const data=await mechanismLibrary(root,modId,{action:'mechanism-library-read'},{fileList:async()=>listing},guard)
   if(data.revision!==args.libraryRevision||data.migration)stale('先确认机制库升级或刷新后重新核对。')
   const edit=constantEdit(data.library,args.itemId,args.fieldId,listing.files.find(f=>f.path===file),disk.text)
   validText(edit.text,max)
   if(!args.confirm)return {before:edit.before,after:edit.after,line:edit.line,stamp}
   if(args.confirm!==true||args.stamp!==stamp||edit.after!==args.after)stale()
   await guard()
   return journal.commit(history,file,[{file,before:disk.text,after:edit.text}],null,guard)
  }
  if(action==='source-ops-read')return {...disk,draft:record,revision:version,stamp,writable,undo:last?.changes[0]?.before,pending:!!history.pending}
  if(!writable||!args.confirm||args.stamp!==stamp||args.revision!==version)stale('来源、归属或草稿已变化，未覆盖。请重新核对。')
  await guard()
  if(action==='source-ops-recover'&&history.pending){await journal.recover(history);return {restored:true}}
  if(history.pending)stale('请先处理未完成的修改。')
  if(action==='source-ops-undo'&&last)return journal.undo(history,last)
  if(action!=='source-ops-save'||args.base!==disk.text||args.text===disk.text)stale()
  validText(args.text,max)
  if(sourceOrigin(file,args.text,manifest,fingerprint(args.text))!=='手写')throw Error('草稿含生成标记，会改变文件归属，未写入。')
  if(!args.text.trim()||args.text.startsWith('\uFEFF')!==disk.text.startsWith('\uFEFF'))throw Error('不能清空文件或更改 BOM。')
  const eol=s=>new Set(s.match(/\r\n?|\n/g)||[])
  const before=eol(disk.text)
  if(before.size>1||before.size&&[...eol(args.text)].some(x=>!before.has(x)))throw Error('请先在外部编辑器核对混合换行。')
  const result=await journal.commit(history,file,[{file,before:disk.text,after:args.text}],null,guard)
  if(record)await local.sourceDraft.save(root,id,null)
  return result
 }
 return (action==='source-ops-read'||action==='source-ops-constant'&&!args.confirm)?run():withWorkspaceLock(root,run)
}
