import {randomUUID} from 'node:crypto'
import {parseDesignText} from '../../../design.js'
import {workspace,designDigest,extractable,fromRules,safeResult} from './shell/design-model.mjs'
import {reviewRows,resolveRow,resolvePending} from './shell/review-model.mjs'
import {readRecord} from './project-data.mjs'
import {hash,stale,revision,ledgerFor,reviewStore,readWorkspace,withWorkspaceLock} from './review-store.mjs'

const plain=value=>!!value&&typeof value==='object'&&!Array.isArray(value)
const nonEmpty=value=>typeof value==='string'&&!!value.trim()
const lower=value=>String(value||'').trim().toLowerCase()
const bucket=kind=>kind==='character'?'characters':kind
const reviewed=(ledger,batchId,id)=>ledger.processed.find(p=>p.batchId===batchId&&p.id===id)
function selection(w,docIds){
  if(!Array.isArray(docIds)||!docIds.length||new Set(docIds).size!==docIds.length)
    throw Error('请勾选有正文的设计文档。')
  const docs=extractable(w)
  return docIds.map(id=>{
    const d=docs.find(doc=>doc.id===id)
    if(!nonEmpty(id)||!d||w.docs.filter(doc=>doc.id===id).length!==1||d.referenceOnly||
       /^>\s*DOCX\/PDF (?:只登记为来源引用|stays as a source reference)/m.test(d.content))
      throw Error('勾选中有无效文档或仅来源引用，请重新选择。')
    return d
  })
}

