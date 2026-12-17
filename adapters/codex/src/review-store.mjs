import {createHash,randomUUID} from 'node:crypto'
import {open,mkdir,unlink,lstat,readFile} from 'node:fs/promises'
import path from 'node:path'
import {readRecord,writeRecord,recordFile} from './project-data.mjs'
import {workspace} from './shell/design-model.mjs'
import {DESIGN_KINDS} from '../../../design.js'
import {isDeepStrictEqual} from 'node:util'

export const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex')
export function stale(message='记录已变更，请刷新后重新核对。'){
  throw Object.assign(Error(message),{status:409,code:'studio-codex/review-stale'})
}
export const revision=(root,value)=>hash([root,value])
export const readWorkspace=root=>readRecord(root,'design','workspace')
const keys=['requests','bindings','pending','processed','links','history']
function validLedger(data,root){
  if(!data || data.version!==1 || data.root!==root || !Number.isSafeInteger(data.seq) ||
    !keys.every(k=>Array.isArray(data[k])&&data[k].every(item=>item&&typeof item==='object'&&!Array.isArray(item))) ||
    data.pending.some(p=>!p.id||!p.designId||!Number.isSafeInteger(p.revision)||!p.values||!p.item||
      !p.preset||!DESIGN_KINDS.includes(p.kind)||typeof p.name!=='string'||!Array.isArray(p.missing)||
      !p.missing.every(k=>typeof k==='string')||p.preset.uid!==p.id) ||
    data.history.some(report=>!Array.isArray(report.results)||report.results.some(r=>!r?.id||!r.action)) ||
    data.bindings.some(b=>!b.designId||!b.kind||!b.base||!Number.isSafeInteger(b.seq)) ||
    data.requests.some(r=>!Array.isArray(r.docIds)||!r.requestId||!Number.isSafeInteger(r.seq)) ||
    new Set(data.pending.map(p=>p.id)).size!==data.pending.length ||
    new Set(data.bindings.map(b=>b.designId)).size!==data.bindings.length)
    throw Error('此工程的复核记录格式不兼容，未覆盖原文件。')
  return data
}
export async function ledgerFor(store,root){
  const data=await store.get(root)
  if(data===undefined)return {version:1,root,seq:0,...Object.fromEntries(keys.map(key=>[key,[]]))}
  return validLedger(data,root)
}

// Both host processes can edit the same design file. Hold the lock across
// the revision check and all writes, not while the author is reviewing.
export async function withWorkspaceLock(root,operation,recoveryId,mappingRecoveryId,objectRecoveryId){
  const file=await recordFile(root,'design','workspace')
  const lock=file+'.lock'
  await mkdir(path.dirname(file),{recursive:true})
  let handle
  try{handle=await open(lock,'wx')}
  catch(e){
    if(e.code!=='EEXIST')throw e
    const busy=()=>stale('设计记录正在保存，请稍后重试。')
    const info=await lstat(lock,{bigint:true})
    if(!info.isFile()||info.nlink!==1n||info.size>64n)busy()
    const pid=Number(await readFile(lock,'utf8'))
    if(Number.isSafeInteger(pid)&&pid>0){
      let live=true
      try{process.kill(pid,0)}catch(err){live=err.code!=='ESRCH'}
      if(live)busy()
    }else if(Date.now()-Number(info.mtimeMs)<120000)busy()
    const current=await lstat(lock,{bigint:true})
    if(current.ino!==info.ino||current.mtimeNs!==info.mtimeNs||current.birthtimeNs!==info.birthtimeNs)busy()
    await unlink(lock)
    handle=await open(lock,'wx')
  }
  try{
    await handle.writeFile(String(process.pid))
    const output=await readRecord(root,'design','output-pending')
    if(output&&(!objectRecoveryId||output.id!==objectRecoveryId))stale('请先在原宿主的机制管理中恢复对象生成。')
    const mapping=await readRecord(root,'design','mapping-pending')
    if(mapping&&(!mappingRecoveryId||mapping.id!==mappingRecoveryId))stale('请先在原宿主的机制管理中恢复中断的字段批次。')
    const marker=await readRecord(root,'design','refactor-pending')
    if(marker && (!recoveryId||marker.id!==recoveryId))stale('上次重构未完成，请在原宿主的代码结构中恢复。')
    return await operation()
  }
  finally{await handle.close();await unlink(lock)}
}

function compatible(raw,normalized){
  if(raw===null||typeof raw!=='object')return isDeepStrictEqual(raw,normalized)
  if(!normalized||typeof normalized!=='object'||Array.isArray(raw)!==Array.isArray(normalized))return false
  if(Array.isArray(raw)&&raw.length!==normalized.length)return false
  return Object.entries(raw).every(([key,value])=>Object.hasOwn(normalized,key)&&compatible(value,normalized[key]))
}

function environment(state,edits,checkSource=true){
  return hash([state.project.modId,state.project.library,state.manifest,
    state.scan.items.map(i=>checkSource?[i.file,i.className,i.sourceDigest]:[i.file,i.className]),edits.map(e=>[e.id,e.rev])])
}

