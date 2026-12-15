import {checkedImplementationFile} from '../../../design.js'
import path from 'node:path'
import {randomUUID} from 'node:crypto'
import {lstat,realpath,mkdir,open,link,rename,unlink,readFile} from 'node:fs/promises'
import {optionalText,checkedPath,fingerprint} from './entry-transaction.mjs'
import {stale,hash} from './review-store.mjs'

const invalid=()=>{throw Error('只允许处理当前 Mod 中已核实的普通 C# 文件。')}
export const implementationFile=checkedImplementationFile

async function destination(root,file,create=false){
  const parts=implementationFile(file).split('/')
  let dir=root
  for(const part of parts.slice(0,-1)){
    dir=path.join(dir,part)
    if(create)await mkdir(dir).catch(e=>{if(e.code!=='EEXIST')throw e})
    let info
    try{info=await lstat(dir)}catch(e){if(!create&&e.code==='ENOENT')break;throw e}
    if(info.isSymbolicLink()||!info.isDirectory()||path.relative(dir,await realpath(dir)))invalid()
  }
  return path.join(root,...parts)
}

export async function currentCode(root,file){
  await destination(root,file)
  return optionalText(root,file)
}
const changed=()=>stale('原文件已变化，未覆盖。请重新核对并生成差异。')
// The staged file keeps its filesystem identity across rename/link. Recording
// it before publication distinguishes our file from a competing creator's.
export async function fileIdentity(absolute,links=1n){
  const s=await lstat(absolute,{bigint:true})
  if(!s.isFile()||s.nlink!==links||!s.ino)invalid()
  return [s.dev,s.ino,s.birthtimeNs].join('/')
}
// A crash can leave both names alive between link() and unlink(). Only
// detach the exact scratch name from the journal, never another hard link.
export async function clearStage(root,file,nonce,expected,text){
  if(!nonce)return
  if(!/^[0-9a-f-]{36}$/.test(nonce))invalid()
  const target=await destination(root,file)
  const temp=target+'.'+nonce+'.tmp'
  const info=await lstat(temp,{bigint:true}).catch(e=>{if(e.code!=='ENOENT')throw e})
  if(!info)return
  if(info.nlink===2n){
    if(await fileIdentity(target,2n)!==expected)changed()
  }else if(info.nlink!==1n)invalid()
  if(await fileIdentity(temp,info.nlink)!==expected||info.size!==BigInt(Buffer.byteLength(text))||
     !(await readFile(temp)).equals(Buffer.from(text)))changed()
  await unlink(temp)
}
// AI receipts never enter the generator's ownership map. They are keyed
// by path and digest so a changed, deleted or rolled-back file won't match.
export function aiReceipt(file,digest){
  return '.modstudio/ai-origins/'+fingerprint(file+'\n'+digest)+'.json'
}
async function noteConfirmation(root,file,text){
  const hash=fingerprint(text),relative=aiReceipt(file,hash)
  for(const directory of ['.modstudio','.modstudio/ai-origins']){
    const absolute=path.join(root,directory)
    await mkdir(absolute).catch(e=>{if(e.code!=='EEXIST')throw e})
    const info=await lstat(absolute)
    if(info.isSymbolicLink()||!info.isDirectory()||path.relative(absolute,await realpath(absolute)))invalid()
  }
  const content=JSON.stringify({version:1,source:'ai-confirmed',path:file,hash})
  const existing=await optionalText(root,relative)
  if(existing===content)return
  if(existing!==null)invalid()
  const handle=await open(path.join(root,relative),'wx',0o600)
  try{await handle.writeFile(content);await handle.sync()}finally{await handle.close()}
}
export async function replace(root,file,before,after,journal,confirmed=true){
  const absolute=await destination(root,file,before===null)
  const check=async()=>{
    if(await currentCode(root,file)!==before)changed()
    if(before!==null)await checkedPath(root,file)
    if(journal&&before!==null&&await fileIdentity(absolute)!==journal.expected)changed()
  }
  await check()
  if(after===null){
    // Only undo of an unchanged, newly created file reaches this branch.
    if(journal){
      await journal.stage(null)
      await check()
    }
    await unlink(absolute)
    journal?.published()
  }else{
    const nonce=randomUUID()
    const temp=absolute+'.'+nonce+'.tmp'
    const handle=await open(temp,'wx',before===null?0o600:(await lstat(absolute)).mode)
    let staged
    try{
      try{await handle.writeFile(after);await handle.sync()}finally{await handle.close()}
      if(journal){
        staged=await fileIdentity(temp)
        await journal.stage(staged,nonce)
        if(await fileIdentity(temp)!==staged||!(await readFile(temp)).equals(Buffer.from(after)))changed()
      }
      if(confirmed)await noteConfirmation(root,file,after)
      await check()
      if(before===null){
        // Atomic create-if-absent: a competing creator must never be overwritten.
        await link(temp,absolute)
      }else await rename(temp,absolute)
      journal?.published()
    }finally{
      if(staged)await clearStage(root,file,nonce,staged,after)
      else await unlink(temp).catch(e=>{if(e.code!=='ENOENT')throw e})
    }
  }
  if(await currentCode(root,file)!==after)stale('文件写入后读回不符，请核对备份和磁盘。')
}

// Per-project backups live outside the Mod. The renderer can present a receipt,
// never supply an undo path, replacement text, or a program to execute.
const signature=({root,modId},{id,file,before,afterHash})=>hash([root,modId,id,file,before,afterHash])
export function implementationFiles(store){
  async function load(root,modId){
    const data=await store.get(root,modId)
    if(!data)return {root,modId,records:[]}
    if(data.root!==root||data.modId!==modId||!Array.isArray(data.records)||
       data.records.some(r=>!r?.id||signature(data,r)!==r.signature))stale('AI 写入备份与此工程不匹配。')
    return data
  }
  async function apply({root,modId,file,before,after},verify){
    const data=await load(root,modId)
    const r={id:randomUUID(),file,before,afterHash:fingerprint(after)}
    r.signature=signature(data,r)
    await store.save(root,{...data,records:[r,...data.records].slice(0,20)})
    await verify()
    await replace(root,file,before,after)
    return {file,undoId:r.id,creating:before===null}
  }
  async function undo({root,modId},undoId,verify){
    const data=await load(root,modId)
    const r=data.records.find(x=>x.id===undoId)
    if(!r||data.records.find(x=>x.file===r.file)!==r)stale('未找到可撤销的本文件最近一次 AI 写入。')
    const text=await currentCode(root,r.file)
    if(text===null||fingerprint(text)!==r.afterHash)changed()
    await verify()
    await replace(root,r.file,text,r.before,null,false)
    await store.save(root,{...data,records:data.records.filter(x=>x!==r)})
    return {file:r.file}
  }
  return {apply,undo}
}
