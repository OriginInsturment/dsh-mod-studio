import {mkdir,open,readFile,writeFile,rename,lstat,unlink} from 'node:fs/promises'
import {setTimeout as delay} from 'node:timers/promises'
import {createHash,randomUUID} from 'node:crypto'
import {isDeepStrictEqual} from 'node:util'
import path from 'node:path'

const kinds=new Set(['cards','powers','relics','potions','events','enchantments'])
const queues=new Map()
// Sidebar and chat can run separate MCP processes. Serialize the whole
// read/check/rename sequence in private data, never in the Mod workspace.
async function revisionLock(file,work){
  const lock=file+'.lock'
  await mkdir(path.dirname(file),{recursive:true})
  let handle
  for(let attempt=0;attempt<50;attempt++){
    try{handle=await open(lock,'wx');break}
    catch(e){
      if(e.code!=='EEXIST')throw e
      const info=await lstat(lock).catch(()=>null)
      if(info?.isFile()&&info.nlink===1&&Date.now()-info.mtimeMs>120000){
        // A crashed writer can leave its marker. Never evict a living owner.
        const pid=Number(await readFile(lock,'utf8').catch(()=>''))
        let active=false
        if(pid>0)try{process.kill(pid,0);active=true}catch(err){active=err.code!=='ESRCH'}
        if(!active){
          const same=await lstat(lock).catch(()=>null)
          if(same?.ino===info.ino&&same?.mtimeMs===info.mtimeMs)await unlink(lock).catch(()=>{})
        }
      }
      await delay(20)
    }
  }
  if(!handle)throw Error('另一窗口正在保存修改稿，请稍后重试。')
  try{await handle.writeFile(String(process.pid));return await work()}
  finally{await handle.close();await unlink(lock)}
}
function verify(r,stored=false){
  const [kind,uid]=JSON.parse(r.id)
  if(!kinds.has(kind)||typeof uid!=='string'||!uid.trim()||r.id!==JSON.stringify([kind,uid])||
    !Number.isSafeInteger(r.rev)||r.rev<=0||(!(stored&&r.removed===true)&&
      (r.removed!==undefined||kind!==r.kind||typeof r.title!=='string'||r.value?.uid!==uid)))
    throw Error('无效的表单身份或版本')
}

export function createEditBufferStore(dataRoot,guardData,sourceCards=false){
  const dir=path.join(dataRoot,'codex',sourceCards?'card-revisions':'edit-buffers')
  function run(root,change){
    const normalized=path.resolve(root)
    const key=process.platform==='win32'?normalized.toLowerCase():normalized
    const file=path.join(dir,createHash('sha256').update(key).digest('hex')+'.json')
    const work=async()=>{
      let rows=[]
      try{
        const info=await lstat(file)
        if(!info.isFile()||info.nlink!==1)throw Error('暂存文件链接不可用')
        rows=JSON.parse(await readFile(file,'utf8'))
      }catch(e){if(e.code!=='ENOENT')throw e}
      if(!Array.isArray(rows)||new Set(rows.map(r=>r.id)).size!==rows.length)throw Error('暂存文件损坏')
      for(const row of rows)verify(row,true)
      if(!change)return rows.filter(r=>!r.removed)
      const result=change(rows)
      if(!result)return result
      if(result==='absent')return true
      await mkdir(dir,{recursive:true})
      const tmp=file+'.'+randomUUID()+'.tmp'
      await guardData(tmp)
      await writeFile(tmp,JSON.stringify(rows),{flag:'wx'})
      try{await guardData(file);await rename(tmp,file)}
      catch(e){await unlink(tmp).catch(()=>{});throw e}
      return true
    }
    const job=(queues.get(file)||Promise.resolve()).then(async()=>{
      await guardData(file)
      return sourceCards&&change?revisionLock(file,work):work()
    })
    const tail=job.catch(()=>{}).finally(()=>{if(queues.get(file)===tail)queues.delete(file)})
    queues.set(file,tail)
    return job
  }
  return {
    read:root=>run(root),
    put:async(root,record,previousRev=0)=>{await run(root,rows=>{
      verify(record)
      const i=rows.findIndex(x=>x.id===record.id),old=rows[i]
      if(old&&isDeepStrictEqual(record,old))return false
      if(sourceCards&&(old&&!old.removed?old.rev:0)!==previousRev)
        throw Error('另一窗口已更新原卡修改稿。请保留输入并重新打开。')
      if(old&&record.rev<=old.rev)throw Error('此草稿已有更新版本，请重新打开')
      rows[i<0?rows.length:i]=record
      return true
    })},
    remove:(root,id,rev)=>run(root,rows=>{
      verify({id,rev,removed:true},true)
      const i=rows.findIndex(x=>x.id===id)
      if(i<0)return 'absent'
      if(rows[i].rev!==rev)return false
      if(rows[i].removed)return 'absent'
      // Keep only the revision to reject a delayed retry after cancellation.
      rows[i]={id,rev,removed:true}
      return true
    })
  }
}
