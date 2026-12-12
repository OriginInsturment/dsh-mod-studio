import {randomUUID} from 'node:crypto'
import {lstat,mkdir,open,rename,unlink,writeFile} from 'node:fs/promises'
import path from 'node:path'
import {stale} from './review-store.mjs'

const limit=4*1024*1024
const suffix='.modstudio.tmp'

// A successful rename frees this name for the next writer. Never remove or
// commit someone else's lock, even if it contains identical bytes.
const statFile=file=>lstat(file,{bigint:true})
const sameFile=(a,b)=>a.dev===b.dev && a.ino===b.ino
function unchanged(a,b){
  return sameFile(a,b) && b.isFile() && b.nlink===1n && a.size===b.size &&
    a.mtimeNs===b.mtimeNs && a.ctimeNs===b.ctimeNs
}

export async function writeCardFiles({dataRoot,guardData,reads,className,files,check}){
  if(!Array.isArray(files)||!files.length||files.length>2||!className||/[\\/:]/.test(className))throw Error('无效的单卡写入请求。')
  const types=new Set()
  const items=files.map(({file,before,after})=>{
    const ext=path.extname(file).toLowerCase()
    if(!['.cs','.json'].includes(ext)||types.has(ext)||!Buffer.isBuffer(before)||!Buffer.isBuffer(after))throw Error('无效的单卡文件。')
    if(before.length>limit||after.length>limit)throw Error('卡牌文件过大。')
    types.add(ext)
    return {file,ext,before:Buffer.from(before),after:Buffer.from(after)}
  })
  const backups=[],completed=[]

  async function current(item,expected){
    if(await reads.resolve(item.file)!==item.dest || !(await reads.bytes(item.file,limit)).equals(expected))
      stale(`文件已变化，未覆盖：${item.file}`)
  }
  async function stage(item,expected,next){
    await current(item,expected)
    const mode=(await lstat(item.dest)).mode & 0o777
    const handle=await open(item.temp,'wx',mode).catch(error=>{
      if(error.code==='EEXIST')stale(`写入冲突，暂存文件已存在：${item.file}`)
      throw error
    })
    try{
      item.lock=await handle.stat({bigint:true})
      await handle.writeFile(next)
      await handle.sync()
    }finally{await handle.close()}
  }
  async function verify(item,expected,next){
    // Bracket both byte reads: a same-inode edit can invalidate either snapshot
    // while the other file is being checked. This also applies to rollback.
    const [source,staged]=await Promise.all([statFile(item.dest),statFile(item.temp)])
    await current(item,expected)
    if(!(await reads.bytes(item.file+suffix,limit)).equals(next))
      stale(`暂存文件已变化，未写回：${item.file}`)
    const [disk,lock]=await Promise.all([statFile(item.dest),statFile(item.temp)])
    if(!unchanged(source,disk))stale(`文件已变化，未覆盖：${item.file}`)
    if(!sameFile(item.lock,lock)||!unchanged(staged,lock))stale(`暂存锁冲突，未写回：${item.file}`)
  }
  async function replace(item,expected,next){
    await verify(item,expected,next)
    await rename(item.temp,item.dest)
    item.lock=null
  }

  try{
    for(const item of items){
      item.dest=await reads.resolve(item.file)
      item.temp=item.dest+suffix
      await stage(item,item.before,item.after)
    }
    const dir=await guardData(path.join(dataRoot,'card-backups'))
    await mkdir(dir,{recursive:true})
    if(!(await lstat(dir)).isDirectory())throw Error('无法使用卡牌备份目录。')
    for(const {before,ext} of items){
      const backup=await guardData(path.join(dir,`${className}-${Date.now()}-${randomUUID()}${ext}.bak`))
      await writeFile(backup,before,{flag:'wx',mode:0o600,flush:true})
      backups.push(backup)
    }
    await check()
    // Catch stale siblings before the first rename, then recheck each at commit.
    for(const item of items.slice(1))await verify(item,item.before,item.after)
    for(const item of items){
      await replace(item,item.before,item.after)
      completed.push(item)
    }
    return {backups}
  }catch(error){
    for(const item of completed.reverse()){
      try{
        await stage(item,item.after,item.before)
        await replace(item,item.after,item.before)
      }catch{
        stale(`写入失败，回滚冲突：${item.file}。请人工核对，备份保留在：${backups.join('、')}`)
      }
    }
    throw error
  }finally{
    const failed=[]
    for(const item of items)if(item.lock){
      try{if(sameFile(item.lock,await statFile(item.temp)))await unlink(item.temp)}
      catch(error){if(error.code!=='ENOENT')failed.push(item.file+suffix)}
    }
    if(failed.length)stale(`暂存文件清理失败，请核对：${failed.join('、')}`)
  }
}
