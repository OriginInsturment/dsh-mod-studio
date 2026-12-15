import path from 'node:path'
import {randomUUID} from 'node:crypto'
import {hash,stale} from './review-store.mjs'
import {clearStage,currentCode,fileIdentity,implementationFile,replace} from './implementation-files.mjs'
import {proposalDigest} from './proposal-workspace.mjs'
import {fingerprint} from './entry-transaction.mjs'

// The caller holds withWorkspaceLock for each operation. The journal lives
// outside the project and is never hydrated from a renderer-supplied path.
async function load({root,modId},{store}){
  const raw=await store.get(root,modId)
  if(raw==null)return {version:1,root,modId,pending:null,records:[]}
  const {signature,...data}=structuredClone(raw)
  if(data.version!==1||data.root!==root||data.modId!==modId||signature!==hash(data)||
     !Array.isArray(data.records))stale('实现组备份与当前工程不符，未覆盖文件。')
  return data
}
async function save(data,{store}){
  await store.save(data.root,{...structuredClone(data),signature:hash(data)})
}
const files=row=>row.changes.map(c=>c.file)
// Numeric writes and their evidence must become visible together. Undo
// removes the same journal row, exposing the previous observation again.
export async function writtenFields(identity,store,activeGroup){
  const {records,pending}=await load(identity,{store})
  if(pending&&(!activeGroup||pending.groupId!==activeGroup))stale('联动写入尚未完成，请先在写入历史中核对恢复。')
  const latest=new Map()
  for(const record of records)for(const field of record.fields??[]){
    const key=JSON.stringify([field.uid,field.key])
    if(!latest.has(key))latest.set(key,field)
  }
  return latest
}
export async function groupState(identity,io){
  const {pending,records}=await load(identity,io)
  return {
    pending:pending&&{groupId:pending.groupId,direction:pending.direction,files:files(pending),blocked:pending.blocked},
    records:records.map(row=>({groupId:row.groupId,undoId:row.undoId,files:files(row),time:row.time,items:row.items,
      codeHashes:Object.fromEntries(row.changes.map(c=>[c.file,fingerprint(c.after)]))}))
  }
}
async function snapshot(root,file){
  const text=await currentCode(root,file)
  return {text,id:text===null?null:await fileIdentity(path.join(root,file))}
}
const conflict=()=>stale('实现组文件已变化，未覆盖。请重新核对。')
function latest(records,file){
  for(const record of records){
    const c=record.changes.find(c=>c.file.toUpperCase()===file.toUpperCase())
    if(c)return c
  }
}
// When a later operation restores an earlier file, its inode changes. Carry
// that identity forward only if the old inode also belonged to our history.
function rebind(records,c,from,to){
  const prior=latest(records,c.file)
  if(prior&&prior.next===from&&prior.after===c.before)prior.next=to
}

async function rollback(data,io,status){
  const {root,pending:p}=data
  const blocked=[],changed=[]
  for(const c of [...p.changes].reverse()){
    if(!Object.hasOwn(c,'next')||c.finished)continue
    try{
      await io.verify()
      await clearStage(root,c.file,c.temp,c.next,c.after)
      await clearStage(root,c.file,c.restoreTemp,c.restored,c.before)
      const {text,id}=await snapshot(root,c.file)
      // Absence alone cannot identify who deleted the file. Without a
      // completed unlink in the journal, leave that decision to the author.
      if(!c.done&&c.next===null&&text===null)conflict()
      if(text===c.before){
        if(c.restored===id)rebind(data.records,c,c.prior,id)
        c.finished=true
        continue
      }
      if(text!==c.after||id!==c.next)conflict()
      // Journal the restore too: a second interruption must not invalidate
      // previous backups or require replaying an already completed restore.
      await replace(root,c.file,c.after,c.before,{
        expected:id,
        async stage(next,nonce){c.restored=next;c.restoreTemp=nonce;await save(data,io);await io.verify()},
        published(){}
      },false)
      if((await snapshot(root,c.file)).id!==c.restored)conflict()
      rebind(data.records,c,c.prior,c.restored)
      c.finished=true
      changed.push(c.file)
    }catch{blocked.push(c.file)}
  }
  p.blocked=blocked
  if(!blocked.length)data.pending=null
  await save(data,io)
  return {groupId:p.groupId,status:blocked.length?'recovery-required':status,changed,blocked}
}

