import {crc32} from 'node:zlib'
import {randomUUID} from 'node:crypto'
import {mkdir,writeFile,unlink,rename} from 'node:fs/promises'
import path from 'node:path'
import {readableProjectPart} from '../../../design.js'
import {revision,stale} from './review-store.mjs'
import {readRecord,writeRecord} from './project-data.mjs'
import {fingerprint as sha,ownership} from './entry-transaction.mjs'
import {projectName,isGodot,folderFor,defaultCategory,validFile} from './shell/import-model.mjs'
import {inspectGodot,inspectGodotBatch} from './godot-media.mjs'
import {audioProblem,audioMime} from './resource-audio.mjs'

const limit=1048576
const batchLimit=12*limit
const extension=file=>path.extname(file).slice(1).toLowerCase().replace(/^jpg$/,'jpeg')
const isAudio=file=>Object.hasOwn(audioMime,extension(file))
const maxSize=file=>isAudio(file)?batchLimit:isGodot(file)?limit/2:limit
function destination(modId,filename,category,subfolder=''){
 const folder=folderFor(filename,category??defaultCategory(filename))
 if(typeof subfolder!=='string'||subfolder.length>140||subfolder&&subfolder.split('/').some(s=>!validFile(s)||!readableProjectPart(s)||s.includes('.')))
   throw Error('子目录请用 / 分隔，不能包含盘符、点号或保留名称。')
 return [modId,folder,subfolder,projectName(filename)].filter(Boolean).join('/')
}
const key=p=>p.replaceAll('\\','/').normalize('NFC').toLowerCase()
function validPng(data){
 let idat=false
 for(let i=8;i+12<=data.length;){
  const n=data.readUInt32BE(i),end=i+8+n,type=data.toString('ascii',i+4,i+8)
  if(end+4>data.length||crc32(data.subarray(i+4,end))!==data.readUInt32BE(end))return false
  if(i===8&&(type!=='IHDR'||n!==13||!data.readUInt32BE(16)||!data.readUInt32BE(20)))return false
  if(type==='IDAT'&&n)idat=true
  if(type==='IEND')return idat&&n===0&&end+4===data.length
  i=end+4
 }
 return false
}
function jpeg(data){
 let frame=false
 for(let i=2;i+4<data.length;){
  if(data[i++]!==255)return false
  while(data[i]===255)i++
  if(i+3>data.length)return false
  const marker=data[i++],size=data.readUInt16BE(i)
  if(size<2||i+size>data.length)return false
  if([192,193,194].includes(marker)){
   if(size<11||!data.readUInt16BE(i+3)||!data.readUInt16BE(i+5)||size!==8+3*data[i+7])return false
   frame=true
  }
  if(marker===218)return frame&&size>=8&&size===6+2*data[i+2]&&i+size<data.length-2
  i+=size
 }
 return false
}
function webp(data){
 for(let i=12;i+8<=data.length;){
  const size=data.readUInt32LE(i+4),type=data.toString('ascii',i,i+4)
  i+=8
  if(i+size>data.length)return false
  if(type==='VP8L')return size>5&&data[i]===47
  if(type==='VP8 ')return size>10&&data.toString('hex',i+3,i+6)==='9d012a'&&
    !!(data.readUInt16LE(i+6)&16383)&&!!(data.readUInt16LE(i+8)&16383)
  i+=size+(size%2)
 }
 return false
}
export function imageType(data){
 if(data.subarray(0,8).toString('hex')==='89504e470d0a1a0a'&&validPng(data))return 'png'
 if(data[0]===255&&data[1]===216&&data[2]===255&&data.length>32&&jpeg(data)&&data.readUInt16BE(data.length-2)===0xffd9)return 'jpeg'
 if(data.subarray(0,4).toString()==='RIFF'&&data.subarray(8,12).toString()==='WEBP'&&data.length>=26&&data.readUInt32LE(4)+8===data.length&&/^(VP8 |VP8L|VP8X)$/.test(data.toString('ascii',12,16))&&webp(data))return 'webp'
}
function validate(file,modId){
 if(typeof file!=='string')throw Error('请选择有效的素材路径。')
 const name=path.posix.basename(file)
 if(typeof modId!=='string'||!/^[\p{L}\p{N}_-][\p{L}\p{N}_.-]*$/u.test(modId)||!readableProjectPart(modId))
   throw Error('当前工程 Mod ID 无法用作素材目录，请检查工程设置。')
 const dir=isAudio(file)?'audio':extension(file)==='tres'&&file.startsWith(modId+'/animations/')?'animations':isGodot(file)?folderFor(name,'scene'):'images'
 if(!file.startsWith(modId+'/'+dir+'/')||file.includes('\\')||!file.split('/').every(readableProjectPart))
   throw Error('目标必须位于当前工程的 '+modId+'/'+dir+'/ 下，且不能含隐藏目录、越界或保留路径。')
 if(!validFile(name)||file.length>320)throw Error('副本文件名无效或过长，请缩短名称并避开系统保留名。')
 if(!isAudio(name)&&!isGodot(name)&&!/\.(png|jpe?g|webp)$/i.test(name))throw Error('不支持的目标格式。')
}
function decode(content,file){
 const max=maxSize(file)
 if(typeof content!=='string'||content.length>Math.ceil(max/3)*4)throw Error('请选择不超过 '+(max===limit/2?'512 KiB':max/limit+' MiB')+' 的文件。')
 const bytes=Buffer.from(content,'base64')
 if(bytes.length>max||bytes.toString('base64')!==content)throw Error('文件传输不完整，请重新选择。')
 if(isAudio(file)){
  const issue=audioProblem(bytes,extension(file))
  if(issue)throw Error(issue)
 }else if(!isGodot(file)&&imageType(bytes)!==extension(file))throw Error('图片内容与扩展名不符或数据损坏，请重新导出 PNG、JPEG 或 WebP。')
 return bytes
}
async function read(reads,file){
 try{return await reads.bytes(file,maxSize(file))}catch(e){if(e.code==='ENOENT')return null;throw e}
}
const digest=bytes=>bytes===null?null:sha(bytes)
async function allowed(root,files){
 const manifest=await ownership(root)
 const managed=new Set([...Object.keys(manifest.files),...Object.keys(manifest.standalone||{})].map(key))
 for(const file of files)if(managed.has(key(file)))throw Error('生成清单中的资源不可替换或撤销。请核对 '+file)
}