export function reviewStore({local,engine,checkpoint,invoke,buffers}){
  const store=local.review
  async function readDrafts(current,raw){
    const disk=raw?raw.value:await store.drafts(current.root)
    if(disk!==undefined&&(!disk||typeof disk!=='object'||Array.isArray(disk)||
       (disk.version!=null&&![1,2].includes(disk.version))||
       Object.entries(current.drafts).some(([k,v])=>Array.isArray(v)&&k in disk&&!Array.isArray(disk[k]))))
      throw Error('预设文件格式不兼容，未覆盖原文件。')
    const normalized=engine.normalizeDrafts(structuredClone(disk))
    if(disk&&!compatible(disk,normalized))stale('预设含有不能安全保留的字段，请先核对原文件。')
    // state() exposes only the public columns. Keep private fields (including
    // character ownership aliases) in the full snapshot used for writes.
    for(const [key,value] of Object.entries(current.drafts)){
      if(hash([normalized[key]])!==hash([value]))stale('磁盘预设与当前工程不一致，请重新打开工程再核对。')
    }
    return normalized
  }
  async function finish(current,ledger){
    const {root}=current
    const job=ledger.journal
    if(!job)stale('没有待恢复的导入。')
    const {checksum,...intent}=job
    const {journal,...prior}=ledger
    if(checksum!==hash(intent)||!job.id||job.project!==current.project.modId||job.previous!==hash(prior)||
       job.next?.journal||!job.drafts||!job.workspace&&!(job.fieldsOnly&&job.workspace===null&&job.beforeWorkspace===hash(null)))stale('导入记录不完整，请核对工程文件。')
    validLedger(job.next,root)
    workspace(job.workspace)
    const check=(value,before,after)=>{
      const now=hash(value)
      if(now===hash(after))return false
      if(now!==before)stale('中断后文件已被其他操作修改，未覆盖，请先核对。')
      return true
    }
    const raw=await store.drafts(root)
    const disk=await readDrafts(current,{value:raw})
    const saveDrafts=check(disk,job.beforeDrafts,job.drafts)
    check(await readWorkspace(root),job.beforeWorkspace,job.workspace)
    if(saveDrafts){
      if(hash([raw])!==job.original)stale('预设原文件已更改，未补写。')
      const fresh=await invoke('scan',{projectRoot:root})
      if(fresh.root!==root||environment(fresh,await buffers.read(root),job.checkSource===true)!==job.environment)
        stale('工程代码或未保存的表单发生变化，未补写预设。')
      // Publish the unique shared decision under the workspace lock before
      // either private preset store can create a card. Recovery compares
      // the exact transaction identity, not a boolean "already imported".
      if(job.sharedDecision&&check(await readWorkspace(root),job.beforeWorkspace,job.workspace)){
        await writeRecord(root,'design','workspace',job.workspace)
        await checkpoint?.('workspace')
        if(hash(await readWorkspace(root))!==hash(job.workspace))stale()
      }
      await invoke('save-drafts',{projectRoot:root,drafts:job.drafts})
      await checkpoint?.('drafts')
    }
    const state=await invoke('state')
    if(state.root!==root||hash(await readDrafts(state))!==hash(job.drafts))stale('预设写入结果不符，请先核对。')
    if(check(await readWorkspace(root),job.beforeWorkspace,job.workspace)){
      await writeRecord(root,'design','workspace',job.workspace)
      await checkpoint?.('workspace')
    }
    if(hash(await readWorkspace(root))!==hash(job.workspace)||hash(await store.get(root))!==hash(ledger))
      stale('设计或导入记录发生变化，未确认本次操作。')
    await store.save(root,job.next)
    return {...state,reviewEpoch:job.next.epoch,workspace:job.workspace,revision:revision(root,job.workspace),report:job.next.history[0],
      pending:job.next.pending,history:job.next.history,uid:job.uid}
  }
  async function commit(current,ledger,{drafts,design,next,uid,fieldsOnly=false}){
    const {root}=current
    const raw=await store.drafts(root)
    const before=await readDrafts(current,{value:raw})
    const after=engine.normalizeDrafts({...before,...drafts})
    if(hash(before)!==hash(after)&&engine.preserveCharacterAliases)
      engine.preserveCharacterAliases(before,after,await engine.readStudioOwnership(root))
    const beforeWorkspace=await readWorkspace(root)
    if(hash(beforeWorkspace)!==hash(current.workspace)||hash(await ledgerFor(store,root))!==hash(ledger))stale()
    if(Buffer.byteLength(JSON.stringify(design))>6*1024*1024)throw Error('设计记录超过 6 MiB，未写入。')
    workspace(design)
    validLedger(next,root)
    if(hash(before)!==hash(after))next.epoch=randomUUID()
    if(fieldsOnly&&(hash(after)!==hash(drafts)||hash(design)!==hash(beforeWorkspace)))stale('预设规范化将改动其他内容，请先核对。')
    const intent={id:randomUUID(),project:current.project.modId,previous:hash(ledger),beforeDrafts:hash(before),fieldsOnly,checkSource:true,
      sharedDecision:current.batch?.source==='bridge',
      original:hash([raw]),environment:environment(current,current.buffers),
      beforeWorkspace:hash(beforeWorkspace),drafts:after,workspace:design,next,uid}
    // One private atomic rename prepares the intent; replacing it with next
    // records completion. A restart infers each step from before/after hashes.
    const pending={...ledger,journal:{...intent,checksum:hash(intent)}}
    await store.save(root,pending)
    await checkpoint?.('intent')
    return finish(current,pending)
  }
  return {commit,finish,readDrafts}
}