async function commit(data,p,io){
  const {root}=data
  data.pending=p
  await save(data,io)
  try{
    for(const [i,c] of p.changes.entries()){
      await io.verify()
      try{
        await replace(root,c.file,c.before,c.after,{
          expected:c.prior,
          async stage(next,nonce){
            c.next=next
            c.temp=nonce
            await save(data,io)
            if(p.direction==='apply'&&i===0)await io.verify(true)
            else await io.verify()
          },
          published(){c.done=true}
        },p.direction==='apply')
      }catch(error){
        // A failed exclusive link never confers ownership of the winner.
        if(!c.done)delete c.next
        throw error
      }
      delete c.temp
      await save(data,io)
      await io.checkpoint?.(i,c.file,p.direction)
    }
    await io.verify()
    for(const c of p.changes){
      const {text,id}=await snapshot(root,c.file)
      if(text!==c.after||id!==c.next)conflict()
    }
    const applying=p.direction==='apply'
    const records=applying?[p,...data.records]:structuredClone(data.records.filter(r=>r.undoId!==p.undoId))
    if(!applying){
      for(const c of p.changes)rebind(records,{file:c.file,before:c.after},c.original,c.next)
    }
    await save({...data,pending:null,records},io)
    return {groupId:p.groupId,status:applying?'applied':'undone',changed:files(p),blocked:[],
      ...(applying?{undoId:p.undoId}:{})}
  }catch{
    return rollback(data,io,'rolled-back')
  }
}

async function ready(identity,io){
  const data=await load(identity,io)
  if(data.pending)stale('有中断的实现组，请先恢复。')
  await io.verify()
  return data
}
export async function applyGroup(proposal,approval,io){
  const copy=structuredClone(proposal)
  const {scope,groupId,digest,changes}=copy
  if(!groupId||groupId!==scope.groupId||approval?.confirm!==true||approval.groupId!==groupId||
     digest!==approval.digest||digest!==proposalDigest(copy)||hash(copy.presetRevisions)!==hash(scope.presetRevisions)||
     !['passed','skipped'].includes(copy.compileStatus)||!Array.isArray(changes)||!changes.length)
    stale('实现组审批、摘要或编译状态无效。')
  const data=await ready(scope,io)
  const names=new Set()
  const batch=[]
  for(const {file,before,after} of changes){
    const key=implementationFile(file).toUpperCase()
    if(names.has(key)||!scope.approvedFiles.includes(file)||typeof after!=='string'||!after.trim()||
      after===before||after.includes('\0')||!after.isWellFormed())conflict()
    names.add(key)
    const {text,id}=await snapshot(scope.root,file)
    if(text!==before)conflict()
    batch.push({file,before,after,prior:id})
  }
  await io.verify(true)
  io.consume()
  const items=(scope.items??[]).map(({id,name,kind,files})=>({id,name,kind,files}))
  return commit(data,{direction:'apply',groupId,undoId:randomUUID(),changes:batch,blocked:[],time:Date.now(),items,
    ...(scope.fields?{fields:scope.fields}:{})},io)
}
export async function undoGroup(identity,undoId,io){
  const data=await ready(identity,io)
  const record=data.records.find(r=>r.undoId===undoId)
  if(!record)stale('未找到可撤销的实现组。')
  const changes=[]
  for(const c of [...record.changes].reverse()){
    const {text,id}=await snapshot(data.root,c.file)
    if(latest(data.records,c.file)!==c||text!==c.after||id!==c.next)conflict()
    changes.push({file:c.file,before:c.after,after:c.before,prior:id,original:c.prior})
  }
  return commit(data,{direction:'undo',groupId:record.groupId,undoId,changes,blocked:[]},io)
}
export async function recoverGroup(identity,io){
  const data=await load(identity,io)
  if(!data.pending)return {groupId:'',status:'recovered',changed:[],blocked:[]}
  await io.verify()
  return rollback(data,io,'recovered')
}
