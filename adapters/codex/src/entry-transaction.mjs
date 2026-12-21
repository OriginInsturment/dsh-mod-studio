import {readableProjectPart} from '../../../design.js'
import path from 'node:path'
import {createHash, randomUUID} from 'node:crypto'
import {lstat,open,readFile,realpath,rename,unlink,writeFile} from 'node:fs/promises'
import {stale} from './review-store.mjs'

export const fingerprint=text=>createHash('sha256').update(text).digest('hex')
export const designPath='.modstudio/design/workspace.json'
const bad=()=>{throw Error('只允许访问本工程中可核实的普通文件。')}

export async function checkedPath(root,file){
  if(typeof file!=='string'||!file||/[:\\\x00-\x1f]/.test(file)||path.isAbsolute(file))bad()
  let current=root
  const parts=file.split('/')
  for(const [i,name] of parts.entries()){
    if(!name||/[. ]$/.test(name)||name.startsWith('.')&&!(i===0&&name==='.modstudio'))bad()
    current=path.join(current,name)
    const stat=await lstat(current)
    if(stat.isSymbolicLink()||(i===parts.length-1?!stat.isFile()||stat.nlink!==1:!stat.isDirectory()))bad()
  }
  if(path.relative(current,await realpath(current))!=='')bad()
  return current
}

// Retain BOM and exact newlines. Refuse partial, binary and lossy decodes.
export async function readExact(root,file){
  const absolute=await checkedPath(root,file)
  const handle=await open(absolute,'r')
  try{
    const info=await handle.stat()
    if(!info.isFile()||info.nlink!==1||info.size>6*1024*1024)bad()
    const buf=await handle.readFile()
    if(buf.length!==info.size||buf.includes(0))bad()
    return new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(buf)
  }finally{await handle.close()}
}
export async function optionalText(root,file){
  try{return await readExact(root,file)}
  catch(e){if(e.code==='ENOENT')return null;throw e}
}
export async function ownership(root){
  const text=await optionalText(root,'.modstudio/manifest.json')
  if(text===null)return {files:{},localization:{}}
  const data=JSON.parse(text.replace(/^\uFEFF/,''))
  if(!data?.files||!data.localization)throw Error('生成清单损坏，已阻止修改。')
  return data
}
async function expectBefore(root,{file,before}){
  if((before===null?await optionalText(root,file):await readExact(root,file))!==before)stale('文件已被其他窗口修改，请保留输入并重新预览。')
}
async function replace(root,change,created){
  // Creation/removal is restricted to approved journal types. Resolve
  // each parent again, including during recovery from private storage.
  if(change.before===null||change.after===null){
    const parts=change.file.split('/')
    const mechanismFile=change.file==='.modstudio/design/mechanism-library.json'
    if(!mechanismFile&&(parts[0]!=='Scripts'||!parts.every(readableProjectPart)||!/(?:[.]cs(?:[.]uid)?|[.]json)$/.test(change.file)))bad()
    let dir=root
    for(const part of parts.slice(0,-1)){
      dir=path.join(dir,part)
      const stat=await lstat(dir)
      if(!stat.isDirectory()||stat.isSymbolicLink()||path.relative(dir,await realpath(dir)))bad()
    }
    await expectBefore(root,change)
    if(change.after===null){
      await unlink(await checkedPath(root,change.file))
    }else{
      const handle=await open(path.join(root,change.file),'wx')
      created?.()
      try{await handle.writeFile(change.after)}finally{await handle.close()}
    }
    if(await optionalText(root,change.file)!==change.after)stale()
    return
  }
  const absolute=await checkedPath(root,change.file)
  const temp=absolute+'.'+randomUUID()+'.tmp'
  await writeFile(temp,change.after,{flag:'wx',mode:(await lstat(absolute)).mode})
  try{
    await expectBefore(root,change)
    await rename(temp,absolute)
    if(await readExact(root,change.file)!==change.after)stale('修改后未能读回一致内容。')
  }finally{await unlink(temp).catch(()=>{})}
}
function reverse(changes){
  return changes.map(({file,before,after,flowBindings,resourcePeers})=>({file,before:after,after:before,...(flowBindings?{flowBindings}:{}),...(resourcePeers?{resourcePeers}:{})})).reverse()
}

// Journal and most recent per-entry backup live in private, host-controlled
// storage, never inside the mod or its source archive. No path supplied by
// the renderer is used for recovery. Caller holds the shared project lock.
export function transactions(store,checkpoint,beforeChange){
  async function status(root,modId){
    const data=await store.get(root)
    if(!data)return {version:1,root,modId,history:[]}
    if(data.version!==1||data.root!==root||!Array.isArray(data.history))stale('编辑记录与当前工程不匹配。')
    if(data.modId!==modId){
      if(data.pending)stale('其他 Mod 有待恢复的修改。')
      return {version:1,root,modId,history:[]}
    }
    return data
  }
  async function recover(data){
    const {root,pending}=data
    const changes=reverse(pending.changes.filter(c=>!c.notCreated))
    const restore=[]
    for(const c of changes){
      const content=await optionalText(root,c.file)
      if(content===c.after)continue
      if(content!==c.before)stale('恢复目标又被手动修改，未覆盖。请先核对文件。')
      restore.push(c)
    }
    for(const change of restore)await beforeChange?.(change)
    for(const change of restore)await replace(root,change)
    const {pending:omit,...clean}=data
    await store.save(root,clean)
  }
  async function commit(data,identity,changes,undoId,validate){
    for(const c of changes)if(c.before===null||c.after===null){
      if(identity==='refactor'&&/\.cs(?:\.uid)?$/.test(c.file))continue
      if(identity==='object-output'&&c.file==='.modstudio/design/mechanism-library.json'&&changes.some(x=>x.flowBindings))continue
      if(identity==='object-output'&&/^Scripts\/(?:[^/]+\/)*[A-Za-z_]\w*\.(cs|json)$/.test(c.file))continue
      bad()
    }
    const {root}=data
    if(data.pending)stale('请先恢复上次中断的原文件修改。')
    for(const c of changes)await expectBefore(root,c)
    const pending={id:randomUUID(),at:new Date().toISOString(),identity,changes}
    const journal={...data,pending}
    await store.save(root,journal)
    // Do not unlink an identical file created by a concurrent writer.
    // Existing paths still need full conflict checks, even before their turn.
    const created=new Set()
    try{
      for(const [i,c] of changes.entries()){
        await beforeChange?.(c)
        await replace(root,c,()=>created.add(c))
        await checkpoint?.(i)
      }
      for(const c of changes)if(await optionalText(root,c.file)!==c.after)stale()
      await validate?.()
      const history=data.history.filter(h=>h.identity!==identity)
      if(!undoId)history.unshift(pending)
      await store.save(root,{...data,history:history.slice(0,20)})
      return {undoId:undoId?null:pending.id}
    }catch(e){
      const rollback=changes.map(c=>c.before===null&&!created.has(c)?{...c,notCreated:true}:c)
      const recovery={...journal,pending:{...pending,changes:rollback}}
      try{
        if(rollback.some(c=>c.notCreated))await store.save(root,recovery)
        await recover(recovery)
      }catch{throw Error('文件与备份不一致，已保留恢复记录。请先恢复中断修改。')}
      throw e
    }
  }
  return {status,commit,recover,undo:(data,record)=>commit(data,record.identity,reverse(record.changes),record.id)}
}