function rules(docs){
  const items=[],warnings=[]
  for(const doc of docs){
    const parsed=parseDesignText(doc.content,{path:doc.title})
    items.push(...fromRules(doc,parsed.candidates))
    warnings.push(...parsed.warnings.map(w=>(doc.title||doc.id)+'：'+w))
  }
  if(new Set(items.map(i=>i.id)).size!==items.length)throw Error('提取编号重复，请分别核对文档。')
  return {items,warnings}
}
function checkAI(request,batch,w){
  if(!request||request.source!=='ai'||batch.designDigest!==request.designDigest||
     batch.items.some(item=>!request.docIds.includes(item.docId)))throw Error('AI 结果缺少提取请求或超出勾选来源，请重新提取。')
  selection(w,request.docIds)
}
async function listBatches(root,ledger){
  const history=await readRecord(root,'design','ai-history')
  const byId=new Map((history?.batches||[]).map(b=>[b.id,b]))
  return ledger.requests.flatMap(r=>{
    if(!r.batchId)return []
    const data=r.source==='rules'?r.parsed:byId.get(r.batchId)
    if(!data||hash(data)!==r.signature)return []
    if(r.source==='ai')safeResult(data)
    return [{id:r.batchId,seq:r.seq,createdAt:r.createdAt,source:r.source,requestId:r.requestId,
      designDigest:r.designDigest,docIds:r.docIds,items:data.items,
      warnings:r.parsed?.warnings||[],duplicateDocs:r.parsed?.duplicateDocs||[]}]
  }).reverse()
}
function summaries(batches,ledger){
  return batches.map(({id,seq,createdAt,source,docIds,items})=>({id,seq,createdAt,source,docIds,
    count:items.length,remaining:items.filter(i=>!reviewed(ledger,id,i.id)).length}))
}
function validateDecisions(decisions,preview){
  if(!Array.isArray(decisions)||!decisions.length||new Set(decisions.map(d=>d?.id)).size!==decisions.length)
    throw Error('请确认不重复的复核条目。')
  for(const d of decisions){
    const record=preview.entries.get(d?.id)
    if(!record||!plain(d)||Object.keys(d).some(k=>!['id','targetUid','mode','choices'].includes(k))||
       (d.targetUid!=null&&record.targetUid!==d.targetUid)||!['old','new','auto'].includes(d.mode??'auto')||
       (d.choices!==undefined&&(!plain(d.choices)||Object.entries(d.choices).some(([key,value])=>
         !record.keys.includes(key)||!['old','new'].includes(value)))))
      throw Error('复核决定无效。请仅选择该条目的已有属性。')
  }
}
// Use just the authoritative state, not generated UI IDs, for optimistic concurrency.
function signature(row,ctx){
  const uid=row.targetUid
  const existing=ctx.drafts[bucket(row.kind)]?.find(p=>p.uid===uid)
  return hash([row.status,row.designId,uid,row.className,existing,
    ctx.ledger.pending.find(p=>p.id===uid),ctx.ledger.bindings.find(b=>b.designId===row.designId),
    ctx.workspace.items.find(i=>i.id===row.designId),ctx.buffers.filter(b=>uid&&b.value?.uid===uid)])
}
function putPreset(drafts,kind,preset,uid,update){
  const list=drafts[bucket(kind)]
  const idx=list.findIndex(p=>p.uid===uid)
  if((idx!==-1)!==update||!nonEmpty(uid)||!preset?.className)stale('目标预设已改变。')
  const value={...preset,uid}
  if(update)list[idx]=value
  else list.push(value)
}
const ids=value=>Array.isArray(value)?value.filter(nonEmpty):[]
const relationKinds={mechanisms:'mechanism',rules:'monsterRule',appliesTo:'monster'}
function saveDesignItem(w,next,row,batch){
  const {item,designId}=row
  const existing=w.items.find(i=>i.id===designId)
  // Candidates may contain host-specific UIDs. Only project metadata and
  // confirmed stable relationships belong in the shared design index.
  const record={id:designId}
  for(const key of ['kind','name','docId','excerpt','line','status','subtype','generated','details','aliases','alias','className'])
    if(Object.hasOwn(item,key))record[key]=item[key]
  const refs={mechanisms:ids(item.mechanisms),rules:ids(item.rules)}
  if(item.kind==='monsterRule'){
    // The rule page prefers details.mechanismIds over mechanisms. Fold existing
    // confirmed references into the canonical field; never copy batch IDs there.
    const old=existing?.details
    const confirmed=(key,value)=>ids(value).filter(id=>w.items.some(i=>i.id===id&&i.kind===relationKinds[key]))
    const mechanisms=confirmed('mechanisms',old?.mechanismIds)
    if(mechanisms.length)record.mechanisms=[...new Set([...ids(existing?.mechanisms),...mechanisms])]
    const appliesTo=new Set(confirmed('appliesTo',old?.appliesTo))
    const targets=ids(item.details?.appliesTo)
    if(ids(old?.appliesTo).includes('all')||targets.includes('all'))appliesTo.add('all')
    const details={...old,...item.details}
    delete details.mechanismIds
    delete details.appliesTo
    if(appliesTo.size)details.appliesTo=[...appliesTo]
    record.details=details
    refs.mechanisms.push(...ids(item.details?.mechanismIds))
    refs.appliesTo=targets.filter(id=>id!=='all')
  }
  if(existing)Object.assign(existing,record)
  else w.items.push(record)
  for(const [key,values] of Object.entries(refs))for(const id of new Set(values)){
    next.links.push({batchId:batch.id,from:designId,key,id})
  }
}
function connect(w,next,batch){
  next.links=next.links.filter(link=>{
    // A newer decision on either end supersedes unresolved links. Never
    // revive an earlier suggestion when its target is imported later.
    const owner=next.bindings.find(b=>b.designId===link.from)
    if(!owner||next.requests.find(r=>r.seq===owner.seq)?.batchId!==link.batchId)return false
    if(link.batchId!==batch.id)return true
    const target=reviewed(next,batch.id,link.id)
    if(target&&next.bindings.find(b=>b.designId===target.designId)?.seq!==batch.seq)return false
    const source=w.items.find(i=>i.id===link.from)
    if(!source||!target||target.designId===source.id||!Object.hasOwn(relationKinds,link.key)||
       !w.items.some(i=>i.id===target.designId&&i.kind===relationKinds[link.key]))return true
    const dest=link.key==='appliesTo'?source.details:source
    if(!plain(dest)||link.key==='appliesTo'&&source.kind!=='monsterRule')return true
    dest[link.key]=[...new Set([...ids(dest[link.key]),target.designId])]
    return false
  })
}
function accept(ctx,next,drafts,w,row,decision,result){
  const {id,kind,designId,item,name}=row
  const {action,preset,values,missing}=result
  const prior=next.bindings.find(b=>b.designId===designId)
  const uid=row.targetUid||prior?.uid||(action==='design'?null:randomUUID())
  const pending=next.pending.find(p=>p.id===uid)
  if(action==='pending'){
    const data={id:uid,kind,name,designId,revision:(pending?.revision||0)+1,values,preset:{...preset,uid},missing,item}
    if(pending)Object.assign(pending,data)
    else next.pending.push(data)
  }else if(action==='update'||action==='create'){
    if(pending||missing.length)throw Error('待补全内容只能在内容页保存。')
    putPreset(drafts,kind,preset,uid,action==='update')
  }
  const base={...prior?.base}
  for(const field of row.fields)if(field.provided)base[field.key]=field.incoming
  const binding={designId,kind,uid,className:preset?.className||row.className||prior?.className,name,
    docId:item.docId,base,choices:decision,seq:ctx.batch.seq}
  if(prior)Object.assign(prior,binding)
  else next.bindings.push(binding)
  next.processed.push({id,designId,batchId:ctx.batch.id,action})
  if(action!=='keep'||!w.items.some(i=>i.id===designId))saveDesignItem(w,next,row,ctx.batch)
  return {id,kind,name,designId,action,uid,pendingId:action==='pending'||pending?uid:null,
    reason:action==='pending'&&!missing.length?'信息已齐，请到内容页补全并保存。':result.reason}
}
function applyDecisions(ctx,decisions,preview){
  const {batch,ledger}=ctx
  const next=structuredClone(ledger),drafts=structuredClone(ctx.drafts),design=structuredClone(ctx.workspace)
  const rows=new Map(reviewRows(ctx).map(row=>[row.id,row]))
  const results=[],used=new Set()
  for(const d of decisions){
    const row=rows.get(d.id)
    const rejected={id:d.id,kind:row?.kind,name:row?.name,action:'skip'}
    if(!row||signature(row,ctx)!==preview.entries.get(d.id).signature||
       reviewed(next,batch.id,d.id)||ledger.bindings.some(b=>b.seq>batch.seq&&
         (b.designId===row.designId||b.uid&&b.uid===row.targetUid||b.kind===row.kind&&b.className&&lower(b.className)===lower(row.className)))){
      results.push({...rejected,reason:'目标或复核版本已变化，请刷新后重新对比。'})
      continue
    }
    const result=resolveRow(row,d)
    const keys=[row.designId,row.targetUid,row.className&&row.kind+':'+lower(row.className)].filter(Boolean)
    if(result.action==='skip'||result.conflicts.length||row.status==='blocked'||row.status==='finished'||!row.designId||keys.some(k=>used.has(k))){
      results.push({...rejected,reason:result.reason||row.reason||'请确认冲突或重复目标。'})
      continue
    }
    for(const k of keys)used.add(k)
    results.push(accept(ctx,next,drafts,design,row,d,result))
  }
  if(results.some(r=>r.action!=='skip'))connect(design,next,batch)
  for(const result of results)if(next.links.some(l=>l.batchId===batch.id&&l.from===result.designId))
    result.reason=[result.reason,'存在待关联条目'].filter(Boolean).join('；')
  next.history.unshift({batchId:batch.id,createdAt:new Date().toISOString(),results})
  return {drafts,design,next}
}

