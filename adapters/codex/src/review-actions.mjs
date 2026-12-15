import {randomUUID} from 'node:crypto'
import {writtenFields} from './proposal-transaction.mjs'
import {backgroundRecognition} from './background-recognition.mjs'
import {recognitionIndex} from './recognition-cache.mjs'
import {parseDesignText} from '../../../design.js'
import {instantItems} from './shell/instant-items.mjs'
import {workspace,designDigest,assertCurrent,selectedDesignDocs,fromRules,safeResult} from './shell/design-model.mjs'
import {reviewRows,resolveRow,resolvePending} from './shell/review-model.mjs'
import {inspectCode} from './field-sources.mjs'
import {readRecord} from './project-data.mjs'
import {hash,stale,revision,ledgerFor,reviewStore,readWorkspace,withWorkspaceLock} from './review-store.mjs'
import {rememberReviewUndo,undoPreview,applyReviewUndo} from './review-undo.mjs'

const plain=value=>!!value&&typeof value==='object'&&!Array.isArray(value)
const nonEmpty=value=>typeof value==='string'&&!!value.trim()
const lower=value=>String(value||'').trim().toLowerCase()
const bucket=kind=>kind==='character'?'characters':kind
const reviewed=(ledger,batchId,id)=>ledger.processed.find(p=>p.batchId===batchId&&(p.id===id||p.mergedIds?.includes(id)))
const scopeOf=r=>['ai','local','model'].includes(r.source)&&r.scope==='selected'?{scope:'selected'}:{}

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
  if(!request||request.source!=='ai'||batch.requestId!==request.requestId||batch.designDigest!==request.designDigest||
     batch.purpose==='association'||batch.flow||batch.dataflow||batch.hierarchy||batch.analysis||
     batch.items.some(item=>!request.docIds.includes(item.docId)))throw Error('AI 结果缺少提取请求或超出勾选来源，请重新提取。')
  selectedDesignDocs(w,request.docIds)
}
async function recognition(root,ledger,{requestId,docId}){
  if(requestId!==undefined&&!nonEmpty(requestId))throw Error('提取请求编号无效。')
  if(requestId===undefined&&docId!==undefined&&!nonEmpty(docId))throw Error('设计文档编号无效。')
  // Requests are appended in sequence order. A late reply to an older
  // extraction must never displace the newest completed request on reopen.
  const r=ledger.requests.findLast(x=>x.source==='ai'&&(requestId!==undefined
    ?x.requestId===requestId:x.batchId&&(docId===undefined||x.docIds.includes(docId))))
  if(!r)return requestId===undefined?{status:'empty'}:{status:'stale',requestId}
  const invalid={status:'stale',requestId:r.requestId}
  if(ledger.journal)return invalid
  const newer=ledger.requests.some(x=>x.source==='ai'&&x.seq>r.seq)?{superseded:true}:{}
  if(!r.batchId)return {status:'waiting',requestId:r.requestId,...newer}

  const history=await readRecord(root,'design','ai-history')
  const matches=Array.isArray(history?.batches)?history.batches.filter(b=>b?.id===r.batchId):[]
  const [data]=matches
  if(matches.length!==1||!Array.isArray(data.items)||hash(data)!==r.signature)return invalid
  const value=await readWorkspace(root)
  if(!value)return invalid
  try{
    const w=workspace(value)
    checkAI(r,safeResult(data),w)
    await assertCurrent(w,r)
  }catch{return invalid}
  const processed=new Set(ledger.processed.filter(p=>p.batchId===r.batchId).map(p=>p.id))
  const items=data.items.map(({id,docId,name,kind,line,excerpt,status,alias,aliases})=>({
    id,docId,name,kind,line,excerpt,status,processed:processed.has(id),
    ...(nonEmpty(alias)?{alias}:{}),...(Array.isArray(aliases)?{aliases:aliases.filter(nonEmpty)}:{})
  }))
  const batch={id:r.batchId,requestId:r.requestId,seq:r.seq,createdAt:r.createdAt,
    ...scopeOf(r),docIds:r.docIds,designDigest:r.designDigest,items,remaining:items.filter(i=>!i.processed).length}
  return {status:'ready',requestId:r.requestId,batch,...newer}
}
// Material already accepted into the shared design file is also reviewable
// from either host. Never import a proposal or its private service history here.
function bridgeBatches(w,ledger){
  const groups=new Map()
  for(const item of w.items){
    const key=item.aiTaskId
    if(!/^[a-f0-9-]{36}$/.test(key)||!item.id.startsWith('bridge-'+key))continue
    if(!groups.has(key))groups.set(key,[])
    groups.get(key).push(item)
  }
  const batches=[]
  for(const [key,items] of groups){
    const docIds=[...new Set(items.map(i=>i.docId))]
    if(docIds.length!==1)continue
    let docs
    try{docs=selectedDesignDocs(w,docIds)}catch{continue}
    const designDigest=hash(docs.map(({id,title,content,status})=>[id,title,content,status]))
    const id='bridge-'+key
    batches.push({id,requestId:id,docIds,source:'bridge',scope:'selected',designDigest,items,
      createdAt:items[0].bridgeCreatedAt,seq:ledger.seq+1})
  }
  return batches.reverse()
}
async function listBatches(root,ledger,modId,index,w){
  const history=await readRecord(root,'design','ai-history')
  const byId=new Map((history?.batches||[]).map(b=>[b.id,b]))
  return bridgeBatches(w,ledger).concat(ledger.requests.flatMap(r=>{
    if(!r.batchId||r.source==='model'&&r.modId!==modId)return []
    if(r.source==='model'&&r.inputs){
      const view=index.view(r)
      if(!view?.items.length)return []
      return [{id:r.batchId,seq:r.seq,createdAt:r.createdAt,source:r.source,requestId:r.requestId,
        ...scopeOf(r),...view}]
    }
    const data=['rules','local','model'].includes(r.source)?r.parsed:byId.get(r.batchId)
    if(!data||hash(data)!==r.signature||r.source==='model'&&!data.items?.length)return []
    if(r.source==='ai')safeResult(data)
    return [{id:r.batchId,seq:r.seq,createdAt:r.createdAt,source:r.source,requestId:r.requestId,
      ...scopeOf(r),designDigest:r.designDigest,docIds:r.docIds,items:data.items,
      ...(r.source==='model'?{historyOnly:true}:{}),
      warnings:r.parsed?.warnings||[],duplicateDocs:r.parsed?.duplicateDocs||[]}]
  }).reverse())
}
function summaries(batches,ledger){
  return batches.map(({id,seq,createdAt,source,docIds,items,origins,historyOnly})=>({id,seq,createdAt,source,docIds,
    ...(historyOnly?{historyOnly}:{}),count:items.length,
    remaining:items.filter(i=>!(source==='bridge'&&i.bridgeImported)&&!reviewed(ledger,origins?.[i.id]?.batchId||id,i.id)).length}))
}
// A page is a projection of the signed request, never another ledger entry.
// Derive it again for every inspection and apply, including after a restart.
function reviewPages(index,ledger){
  const requests=new Map(ledger.requests.map(r=>[r.requestId,r]))
  const pages=[],outlines=[]
  for(const outline of index.outlines){
    const req=requests.get(outline.requestId),[docId]=outline.docIds
    const view=index.pageView(req,docId)
    if(!view?.items.length||view.historyOnly)continue
    const separate=req.view.refs.length>1
    const reviewId=separate?'page-'+hash([req.batchId,docId]):req.batchId
    const remaining=view.items.filter(i=>!reviewed(ledger,view.origins[i.id].batchId,i.id)).length
    outlines.push({...outline,reviewId,remaining})
    if(separate)pages.push({id:reviewId,pageOnly:true,seq:req.seq,createdAt:req.createdAt,source:req.source,
      requestId:req.requestId,...scopeOf(req),...view})
  }
  return {pages,outlines}
}
// Historical and single-page entry points must enforce the same source
// decisions as a newer batch that reused these exact signed pages.
function comparisonBatch(index,batch){
  if(batch.source!=='model'||batch.historyOnly)return batch
  const peers=index.comparisonPages(batch.docIds)
  if(!peers.length)return batch
  const items=[...batch.items],origins={...batch.origins},docIds=[...batch.docIds]
  for(const view of peers){
    items.push(...view.items)
    Object.assign(origins,view.origins)
    docIds.push(...view.docIds)
  }
  if(new Set(items.map(i=>i.id)).size!==items.length)stale('识别条目编号重复，请重新识别。')
  return {...batch,items,origins,docIds}
}
// Scan values may contain parser defaults. Only offer a code choice after
// validating the corresponding literal, both on preview and on confirmation.
async function reviewCode(ctx,targets){
  const out=new Map(),uids=new Set(Object.values(targets))
  const key=({docId,kind,name})=>JSON.stringify([docId,kind,name])
  const expected=new Set(ctx.batch.items.map(key))
  for(const binding of ctx.ledger.bindings)if(expected.has(key(binding)))uids.add(binding.uid)
  if(!uids.size)return out
  const classes=Map.groupBy(ctx.scan.items,item=>lower(item.className))
  for(const kind of new Set(ctx.batch.items.map(item=>item.kind))){
    const list=ctx.drafts[bucket(kind)]
    if(!Array.isArray(list))continue
    for(const preset of list){
      const files=classes.get(lower(preset.className))
      if(!preset.uid||!uids.has(preset.uid)||!files)continue
      const disk=await inspectCode(ctx,kind,preset)
      const digest=hash(files.map(item=>[item.file,item.sourceDigest]))
      out.set(preset.uid,{...disk,digest})
    }
  }
  return out
}
function visibleRows(ctx){
  const rows=reviewRows({...ctx,batch:ctx.comparison})
  if(ctx.batch===ctx.comparison)return rows
  const selected=new Set(ctx.batch.docIds)
  return rows.filter(row=>selected.has(row.item.docId))
}
function validateDecisions(decisions,preview){
  if(!Array.isArray(decisions)||!decisions.length||new Set(decisions.map(d=>d?.id)).size!==decisions.length)
    throw Error('请确认不重复的复核条目。')
  for(const d of decisions){
    const record=preview.entries.get(d?.id)
    if(!record||!plain(d)||Object.keys(d).some(k=>!['id','targetUid','mode','choices','ancient','poolConfirmed'].includes(k))||
       (Object.hasOwn(d,'poolConfirmed')&&(!record.poolCandidate||d.poolConfirmed!==true))||
       (Object.hasOwn(d,'ancient')&&(!record.upgradeKey||d.ancient!==true))||
       (d.targetUid!=null&&record.targetUid!==d.targetUid)||!['old','new','auto'].includes(d.mode??'auto')||
       (d.choices!==undefined&&(!plain(d.choices)||Object.entries(d.choices).some(([key,value])=>
         !record.keys.includes(key)||!['old','new'].includes(value)&&!(value==='code'&&record.codeKeys.includes(key))))))
      throw Error('复核决定无效。请仅选择该条目的已有属性。')
  }
}
// Use just the authoritative state, not generated UI IDs, for optimistic concurrency.
function signature(row,ctx){
  const uid=row.targetUid
  const existing=ctx.drafts[bucket(row.kind)]?.find(p=>p.uid===uid)
  return hash([ctx.batch.origins?.[row.id],ctx.batch.source==='bridge'&&ctx.batch.designDigest,ctx.batch.source==='model'&&[row.item,row.sources,row.sourceId],row.status,row.designId,uid,row.className,existing,
    row.codeSource,row.relations,row.upgradeKey,row.mergedIds,row.poolCandidate,row.poolKey,row.fields.map(f=>[f.key,f.base,f.code,f.uncertain,f.defaultChoice]),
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
function saveInsights(w,existing,item,batch){
  if(batch.source!=='model'||item.modelEvidence?.insightVersion!==1||!item.insights?.length)return
  // The whole document can contribute to one interpretation. Freeze only
  // the cited physical lines, never an entire unrelated range of text.
  const [doc,...others]=w.docs.filter(d=>d.id===item.docId)
  if(!doc||others.length)stale()
  const lines=doc.content.split(/\r?\n/)
  const cited=new Set(item.insights.flatMap(x=>x.lines))
  const sources=[...cited].sort((a,b)=>a-b).map(line=>({line,text:lines[line-1]}))
  if(!sources.length||sources.some(s=>!s.text?.trim()))stale('设计结论的引用已失效，请重新核对。')
  existing.insights=structuredClone(item.insights)
  existing.insightSources=sources
}
function saveBehaviors(w,existing,item,batch){
  saveInsights(w,existing,item,batch)
  if(batch.source==='model'&&item.modelEvidence&&Array.isArray(item.behaviors)){
    existing.behaviors=structuredClone(item.behaviors)
    if(item.kind==='events'&&item.modelEvidence.linkedEvent&&Array.isArray(item.behaviorSegments))
      existing.behaviorSegments=structuredClone(item.behaviorSegments)
    else delete existing.behaviorSegments
    return
  }
  // Quick recognition omits behavior evidence. Preserve the checked deep
  // result while its original lines, including later event stages, still match.
  const lines=existing.behaviorSegments&&w.docs.find(d=>d.id===item.docId)?.content.split(/\r?\n/)
  if(existing.excerpt!==item.excerpt||existing.line!==item.line||
    lines&&(!Array.isArray(existing.behaviorSegments)||existing.behaviorSegments.some(s=>lines[s?.line-1]!==s?.text))){
    delete existing.behaviors
    delete existing.behaviorSegments
  }
  if(existing.insights?.length&&!existing.behaviors)existing.behaviors=[]
}
function saveDesignItem(w,next,row,batch){
  const {item,designId}=row
  const existing=w.items.find(i=>i.id===designId)
  // Candidates may contain host-specific UIDs. Only project metadata and
  // confirmed stable relationships belong in the shared design index.
  const record={id:designId}
  if(row.relations)record.recognitionRelations=structuredClone(row.relations)
  else if(existing&&batch.source==='model')delete existing.recognitionRelations
  saveBehaviors(w,existing||record,item,batch)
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
  if(Object.hasOwn(result,'relations'))row={...row,relations:result.relations}
  const prior=next.bindings.find(b=>b.designId===designId)
  const origin=ctx.batch.origins?.[id]
  const processed={id,designId,batchId:origin?.batchId||ctx.batch.id,action}
  if(row.mergedIds?.length){
    for(const merged of row.mergedIds){
      const peer=ctx.batch.items.find(x=>x.id===merged)
      if(!peer||peer.docId!==item.docId||peer.kind!==kind||peer.name!==name||
        (ctx.batch.origins?.[merged]?.batchId||ctx.batch.id)!==processed.batchId||reviewed(next,processed.batchId,merged))
        stale('起始牌来源已变化，请重新核对。')
    }
    processed.mergedIds=[...row.mergedIds]
  }
  if(action==='evidence'){
    const existing=w.items.find(i=>i.id===designId)
    if(!existing||!prior||ctx.batch.source!=='model'||!Array.isArray(item.behaviors)&&item.modelEvidence?.version!==2)stale()
    saveBehaviors(w,existing,item,ctx.batch)
    if(row.relations)existing.recognitionRelations=structuredClone(row.relations)
    else if(item.modelEvidence?.version===2)delete existing.recognitionRelations
    Object.assign(existing,{line:item.line,excerpt:item.excerpt})
    // Preserve the original binding sequence for pending completion and
    // deferred links. This separate review has its own undoable generation.
    next.processed.push({...processed,seq:origin?.seq??ctx.batch.seq})
    // No preset UID belongs to this change. Otherwise a later completion
    // would be merged into this undo record instead of the original import.
    return {id,kind,name,designId,action,uid:null,pendingId:row.pendingId??null,
      ...(origin?{origin}:{}),reason:result.reason}
  }
  const uid=row.targetUid||prior?.uid||(action==='design'?null:randomUUID())
  const pending=next.pending.find(p=>p.id===uid)
  if(action==='pending'){
    const data={id:uid,kind,name,designId,revision:(pending?.revision||0)+1,values,preset:{...preset,uid},missing,item}
    if(row.relations)data.recognitionRelations=structuredClone(row.relations)
    else if(pending)delete pending.recognitionRelations
    if(pending)Object.assign(pending,data)
    else next.pending.push(data)
  }else if(action==='update'||action==='create'){
    if(missing.length)stale('预设仍缺少必填项，请重新核对。')
    if(pending){
      if(action!=='create'||!row.directPreset||!row.pending||row.pendingId!==uid||
         pending.designId!==designId||pending.kind!==kind||prior?.uid!==uid)stale('待补全记录与原绑定不一致。')
      next.pending=next.pending.filter(p=>p.id!==uid)
    }
    putPreset(drafts,kind,preset,uid,action==='update')
  }
  const base={...prior?.base},providedKeys=[],observations={}
  for(const field of row.fields)if(field.provided){
    base[field.key]=field.incoming
    providedKeys.push(field.key)
    const selected=action==='keep'?field.current:values[field.key]
    if(Number.isSafeInteger(selected)&&Number.isSafeInteger(field.incoming)){
      observations[field.key]={value:selected,doc:field.incoming,code:field.code,file:row.codeSource?.file}
    }
  }
  const binding={designId,kind,uid,className:action==='design'&&row.poolCandidate?'':preset?.className||row.className||prior?.className,name,
    docId:item.docId,base,providedKeys,observations,choices:decision,seq:origin?.seq??ctx.batch.seq}
  if(prior)Object.assign(prior,binding)
  else next.bindings.push(binding)
  next.processed.push(processed)
  const existing=w.items.find(i=>i.id===designId)
  if(action!=='keep'||!existing)saveDesignItem(w,next,row,ctx.batch)
  else{
    // Adopt the reviewed source location without importing new gameplay or
    // relationships into an item whose saved form was explicitly retained.
    saveBehaviors(w,existing,item,{source:'local'})
    Object.assign(existing,{excerpt:item.excerpt,line:item.line})
  }
  return {id,kind,name,designId,action,uid,...(origin?{origin}:{}),pendingId:action==='pending'||pending&&action!=='create'?uid:null,
    reason:action==='create'?'已保存到内容页。':result.reason}
}
function applyDecisions(ctx,decisions,preview){
  const {batch,ledger}=ctx
  const next=structuredClone(ledger),drafts=structuredClone(ctx.drafts),design=structuredClone(ctx.workspace)
  const rows=new Map(visibleRows(ctx).map(row=>[row.id,row]))
  const results=[],used=new Set()
  const upgrades=new Map()
  for(const d of decisions){
    const row=rows.get(d.id)
    const origin=batch.origins?.[d.id]
    const rejected={id:d.id,kind:row?.kind,name:row?.name,action:'skip'}
    if(!row||signature(row,ctx)!==preview.entries.get(d.id).signature||
       reviewed(next,origin?.batchId||batch.id,d.id)||ledger.bindings.some(b=>b.seq>(origin?.seq??batch.seq)&&
         (b.designId===row.designId||b.uid&&b.uid===row.targetUid||b.kind===row.kind&&b.className&&lower(b.className)===lower(row.className)))){
      results.push({...rejected,reason:'目标或复核版本已变化，请刷新后重新对比。'})
      continue
    }
    if(row.upgradeKey){
      if(upgrades.has(row.upgradeKey)&&upgrades.get(row.upgradeKey)!==!!d.ancient)
        stale('同一对遗物的升级途径不一致，请重新核对。')
      upgrades.set(row.upgradeKey,!!d.ancient)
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
  if(batch.source==='bridge'){
    if(results.some(r=>r.action==='skip'))stale('协作条目已变化，请重新复核。')
    next.seq++
    for(const result of results){
      const item=design.items.find(i=>i.id===result.designId)
      if(!item||item.bridgeImported||item.id!==result.id)stale('协作条目已处理，请刷新。')
      item.bridgeImported=randomUUID()
    }
  }
  if(batch.source==='model'&&results.some(r=>r.action==='skip'))
    stale('所选来源或目标发生变化，本次均未写入，请刷新后重新复核。')
  if(results.some(r=>r.action!=='skip'&&r.action!=='evidence'))connect(design,next,batch)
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
  if(Object.hasOwn(patch,'className')){
    const links=ledger.bindings.filter(b=>b.designId===entry.designId)
    const [link]=links
    if(links.length===1&&link.uid===entry.id&&link.kind===entry.kind&&link.name===entry.name&&
      link.docId===entry.item?.docId&&(!link.className||link.className===entry.values.className&&link.className===entry.preset.className))
      link.className=values.className
  }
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

export function createReviews({local,engine,checkpoint,invoke,buffers,aiRunner,chatRunner,recognitionCli,receiptRunner,desktopTasks,exportText,serial,verifyProject}){
  const store=local.review
  const ai=backgroundRecognition({store,unlocked,aiRunner,chatRunner,recognitionCli,receiptRunner,desktopTasks,exportText,serial,verifyProject})
  const {commit,finish,readDrafts}=reviewStore({local,engine,checkpoint,invoke,buffers})
  const previews=new Map()
  const undoPlans=new Map()
  async function unlocked(root){
    const ledger=await ledgerFor(store,root)
    if(ledger.journal)stale('上次导入中断，请先到提取复核页恢复。')
    return ledger
  }
  async function receive(root,args,receiveAI){
    const {batch}=args
    // Only a request-bound, explicit items array can report "nothing found".
    // Legacy empty history and unrelated tools never complete an extraction.
    const empty=batch?.requestId&&Array.isArray(batch.items)&&!batch.items.length
    async function checkAndReceive(){
      // All handbacks append to the same file, including graphs and issues.
      if(!batch?.items?.length&&!empty)return receiveAI(root,args)
      safeResult(batch)
      const ledger=await unlocked(root)
      const w=workspace(await readWorkspace(root))
      if(!batch.requestId&&batch.items.every(i=>i.files?.length&&w.items.some(old=>
        old.id===i.id&&old.docId===i.docId&&old.kind===i.kind&&old.name===i.name)))
        return receiveAI(root,args) // legacy file suggestions; never eligible for apply
      const request=ledger.requests.find(r=>r.requestId===batch.requestId)
      checkAI(request,batch,w)
      if(request.batchId||ledger.requests.some(r=>r.batchId===batch.id))stale('该提取请求已收到结果，请重新发起。')
      const reply=await receiveAI(root,args,request)
      if(args.write){
        const saved=(await readRecord(root,'design','ai-history')).batches.find(b=>b.id===batch.id)
        if(!saved||saved.requestId!==request.requestId)stale('提取结果未能核实，请检查批次记录。')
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
    if(action==='review-ai-read')return ai.read(current,args)
    if(action==='review-ai-cancel')return ai.cancel(current,args)
    if(action==='review-ai-pause'||action==='review-ai-resume')return ai.control(current,args)
    const ledger=await ledgerFor(store,root)
    if(action==='review-recognition')return recognition(root,ledger,args)
    const value=await readWorkspace(root)
    const w=workspace(value,current.drafts.design)
    if(action==='review-state'){
      const index=recognitionIndex(ledger,current.project.modId,w)
      const batches=await listBatches(root,ledger,current.project.modId,index,w)
      const {pages,outlines}=ledger.journal?{pages:[],outlines:[]}:reviewPages(index,ledger)
      return {pending:ledger.pending,history:ledger.history,batches:summaries(batches,ledger),
        outlines,pageBatches:summaries(pages,ledger),recognitionStates:ledger.journal?[]:index.recognitionStates,
        revision:revision(root,value),recovery:!!ledger.journal}
    }
    if(['review-complete','review-apply','review-recover','review-undo-apply'].includes(action)&&args.confirm!==true)
      throw Error('请先确认本次操作。')
    if(action==='review-recover')return finish(current,ledger)
    if(ledger.journal)stale('请先恢复上次中断的导入。')
    if(action==='review-undo-plan'||action==='review-undo-apply'){
      if(args.modId!==undefined&&args.modId!==current.project.modId)stale('工程身份已变化，请重新打开。')
      if(!value)stale('未找到原设计文档。')
      const fresh=await invoke('scan',{projectRoot:root})
      if(fresh.root!==root||fresh.project.modId!==current.project.modId)stale('工程已变化，未撤回。')
      await readDrafts(fresh)
      const ctx={...fresh,workspace:w,ledger,buffers:await buffers.read(root),scan:{...fresh.scan,manifest:fresh.manifest}}
      if(action==='review-undo-plan'){
        const {projection,...preview}=undoPreview(ctx,args),token=randomUUID()
        if(undoPlans.size>=100)undoPlans.delete(undoPlans.keys().next().value)
        undoPlans.set(token,{...preview,ids:structuredClone(args.ids),root,modId:current.project.modId,expires:Date.now()+600000})
        return {token,batchId:preview.batchId,rows:preview.rows}
      }
      const preview=undoPlans.get(args.token)
      if(!preview||preview.root!==root||preview.modId!==current.project.modId||preview.expires<Date.now())stale('撤回预览已失效，请重新核对。')
      undoPlans.delete(args.token)
      return commit(ctx,ledger,applyReviewUndo(ctx,preview))
    }
    if(action==='review-progress'){
      const entry=progress(ledger,args)
      await store.save(root,ledger)
      return {entry}
    }
    if(!value)throw Error('请先保存设计文档再提取。')
    if(new Set(w.items.map(i=>i.id)).size!==w.items.length)throw Error('设计记录编号重复，请先核对。')
    let batchId=args.batchId
    if(action==='review-ai-plan')return ai.plan(current,args,w,ledger)
    if(action==='review-ai-start')return ai.start(current,args,w,ledger)
    if(action==='review-request'||action==='review-inspect'&&!batchId){
      const ai=action==='review-request'
      const local=!ai&&args.local===true
      const digest=await designDigest(w,ai||local?(args.docIds??[]):undefined)
      if((local||ai&&args.designDigest!==undefined)&&args.designDigest!==digest)
        stale('设计文档已修改，请刷新后重新提取。')
      const request={requestId:randomUUID(),docIds:args.docIds,designDigest:digest,seq:++ledger.seq,
        source:ai?'ai':local?'local':'rules',createdAt:new Date().toISOString()}
      if(ai||local)request.scope='selected'
      if(!ai){
        request.batchId=batchId=request.source+'-'+request.requestId
        const selected=selectedDesignDocs(w,args.docIds)
        request.parsed=local?instantItems(selected):rules(selected)
        request.signature=hash(request.parsed)
      }
      ledger.requests.push(request)
      await store.save(root,ledger)
      if(ai)return request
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
    const ctx={...fresh,workspace:w,ledger,buffers:await buffers.read(root),scan:{...fresh.scan,manifest:fresh.manifest},
      written:await writtenFields({root,modId:current.project.modId},local.implementationGroups)}
    if(action==='review-complete')return commit(ctx,ledger,rememberReviewUndo(ctx,complete(ctx,args)))
    const index=recognitionIndex(ledger,current.project.modId,w)
    const batch=(await listBatches(root,ledger,current.project.modId,index,w)).find(b=>b.id===batchId)
      ??reviewPages(index,ledger).pages.find(b=>b.id===batchId)
    if(!batch)stale('设计文档或批次已改变，请重新提取。')
    if(action==='review-apply'&&batch.historyOnly)stale('批次已过期，仅供历史复核，请重新识别。')
    try{
      await assertCurrent(w,batch)
      if(batch.scope!=='selected')selectedDesignDocs(w,batch.docIds)
    }catch{stale('设计文档或批次已改变，请重新提取。')}
    ctx.batch=batch
    ctx.comparison=comparisonBatch(index,batch)
    if(action==='review-inspect'){
      ctx.targets=args.targets??{}
      ctx.sources=args.sources??[]
      if(!Array.isArray(ctx.sources)||ctx.sources.some(id=>!ctx.comparison.items.some(i=>i.id===id)))
        throw Error('来源选择无效。')
      if(!plain(ctx.targets)||Object.entries(ctx.targets).some(([id,uid])=>!nonEmpty(uid)||!batch.items.some(i=>i.id===id)))
        throw Error('目标选择无效。')
      ctx.codeByUid=await reviewCode(ctx,ctx.targets)
      const rows=visibleRows(ctx)
      // Another panel can start a newer request after we received the
      // result, while this panel is still preparing the item preview.
      if(args.autoRequestId!==undefined){
        const latest=(await unlocked(root)).requests.findLast(r=>r.source===(batch.source==='model'?'model':'ai'))
        if(!latest||latest.requestId!==args.autoRequestId||latest.batchId!==batch.id||
           batch.requestId!==args.autoRequestId)stale('已有新的提取请求，请从提取复核中选择批次。')
      }
      if(batch.historyOnly)return {batch,token:null,rows,history:ledger.history}
      const token=randomUUID()
      if(previews.size>=100)previews.delete(previews.keys().next().value)
      previews.set(token,{root,modId:ctx.project.modId,batchId,targets:structuredClone(ctx.targets),sources:[...ctx.sources],
          entries:new Map(rows.map(row=>[row.id,{signature:signature(row,ctx),upgradeKey:row.upgradeKey,poolCandidate:row.poolCandidate,keys:row.fields.map(f=>f.key),
          codeKeys:row.fields.filter(f=>f.provided&&f.code!==undefined).map(f=>f.key),targetUid:row.targetUid}]))})
      return {batch,token,rows,history:ledger.history}
    }
    if(action!=='review-apply')throw Error('未知复核操作。')
    ctx.targets=preview.targets
    ctx.sources=preview.sources
    ctx.codeByUid=await reviewCode(ctx,ctx.targets)
    const change=applyDecisions(ctx,args.decisions,preview)
    previews.delete(args.token)
    return commit(ctx,ledger,rememberReviewUndo(ctx,change))
  }
  return {
    unlocked,receive,readDrafts,commit,reset:projectPath=>{previews.clear();undoPlans.clear();return ai.reset(projectPath)},
    async checkSave(current,args){
      const ledger=await unlocked(current.root)
      if(ledger.epoch&&args.reviewEpoch!==ledger.epoch)stale('其他窗口已经导入了内容，请保留手动修改并刷新后再保存。')
      if(ledger.epoch)await readDrafts(current)
    },
    run:(current,args)=>['review-state','review-recognition','review-ai-read','review-ai-plan'].includes(args.action)||args.action==='review-inspect'&&args.batchId
      ?run(current,args):withWorkspaceLock(current.root,()=>run(current,args))
  }
}
