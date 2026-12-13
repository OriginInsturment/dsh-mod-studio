import path from 'node:path'
import {randomUUID} from 'node:crypto'
import {lstat,realpath,mkdir,open,link,rename,unlink} from 'node:fs/promises'
import {optionalText,checkedPath,fingerprint} from './entry-transaction.mjs'
import {stale,hash} from './review-store.mjs'

const invalid=()=>{throw Error('只允许处理当前 Mod 中已核实的普通 C# 文件。')}
export function implementationFile(file){
  if(typeof file==='string'&&/^Scripts\/(?:.*\/)?(?:Pools\/|Characters\/.*Pool\.cs$)/i.test(file))
    throw Error('池文件受角色与卡池管理，请在对应页面本地修改。')
  if(typeof file!=='string'||!file.startsWith('Scripts/')||!file.endsWith('.cs')||file.length>400||
     file.split('/').some(s=>!s||/^[. ]|[. ]$|[\\:*?"<>|\x00-\x1f]/.test(s)||
       /^(?:con|prn|aux|nul|com\d|lpt\d|bin|obj|build|vendor|node_modules|secrets?|credentials?|tokens?)(?:\.|$)/i.test(s)))invalid()
  return file
}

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
async function replace(root,file,before,after){
  const absolute=await destination(root,file,before===null)
  const check=async()=>{
    if(await currentCode(root,file)!==before)changed()
    if(before!==null)await checkedPath(root,file)
  }
  await check()
  if(after===null){
    // Only undo of an unchanged, newly created file reaches this branch.
    await unlink(absolute)
  }else{
    const temp=absolute+'.'+randomUUID()+'.tmp'
    const handle=await open(temp,'wx',before===null?0o600:(await lstat(absolute)).mode)
    try{
      try{await handle.writeFile(after);await handle.sync()}finally{await handle.close()}
      await check()
      if(before===null){
        // Atomic create-if-absent: a competing creator must never be overwritten.
        await link(temp,absolute)
      }else await rename(temp,absolute)
    }finally{await unlink(temp).catch(e=>{if(e.code!=='ENOENT')throw e})}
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
    await replace(root,r.file,text,r.before)
    await store.save(root,{...data,records:data.records.filter(x=>x!==r)})
    return {file:r.file}
  }
  return {apply,undo}
}