function progress(ledger,args){
  const entry=ledger.pending.find(p=>p.id===args.pendingId)
  if(!entry||entry.revision!==args.revision)stale('待补全内容已变化，请重新打开。')
  const patch=args.patch??{}
  if(!plain(patch)||Buffer.byteLength(JSON.stringify(patch))>512*1024)throw Error('补填内容或长度无效。')
  const {values,preset,missing}=resolvePending(entry,patch)
  Object.assign(entry,{values,preset:{...preset,uid:entry.id},missing,revision:entry.revision+1})
  return entry
}
function complete(ctx,args){
  const next=structuredClone(ctx.ledger)
  const entry=progress(next,args)
  const {kind,preset,id:uid,designId}=entry
  const binding=next.bindings.find(b=>b.designId===designId)
  if(!binding||binding.uid!==uid||binding.kind!==kind)stale('待补全记录与目标不一致。')
  if(entry.missing.length)throw Error('请先补全：'+entry.missing.join('、'))
  const clash=p=>lower(p?.className)===lower(preset.className)
  if(!/^[A-Za-z_]\w*$/.test(preset.className)||
     ['characters','cards','relics','potions','powers','events','enchantments'].some(key=>ctx.drafts[key].some(clash))||
     clash(ctx.drafts.character)||ctx.scan.items.some(clash)||
     next.pending.some(p=>p.id!==uid&&clash(p.preset))||
     ctx.buffers.some(b=>b.value?.uid===uid||clash(b.value)))stale('类名已占用或存在未保存编辑，请重新核对。')
  const drafts=structuredClone(ctx.drafts)
  putPreset(drafts,kind,preset,uid,false)
  binding.className=preset.className
  next.pending=next.pending.filter(p=>p.id!==uid)
  const origin=next.requests.find(r=>r.seq===binding.seq)
  next.history.unshift({batchId:origin?.batchId,createdAt:new Date().toISOString(),
    results:[{id:entry.item.id,kind,name:entry.name,uid,designId,action:'create',reason:'已补全并保存'}]})
  return {drafts,next,design:ctx.workspace,uid}
}