export function resourceBatch({root,modId,reads,local,guard,args}){
 const id='resource-batch:'+modId
 const save=value=>local.projectOps.save(root,id,value)
 const mark=value=>writeRecord(root,'records','resource-pending',value)
 async function status(){
  const pending=await readRecord(root,'records','resource-pending')
  const last=await local.projectOps.get(root,id)
  if(last&&(last.modId!==modId||last.root!==root||!Array.isArray(last.rows)))throw Error('资源恢复点与工程不一致。')
  const blocked=!!pending&&pending.id!==last?.id
  const undo=last&&!blocked?{id:last.id,at:last.at,pending:!!pending,files:last.rows.map(r=>r.file)}:null
  return {last,blocked,undo,pending}
 }
 async function plan(state,undo){
  if(state.blocked)throw Error('另一宿主有未完成的资源操作，请先从原宿主恢复。')
  const rows=[],seen=new Set(),removedUIDs=new Map()
  if(undo){
   if(!state.last||args.batchId!==state.last.id)stale()
   for(const r of state.last.rows){
    validate(r.file,modId)
    const bytes=await read(reads,r.file),current=digest(bytes)
    const after=r.backup===null?null:decode(r.backup,r.file)
    if(digest(after)!==r.before)throw Error('恢复副本摘要不匹配。')
    if(state.pending&&current===r.before)continue
    if(current!==r.after)stale('导入后文件已变化，无法撤销本批次。请核对 '+r.file)
    if(bytes&&after===null&&isGodot(r.file)){
     const {uid}=inspectGodot(r.file,bytes)
     if(uid)removedUIDs.set(r.file,uid.toLowerCase())
    }
    rows.push({file:r.file,before:current,after:r.before,bytes:after,backup:r.backup})
   }
  }else{
   if(state.pending)stale('请先恢复未完成的资源操作。')
   const inputs=args.files===undefined?[{filename:args.filename,content:args.content,category:args.category}]:args.files
   if(!Array.isArray(inputs)||!inputs.length||inputs.length>16)throw Error('每批选择 1 至 16 个素材。')
   let total=0,images=0,backupSize=0
   for(const {filename,content,target,category,subfolder} of inputs){
    if(typeof filename!=='string'||/[\\/]/.test(filename))throw Error('文件名不能含目录。')
    if(!validFile(filename))throw Error('副本名称无效或含保留字，请改名后重试 · '+filename.slice(0,160))
    const file=target??destination(modId,filename,category,subfolder)
    validate(file,modId)
    if(isGodot(file)&&(target!=null||args.bindingId!==undefined||args.copyOnly||args.generated||!args.files))
      throw Error('Godot 文本资源只支持预览后新增，不支持直接替换或改绑。')
    if(target!=null){
     validate(destination(modId,filename),modId)
     if(extension(filename)!==extension(file))throw Error('替换文件的格式须与原文件一致。')
    }
    if(seen.has(key(file)))throw Error('同一批次存在重名目标 '+file)
    seen.add(key(file))
    const indexed=state.paths.get(file)
    if(state.files.some(f=>key(f.path)===key(file)&&f.path!==file))throw Error('存在大小写或规范化别名 '+file)
    const old=await read(reads,file)
    if(target!=null&&!old||digest(old)!==(indexed?.digest??null))stale('无法核实目标 '+file)
    if((args.copyOnly===true||args.generated===true)&&(old||target!=null||indexed||state.raw.links.some(l=>key(l.path)===key(file))))throw Error('副本文件名已占用，请另取名称。')
    if((isGodot(file)||args.externalCopy===true)&&(old||indexed||target!=null))throw Error('目标已占用，请修改副本名称 · '+file)
    if(old&&args.files===undefined)throw Error('该文件已存在。')
    if(old){
     backupSize+=old.length
     if(backupSize>batchLimit)throw Error('本批次原文件备份超过 12 MiB，请分批替换。')
     decode(old.toString('base64'),file)
    }
    let bytes
    try{bytes=decode(content,file)}catch(e){throw Error(filename+' · '+e.message)}
    if(extension(filename)==='anim'){
     if(['RSRC','RSCC'].includes(bytes.toString('ascii',0,4))||bytes.includes(0))throw Error(filename+' · 二进制动画请用 Godot 另存为 .tres 文本资源。')
     inspectGodot(file.slice(0,-5)+'.anim',bytes)
    }
    total+=bytes.length
    if(!isAudio(file)&&!isGodot(file))images+=bytes.length
    if(total>batchLimit||images>4*limit)throw Error('每批素材合计限 12 MiB，其中图片合计限 4 MiB。')
    if(digest(old)===sha(bytes))throw Error('目标内容已相同，请移除 '+file)
    rows.push({file,before:digest(old),after:sha(bytes),bytes,backup:old?.toString('base64')??null})
   }
  }
  const details=undo?new Map():inspectGodotBatch(rows,state.paths)
  if(details.size&&rows.some(r=>r.before))throw Error('含 Godot 文件的批次只能新增副本，请先处理重名。')
  let binding
  if(!undo&&args.bindingId!==undefined){
   const [row]=rows
   const matches=state.raw.links.filter(x=>x.id===args.bindingId)
   const old=matches[0]
   if(!args.bindingId||matches.length!==1||state.paths.get(old.path)?.type!==(isAudio(row.file)?'音频':'图片')||state.paths.get(old.path)?.size>maxSize(old.path)||rows.length!==1||row.before!==null||!args.files||
      !state.items.some(x=>x.id===old.itemId)||!old.digest||old.digest!==state.paths.get(old.path)?.digest||
      state.raw.links.some(x=>key(x.path)===key(row.file)))throw Error('选择有效的设计绑定及未占用的同类素材文件名。')
   binding={before:old,after:{...old,path:row.file,digest:row.after}}
  }
  if(undo){
   binding=state.last.binding
   if(binding){
    const matches=state.raw.links.filter(x=>x.id===binding.before.id)
    if(matches.length!==1||!state.items.some(x=>x.id===binding.before.itemId)||
       state.paths.get(binding.before.path)?.digest!==binding.before.digest||
       revision(root,matches[0])!==revision(root,binding.after)&&!(state.pending&&revision(root,matches[0])===revision(root,binding.before)))
      stale('原资源或设计绑定已变化，保留当前版本。')
   }
   for(const row of state.last.rows)if(row.before===null&&state.raw.links.some(l=>key(l.path)===key(row.file)&&(!binding||binding.after.id!==l.id)))
    stale('新增资源已被其他对象绑定，请先核对使用者。')
  }
  if(undo&&rows.some(r=>r.after===null&&state.used?.get(r.file)?.some(x=>x.visual)))stale('立绘或特效仍在使用本批图片，请先解除绑定。')
  if(undo&&rows.some(r=>r.after===null&&state.used?.get(r.file)?.some(x=>x.cue)))stale('该音频已绑定场景或技能，请先解除绑定。')
  if(undo&&rows.some(r=>r.after===null&&state.used?.get(r.file)?.length))stale('预设、本机草稿或扫描到的模型仍在使用本批素材，请核对关联后再撤销。')
  await allowed(root,rows.map(r=>r.file))
  const impact=rows.map(({file,before,after})=>({file,before,after,...details.get(file),
   links:state.raw.links.filter(x=>key(x.path)===key(file)),uses:[...state.used?.get(file)||[]],
   duplicate:!!after&&(state.files.some(f=>f.digest===after)||rows.some(r=>r.file!==file&&r.after===after))}))
  const existingUIDs=new Map([...details].filter(([,info])=>info.uid).map(([file,info])=>[info.uid,file]))
  const evidence=[],unknown=[...state.unreadable]
  const deleting=new Set(undo?rows.filter(r=>r.after===null).map(r=>r.file):[])
  for(const p of state.refs){
   if(deleting.has(p))continue
   try{
    const {text}=await reads.text(p)
    evidence.push([p,sha(text)])
    const decoded=text.replace(/\\u([0-9a-f]{4})/gi,(_,n)=>String.fromCharCode(parseInt(n,16))).replaceAll('\\/','/')
    if(existingUIDs.size&&isGodot(p)){
     const uid=decoded.match(/^\s*\[gd_(?:scene|resource)\b[^\]]*?\buid\s*=\s*"(uid:\/\/[a-z\d]+)"/im)?.[1]?.toLowerCase()
     if(uid&&existingUIDs.has(uid))throw Object.assign(Error('工程中已存在相同的 Godot UID · '+p+'。请先在 Godot 中另存为新资源。'),{code:'duplicate-uid'})
    }
    const lines=decoded.normalize('NFC').toLowerCase().split(/\r?\n/)
    for(const row of impact){
     const name=key(path.basename(row.file)),uid=removedUIDs.get(row.file)
     const line=lines.findIndex(x=>x.includes(name)||uid&&x.includes(uid))
     if(line>=0)row.uses.push({file:p,line:line+1})
    }
   }catch(e){if(e.code==='duplicate-uid')throw e;unknown.push(p)}
  }
  if(undo&&[...deleting].some(isGodot)&&unknown.some(isGodot))stale('有无法核对引用的 Godot 文件，请检查后再撤销。')
  if(undo&&impact.some(x=>!x.after&&x.uses.length))stale('新增文件已有引用候选，先核对引用再移除。')
  if(!undo&&args.copyOnly===true){
   const source=state.paths.get(args.source?.path)
   if(!source?.digest||source.digest!==args.source?.digest||source.type!=='图片'||rows.length!==1||isAudio(rows[0].file))stale('原图已经变化，先重新扫描。')
  }
  if(!undo&&args.generated===true&&(rows.length!==1||isAudio(rows[0].file)))throw Error('只允许生成一张独立图片。')
  const stamp=revision(root,[state.revision,undo,impact,evidence,unknown,binding,args.copyOnly,args.source,args.generated,args.externalCopy])
  return {rows,preview:{impact,unknown,stamp,binding}}
 }
 async function replace(row,expected,data,completed){
  const {file}=row,dir=path.posix.dirname(file)
  const parent=await reads.resolve(dir,true),dest=path.join(root,file)
  const temp=path.join(parent,'.'+randomUUID()+'.tmp')
  if(data&&expected!==null)await writeFile(temp,data,{flag:'wx'})
  try{
   await allowed(root,[file])
   if(await reads.resolve(dir,true)!==parent||digest(await read(reads,file))!==expected)stale('文件在写入期间变化，请核对 '+file)
   if(!data)await unlink(dest)
   else if(expected===null)await writeFile(dest,data,{flag:'wx'})
   else await rename(temp,dest)
   completed?.push(row)
  }finally{
   if(data&&expected!==null&&await reads.resolve(dir,true)===parent)await unlink(temp).catch(e=>{if(e.code!=='ENOENT')throw e})
  }
 }
 async function apply(state,undo){
  const {rows,preview}=await plan(state,undo)
  if((undo||args.files!==undefined)&&args.stamp!==preview.stamp)stale('资源或候选引用已变化，请重新预览。')
  if(!undo&&rows.some(r=>isGodot(r.file))&&args.trustedSource!==true)throw Error('请先确认这些 Godot 文件来自可信来源。')
  if(!undo&&rows.some(r=>r.before)&&args.replace!==true)throw Error('请单独确认替换同路径文件。')
  await guard()
  if(!undo){
   const dirs=new Set()
   for(const {file,before} of rows)if(before===null){
    const parts=file.split('/')
    for(let i=1;i<parts.length;i++)dirs.add(parts.slice(0,i).join('/'))
   }
   for(const part of dirs){
    await guard()
    if(part!==modId)await reads.resolve(path.posix.dirname(part),true)
    try{await mkdir(path.join(root,part))}catch(e){if(e.code!=='EEXIST')throw e}
    await reads.resolve(part,true)
   }
  }
  const {binding}=preview
  let prior=state.raw
  async function updateBinding(target){
   const live=await readRecord(root,'design','resource-links')
   const entry=target
   if(typeof entry.path!=='string'||!entry.path.split('/').every(readableProjectPart))stale()
   if(revision(root,live)!==revision(root,prior)||digest(await read(reads,entry.path))!==entry.digest)
    stale('设计绑定或资源已变化。')
   const next={...live,links:live.links.map(x=>x.id===entry.id?entry:x)}
   await writeRecord(root,'design','resource-links',next)
   prior=next
   if(revision(root,await readRecord(root,'design','resource-links'))!==revision(root,next))stale('绑定写入后未能核实，请先检查。')
  }
  const batch=undo?state.last:{root,modId,binding,id:randomUUID(),at:new Date().toISOString(),rows:rows.map(({bytes,...row})=>row)}
  if(!undo)await save(batch)
  try{await mark({id:batch.id})}catch(error){
   if(!undo)await save(state.last)
   throw error
  }
  const done=[]
  try{
   if(undo&&binding)await updateBinding(binding.before)
   for(const row of rows){
    await guard()
    await replace(row,row.before,row.bytes,done)
   }
   for(const r of rows)if(digest(await read(reads,r.file))!==r.after)stale()
   await guard()
   if(!undo&&binding)await updateBinding(binding.after)
   await mark(null)
  }catch(error){
   // Incomplete undo can be retried. On import failure roll back only files we wrote.
   if(!undo){
    try{
     if(binding&&prior!==state.raw)await updateBinding(binding.before)
     for(const r of done.reverse())await replace(r,r.after,r.backup===null?null:decode(r.backup,r.file))
     for(const r of done)if(digest(await read(reads,r.file))!==r.before)stale()
     await mark(null)
     await save(state.last)
    }catch{throw Error('部分文件恢复失败，已保留本机备份，请重新扫描后核对。')}
   }
   throw error
  }
  if(undo)await save(null)
  return {file:rows[0]?.file,count:rows.length}
 }
 async function retain(state,commit=false){
  const {last,pending,raw,blocked}=state
  if(blocked||!pending||!last||pending.id!==last.id||args.batchId!==last.id||!last.rows.length)stale('仅支持在原宿主保留完整写入的中断批次。')
  const impact=[]
  for(const row of last.rows){
   validate(row.file,modId)
   if(!row.after||digest(await read(reads,row.file))!==row.after)stale('批次不完整或已被修改，请改用中断恢复。')
   impact.push({file:row.file,after:row.after,before:row.before,links:raw.links.filter(l=>key(l.path)===key(row.file)),uses:state.used?.get(row.file)||[]})
  }
  if(last.binding){
   const actual=raw.links.filter(l=>l.id===last.binding.after.id)
   if(actual.length!==1||revision(root,actual[0])!==revision(root,last.binding.after))stale('改绑尚未完成，请改用中断恢复。')
  }
  const stamp=revision(root,['retain',state.revision,last.id,impact])
  if(!commit)return {impact,stamp,unknown:[]}
  if(args.stamp!==stamp||args.retain!==true||args.confirm!==true)stale()
  await guard()
  if((await readRecord(root,'records','resource-pending'))?.id!==last.id)stale()
  await mark(null)
  return {count:impact.length,retained:true}
 }
 return {status,plan,apply,retain}
}