export function createReviews({local,engine,checkpoint,invoke,buffers}){
  const store=local.review
  const {commit,finish,readDrafts}=reviewStore({local,engine,checkpoint,invoke,buffers})
  const previews=new Map()
  async function unlocked(root){
    const ledger=await ledgerFor(store,root)
    if(ledger.journal)stale('上次导入中断，请先到提取复核页恢复。')
    return ledger
  }
  async function receive(root,args,receiveAI){
    const {batch}=args
    if(!batch?.items?.length)return receiveAI(root,args)
    safeResult(batch)
    async function checkAndReceive(){
      const ledger=await unlocked(root)
      const w=workspace(await readWorkspace(root))
      if(!batch.requestId&&batch.items.every(i=>i.files?.length&&w.items.some(old=>
        old.id===i.id&&old.docId===i.docId&&old.kind===i.kind&&old.name===i.name)))
        return receiveAI(root,args) // legacy file suggestions; never eligible for apply
      const request=ledger.requests.find(r=>r.requestId===batch.requestId)
      checkAI(request,batch,w)
      if(request.batchId||ledger.requests.some(r=>r.batchId===batch.id))stale('该提取请求已收到结果，请重新发起。')
      const reply=await receiveAI(root,args)
      if(args.write){
        const saved=(await readRecord(root,'design','ai-history')).batches[0]
        request.batchId=batch.id
        request.signature=hash(saved)
        await store.save(root,ledger)
      }
      return reply
    }
    return args.write?withWorkspaceLock(root,checkAndReceive):checkAndReceive()
  }

  async function run(current,args){
    const {root}=current
    const {action}=args
    const ledger=await ledgerFor(store,root)
    const value=await readWorkspace(root)
    const w=workspace(value,current.drafts.design)
    if(action==='review-state')return {
      pending:ledger.pending,history:ledger.history,batches:summaries(await listBatches(root,ledger),ledger),
      revision:revision(root,value),recovery:!!ledger.journal
    }
    if(['review-complete','review-apply','review-recover'].includes(action)&&args.confirm!==true)
      throw Error('请先确认本次操作。')
    if(action==='review-recover')return finish(current,ledger)
    if(ledger.journal)stale('请先恢复上次中断的导入。')
    if(action==='review-progress'){
      const entry=progress(ledger,args)
      await store.save(root,ledger)
      return {entry}
    }
    if(!value)throw Error('请先保存设计文档再提取。')
    if(new Set(w.items.map(i=>i.id)).size!==w.items.length)throw Error('设计记录编号重复，请先核对。')
    let batchId=args.batchId
    if(action==='review-request'||action==='review-inspect'&&!batchId){
      const docs=selection(w,args.docIds)
      const request={requestId:randomUUID(),docIds:args.docIds,designDigest:await designDigest(w),seq:++ledger.seq,
        source:action==='review-request'?'ai':'rules',createdAt:new Date().toISOString()}
      if(request.source==='rules'){
        request.batchId=batchId='rules-'+request.requestId
        request.parsed=rules(docs)
        request.signature=hash(request.parsed)
      }
      ledger.requests.push(request)
      await store.save(root,ledger)
      if(action==='review-request')return request
    }
    let preview
    if(action==='review-apply'){
      preview=previews.get(args.token)
      if(!preview||preview.root!==root||preview.modId!==current.project.modId)stale('复核已过期，请刷新本批。')
      validateDecisions(args.decisions,preview)
      batchId=preview.batchId
    }
    const fresh=await invoke('scan',{projectRoot:root})
    if(root!==fresh.root||fresh.project.modId!==current.project.modId)stale('工程身份已变更，请重新打开。')
    await readDrafts(fresh)
    const ctx={...fresh,workspace:w,ledger,buffers:await buffers.read(root),scan:{...fresh.scan,manifest:fresh.manifest}}
    if(action==='review-complete')return commit(ctx,ledger,complete(ctx,args))
    const batch=(await listBatches(root,ledger)).find(b=>b.id===batchId)
    if(!batch||batch.designDigest!==await designDigest(w))stale('设计文档或批次已改变，请重新提取。')
    selection(w,batch.docIds)
    ctx.batch=batch
    if(action==='review-inspect'){
      ctx.targets=args.targets??{}
      ctx.sources=args.sources??[]
      if(!Array.isArray(ctx.sources)||ctx.sources.some(id=>!batch.items.some(i=>i.id===id)))
        throw Error('来源选择无效。')
      if(!plain(ctx.targets)||Object.entries(ctx.targets).some(([id,uid])=>!nonEmpty(uid)||!batch.items.some(i=>i.id===id)))
        throw Error('目标选择无效。')
      const rows=reviewRows(ctx)
      const token=randomUUID()
      if(previews.size>=100)previews.delete(previews.keys().next().value)
      previews.set(token,{root,modId:ctx.project.modId,batchId,targets:structuredClone(ctx.targets),sources:[...ctx.sources],
        entries:new Map(rows.map(row=>[row.id,{signature:signature(row,ctx),keys:row.fields.map(f=>f.key),targetUid:row.targetUid}]))})
      return {batch,token,rows,history:ledger.history}
    }
    if(action!=='review-apply')throw Error('未知复核操作。')
    ctx.targets=preview.targets
    ctx.sources=preview.sources
    const change=applyDecisions(ctx,args.decisions,preview)
    previews.delete(args.token)
    return commit(ctx,ledger,change)
  }
  return {
    unlocked,receive,reset:()=>previews.clear(),
    async checkSave(current,args){
      const ledger=await unlocked(current.root)
      if(ledger.epoch&&args.reviewEpoch!==ledger.epoch)stale('其他窗口已经导入了内容，请保留手动修改并刷新后再保存。')
      if(ledger.epoch)await readDrafts(current)
    },
    run:(current,args)=>args.action==='review-state'||args.action==='review-inspect'&&args.batchId
      ?run(current,args):withWorkspaceLock(current.root,()=>run(current,args))
  }
}
