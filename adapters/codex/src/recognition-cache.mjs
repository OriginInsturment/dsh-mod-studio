import {recognitionStages,partitioned,workload} from './recognition-batches.mjs'
import {AI_MODEL_VERSION,modelVersion} from './ai-contract.mjs'
import {normalizeOptions,normalizeDesktopSettings,normalizeCliOptions,recognitionModels} from './shell/recognition-options.mjs'
import {protocolPrompt,schema,groupSchema,deepSchema,modelSource,legacyIssues,analysisBrief,withEnglishHints} from './ai-document.mjs'
import {selectedDesignDocs,designDigest} from './shell/design-model.mjs'
import {hash,stale} from './review-store.mjs'
import {withInsights,insightBrief,themeBrief,auditBrief,explainAudit} from './insight-protocol.mjs'
import {validBehavior} from './rule-evidence.mjs'
import {cliProfile} from './cli-profile.mjs'

// Keep only normalized local evidence in the private ledger. A view references
// the original successful request; a cache hit is never a new item owner.
const stub={title:'',content:''}
// Keep the original t9 protocol byte-for-byte for an identical model, effort
// and empty scope. Explicit choices are independent of future host defaults.
const templates=[protocolPrompt(stub),protocolPrompt([stub]),schema,groupSchema,'evidence-3']
const protocol=hash([AI_MODEL_VERSION,...templates])
const protocols=new Map()
for(const {id:model,efforts} of recognitionModels)for(const effort of efforts){
  const version=modelVersion({model,effort})
  protocols.set(version,hash([version,...templates]))
}
const scopeKey=hash([protocolPrompt(stub,'scope'),protocolPrompt([stub],'scope')])
const chatProtocol=hash(['project-thread-v1',...templates])
const deepProtocol=hash(['desktop-behaviors-v1',deepSchema])
const teamProtocol=hash(['desktop-team-v1',deepSchema])
// The receipt also scopes suspended jobs. An unversioned checkpoint must
// continue with its original prompts, output shapes and evidence checks.
const enhancedProtocol=hash(['evidence-v2',analysisBrief,withEnglishHints(deepSchema)])
const insightProtocol=hash(['insights-v1',withInsights(withEnglishHints(deepSchema)),insightBrief,themeBrief,auditBrief])
const withBehaviors=req=>['desktop','cli'].includes(req.settings?.transport)&&(req.mode==='deep'||req.mode==='team')
function protocolKey(settings){
  if(settings===undefined)return protocol
  if(settings.transport==='cli')return hash([settings.fullDocument===1?'cli-fulltext-v1':'cli-batches-v1',modelVersion(settings),...templates,deepSchema,scopeKey,settings.instructionHash])
  if(settings.transport==='desktop')return hash(['desktop-chat-v1',modelVersion(settings),...templates,scopeKey,settings.instructionHash])
  if(settings.transport==='chat')return hash([chatProtocol,modelVersion(settings),scopeKey,settings.instructionHash])
  const base=protocols.get(modelVersion(settings))
  return settings.instructionHash===''?base:hash([base,scopeKey,settings.instructionHash])
}
const digestRow=d=>[d.id,d.title,d.content,d.status]
export {recognitionStages}
function pageDigest(root,modId,d,settings,mode,dependencyDigest,legacy){
  const key=[root,modId,digestRow(d),d.category,!!d.referenceOnly,protocolKey(settings)]
  if(settings?.nativeSelection)key.push('dsh-model-v1',settings.nativeSelection)
  if(settings?.parallel){
    const individual=settings.transport==='cli'||partitioned(settings.parallel)
    key.push('joint-fulltext-v1',mode,settings.parallel,recognitionStages(mode,settings.parallel),
      individual?hash(digestRow(d)):dependencyDigest,settings.roleProtocol)
  }else if(mode!==undefined)key.push('desktop-stages-v1',mode,recognitionStages(mode),dependencyDigest)
  if(!legacy&&mode==='deep'&&settings?.transport==='desktop')key.push(deepProtocol)
  if(!legacy&&mode==='team'&&settings?.transport==='desktop')key.push(teamProtocol)
  if(!legacy&&settings?.evidence===2)key.push(enhancedProtocol)
  if(!legacy&&settings?.insights===1)key.push(insightProtocol)
  if(settings?.transport==='cli'&&settings.profile)key.push('local-cli-profile-v1',settings.profile)
  return hash(key)
}
export function pageKey(root,modId,d,settings,mode,dependencyDigest){
  return pageDigest(root,modId,d,settings,mode,dependencyDigest,false)
}
// Recompute with the original selection, including peers excluded from a partial result.
export function currentPageKey(root,modId,doc,req,w,memo){
  let digest
  if(req.mode!==undefined&&!(req.settings?.parallel&&(req.settings.transport==='cli'||partitioned(req.settings.parallel)))){
    digest=memo?.get(req.docIds)
    if(!digest){
      digest=hash(selectedDesignDocs(w,req.docIds).map(digestRow))
      memo?.set(req.docIds,digest)
    }
  }
  // Historical pages remain reviewable, but a new plan must not silently
  // reuse a result produced before that mode's evidence contract existed.
  if(req.settings?.transport==='desktop'&&withBehaviors(req)){
    const legacy=pageDigest(root,modId,doc,req.settings,req.mode,digest,true)
    if((req.key??req.inputs?.find(i=>i.docId===doc.id)?.key)===legacy)return legacy
  }
  return pageKey(root,modId,doc,req.settings,req.mode,digest)
}
export const running=req=>req?.jobStatus==='running'&&req.expiresAt>Date.now()
export const latest=ledger=>ledger.requests.findLast(r=>r.source==='model')

// t20 stored even a successful audit as a failure. Only the exact audit
// suffix produced by the host may be treated as advisory. A missing item
// carries an object, an unsent check has no previous value, and a parser
// rejection leaves additional warnings or issues ahead of this suffix.
const auditWarning=({line,reason})=>'第 '+line+' 行'+reason
const matchesIssue=(issue,change)=>issue?.line===change.line&&issue.name===change.name&&issue.reason===change.reason
export function auditOnly(req,parsed,failure){
  const {items,warnings,issues,audit}=parsed??{}
  const changes=audit?.changes
  if(req.settings?.insights!==1||!withBehaviors(req)||!items?.length||audit?.version!==1||
    items.some(({modelEvidence:e})=>e?.omittedFields||e?.omittedBehaviors||e?.omittedInsights)||
    !Array.isArray(changes)||!changes.length||changes.length!==warnings?.length||changes.length!==issues?.length||
    failure&&(failure.reason||failure.empty||failure.message!=='终审核对仍有待确认项。'+warnings[0]))return false
  return changes.every((c,i)=>{
    if(!Number.isSafeInteger(c?.line)||c.line<1||typeof c.name!=='string'||!c.name.trim()||!Array.isArray(c.previous)||!c.previous.length||
      !matchesIssue(issues[i],c)||warnings[i]!==auditWarning(c))return false
    const old=/^终审删改了 (\d+) 条(字段|行为|阶段|结论)，原因待核对。$/.exec(c.reason)
    const label=old?Number(old[1])===c.previous.length&&old[2]:
      c.reason==='终审未覆盖通读结论，原因待核对。'?'通读结论':/^终审(通读结论|字段|行为|阶段|结论)待核对。.+/.exec(c.reason)?.[1]
    if(!label||label!=='通读结论'&&!items.some(item=>item.line===c.line&&item.name===c.name))return false
    return c.previous.every(v=>{
      if(label.endsWith('结论'))return typeof v?.kind==='string'&&!!v.kind&&typeof v.text==='string'&&!!v.text&&
        typeof v.target==='string'&&['explicit','inferred'].includes(v.origin)&&
        Array.isArray(v.lines)&&!!v.lines.length&&v.lines.every(n=>Number.isSafeInteger(n)&&n>0)
      if(!Number.isSafeInteger(v?.line)||v.line<1)return false
      if(label==='字段')return typeof v.key==='string'&&!!v.key&&typeof v.value==='string'
      if(label==='阶段')return typeof v.name==='string'&&!!v.name
      return validBehavior(v)&&!!v.quote
    })
  })
}

function loadPage(req,page){
  const {docId,parsed,key,groupId,signature}=page||{}
  if(!req.sendIds?.includes(docId)||!req.docIds.includes(docId)||!parsed||!Array.isArray(parsed.items)||!Array.isArray(parsed.warnings)||
     parsed.issues!==undefined&&(!Array.isArray(parsed.issues)||!parsed.warnings.length)||
     !req.inputs.some(i=>i.docId===docId&&i.key===key)||!req.groups.some(g=>g.groupId===groupId&&g.docIds.includes(docId))||
     signature!==hash([req.requestId,req.seq,groupId,docId,key,parsed])||
     parsed.items.some(i=>i?.docId!==docId||!withBehaviors(req)&&i.behaviors!==undefined||
       req.settings?.insights!==1&&i.insights!==undefined)||
     new Set(parsed.items.map(i=>i.id)).size!==parsed.items.length)return
  const failures=req.failures.filter(f=>f.docId===docId)
  const advisory=failures.length<=1&&auditOnly(req,parsed,failures[0])
  if(parsed.warnings.length&&!failures.length&&!advisory)return
  return {ref:{docId,requestId:req.requestId,signature},items:parsed.items,key,settings:req.settings,mode:req.mode,docIds:req.docIds,
    advisory,warnings:parsed.warnings,issues:parsed.issues,...(parsed.audit?.changes?.length?{audit:parsed.audit}:{}),
    origin:{batchId:'model-'+req.requestId,seq:req.seq,docId}}
}
export function savePage(req,input,groupId,parsed){
  const {key,docId}=input
  req.pages.push({docId,key,groupId,parsed,signature:hash([req.requestId,req.seq,groupId,docId,key,parsed])})
}

function signedRefs(req){
  const {refs,designDigest}=req.view||{}
  if(!Array.isArray(refs)||!refs.length||req.batchId!=='model-'+req.requestId||
     req.signature!==hash([req.batchId,refs,designDigest])||new Set(refs.map(r=>r.docId)).size!==refs.length)return
  return refs
}

function verified(doc,entry){
  const memo=new Map()
  if(!entry.items.every(item=>!modelSource(doc,item,memo,entry.items).error))return false
  // Only decorate this index's copy, after verifying the full page. Outlines
  // omit evidence fields and cannot distinguish a moved field from a loss.
  const changes=entry.audit?.changes
  if(entry.audit?.version===1&&Array.isArray(changes)&&entry.issues?.length){
    const issues=entry.issues.slice(),warnings=entry.warnings.slice()
    for(const [i,c] of changes.entries()){
      const a=issues.length-changes.length+i,b=warnings.length-changes.length+i
      if(!c||!issues[a]||!matchesIssue(issues[a],c)||warnings[b]!==auditWarning(c))continue
      const explanation=explainAudit(c,entry.items)
      issues[a]={...issues[a],explanation}
      warnings[b]='第 '+c.line+' 行 · '+c.name+' · '+explanation
    }
    entry.issues=issues
    entry.warnings=warnings
  }
  return true
}

function diagnostics(doc,entry,requestId,failure){
  const data=entry?.issues?.length?{issues:entry.issues}:legacyIssues(doc,entry?.warnings,failure?.message)
  return data.issues?.length?{...data,...(entry?.audit?{audit:entry.audit}:{}),requestId,docIds:[doc.id],scope:'selected',designDigest:hash([digestRow(doc)])}:{}
}

export function recognitionIndex(ledger,modId,w){
  const byDoc=new Map(),pages=new Map(),prior=new Map(),outlines=[],recognitionStates=[]
  const signed=new Map(),digests=new Map()
  for(const req of ledger.requests){
    if(req.source!=='model'||req.modId!==modId)continue
    if(!req.inputs){
      if(req.batchId)for(const id of req.docIds){
        byDoc.set(id,{status:'changed'})
        prior.delete(id)
      }
      continue
    }
    const records=new Map(),seen=new Set()
    pages.set(req.requestId,records)
    // Queued pages are busy, but do not supersede previous results if the
    // lease expires or the author cancels before their group starts.
    const busy=running(req)
    for(const id of busy?req.sendIds:req.startedIds??req.sendIds)
      byDoc.set(id,{status:busy?'running':'failed',req})
    for(const p of req.pages){
      const result=loadPage(req,p)
      if(seen.has(p.docId))records.delete(p.docId)
      else if(result)records.set(p.docId,result)
      seen.add(p.docId)
    }
    const refs=signedRefs(req)
    // An invalid replacement cannot silently resurrect an older owner after
    // another retry. Only genuine failures without a new result keep it.
    if(req.batchId)for(const p of req.pages)if(p.parsed?.items?.length)prior.delete(p.docId)
    if(refs){
      signed.set(req,new Map(refs.map(r=>[r.docId,r])))
      for(const {docId,requestId,signature} of refs){
        const entry=records.get(docId)
        if(requestId===req.requestId&&entry?.items.length&&entry.ref.signature===signature)
          prior.set(docId,entry)
      }
    }
    for(const failure of req.failures)byDoc.set(failure.docId,{status:failure.empty?'empty':'failed',req,failure})
  }
  // Only finalized, signed pages can back a preview. Staged pages are for
  // finalize() alone: a cancelled or interrupted attempt is not a cache hit.
  const valid=new Map(),staged=new Map(),reviewable=new Map()
  for(const doc of w.docs){
    const docId=doc.id
    let {status='new',req,failure}=byDoc.get(docId)||{}
    const input=req?.inputs.find(i=>i.docId===docId)
    const current=pages.get(req?.requestId)?.get(docId)
    let details={}
    if(input){
      try{
        selectedDesignDocs(w,[docId])
        if(input.key!==currentPageKey(ledger.root,modId,doc,req,w,digests)||
           !current&&req.pages.some(p=>p.docId===docId))throw Error()
        if(current?.items.length&&running(req)&&verified(doc,current))staged.set(docId,current)
        const entry=prior.get(docId)
        if(current?.items.length&&req.batchId&&entry!==current)throw Error()
        if(current&&!current.items.length)status=current.warnings.length?'failed':'empty'
        // A retry may have different model settings. Check the previous key
        // with its own settings, never against the current request's options.
        if(entry&&entry.key===currentPageKey(ledger.root,modId,doc,entry,w,digests)){
          if(!verified(doc,entry))throw Error()
          reviewable.set(docId,entry)
          if(entry===current){
            valid.set(docId,entry)
            status=entry.warnings.length&&!entry.advisory?'partial':'ready'
          }
        }
        details=diagnostics(doc,current,req.requestId,failure)
        if(reviewable.has(docId)&&entry!==current){
          if(!details.issues&&entry.warnings.length){
            details=diagnostics(doc,entry,entry.ref.requestId)
            details.issueNote='以下是上次有效清单的核验提示。'+(details.issueNote||'')
          }
          details.previous=true
        }
      }catch{status='changed';details={}}
    }
    recognitionStates.push({docId,status,...details})
  }
  function currentEntry(req,docId){
    const ref=signed.get(req)?.get(docId)
    const entry=reviewable.get(docId)
    if(!entry||!ref||entry.ref.signature!==ref.signature||entry.ref.requestId!==ref.requestId||
       !req.inputs.some(i=>i.docId===docId&&i.key===entry.key))return
    return entry
  }
  // A cache hit changes the latest review context, never the item's owner.
  // Keep every still-verified co-selection as a conflict boundary: opening
  // an older batch or a later cache-only subset cannot erase a known clash.
  const latestReview=new Map(),coSelections=[]
  for(const [req,refs] of signed){
    const ids=[]
    for(const docId of refs.keys())if(currentEntry(req,docId)){
      latestReview.set(docId,req)
      ids.push(docId)
    }
    if(ids.length>1)coSelections.push(ids)
  }
  // A reused page was not sent with this view's other documents. Even a
  // formerly joint audit cannot vouch for a new pairing or a failed peer.
  const jointlyReviewed=new Map()
  for(const state of recognitionStates){
    const req=latestReview.get(state.docId)
    if(!req||req.settings?.insights!==1||state.previous||!valid.has(state.docId))continue
    if(!jointlyReviewed.has(req))jointlyReviewed.set(req,req.settings.transport==='desktop'&&req.docIds.length>1&&
      req.failures.every(f=>currentEntry(req,f.docId)?.advisory)&&
      req.groups.length===1&&req.groups[0].docIds.length===req.docIds.length&&
      req.docIds.every(id=>valid.has(id)&&latestReview.get(id)===req&&currentEntry(req,id)?.ref.requestId===req.requestId))
    state.auditScope=req.mode==='quick'?'quick':jointlyReviewed.get(req)?'joint':'individual'
  }
  for(const [docId,entry] of reviewable){
    const req=latestReview.get(docId)
    if(!req)continue
    const items=entry.items.map(({id,docId,kind,name,line,excerpt,subtype,parts,behaviors,behaviorSegments,insights})=>
      ({id,docId,kind,name,line,excerpt,subtype,parts,...(behaviors?{behaviors}:{}),...(behaviorSegments?{behaviorSegments}:{}),
        ...(insights?{insights}:{})}))
    outlines.push({id:req.batchId,docIds:[docId],scope:'selected',source:'model',
      requestId:req.requestId,designDigest:hash([digestRow(w.docs.find(d=>d.id===docId))]),items})
  }
  function comparisonPages(docIds){
    const selected=new Set(docIds),peers=new Set()
    for(const ids of coSelections)if(ids.some(id=>selected.has(id)))
      for(const id of ids)if(!selected.has(id))peers.add(id)
    return Array.from(peers,id=>pageView(latestReview.get(id),id))
  }
  function pageView(req,docId){
    const entry=currentEntry(req,docId)
    if(!entry)return
    const doc=w.docs.find(d=>d.id===docId)
    return {items:entry.items,docIds:[docId],designDigest:hash([digestRow(doc)]),
      origins:Object.fromEntries(entry.items.map(item=>[item.id,entry.origin])),
      historyOnly:false,warnings:entry.warnings}
  }
  function view(req){
    if(!signed.has(req))return
    const {refs,designDigest}=req.view
    const items=[],origins={},docIds=[],emptyIds=[],warnings=[]
    const failed=new Set()
    for(const failure of req.failures){
      const entry=currentEntry(req,failure.docId)
      if(entry?.advisory&&entry.ref.requestId===req.requestId)continue
      failed.add(failure.docId)
      const original=entry?.issues?.[0]
      warnings.push(original?.explanation&&failure.message==='终审核对仍有待确认项。'+auditWarning(original)?
        entry.warnings[0]:failure.message)
    }
    let historyOnly=false
    for(const {docId,requestId,signature} of refs){
      const entry=pages.get(requestId)?.get(docId)
      if(!entry||entry.ref.signature!==signature)return
      if(!entry.items.length){emptyIds.push(docId);continue}
      for(const note of entry.warnings.slice(failed.has(docId)?1:0))warnings.push(note)
      if(reviewable.get(docId)!==entry)historyOnly=true
      docIds.push(docId)
      for(const item of entry.items){
        if(Object.hasOwn(origins,item.id))return
        origins[item.id]=entry.origin
        items.push(item)
      }
    }
    // A pre-t11 view may include signed empty pages, even via cache hits.
    // Only derive a narrower digest after validating every surviving page.
    if(emptyIds.length){
      warnings.push(emptyIds.length+' 份未识别到条目（0 项）。')
      if(historyOnly)return {items,docIds:refs.map(r=>r.docId),designDigest,origins,historyOnly,emptyIds,warnings}
      return {items,docIds,designDigest:hash(docIds.map(id=>digestRow(w.docs.find(d=>d.id===id)))),origins,historyOnly,emptyIds,warnings}
    }
    return {items,docIds,designDigest,origins,historyOnly,warnings}
  }
  return {valid,staged,view,pageView,comparisonPages,outlines,recognitionStates,currentEntry}
}

function split(sends,combine,scopeSize){
  const groups=[]
  let size=0
  for(const input of sends){
    // Budget for numbered JSON input and estimated expanded field evidence.
    // Very dense or long documents get a complete call to themselves.
    const group=groups.at(-1)
    if(!combine||!group||group.length>=3||size+input.weight+scopeSize>12000){
      groups.push([input.docId])
      size=input.weight
    }else{
      group.push(input.docId)
      size+=input.weight
    }
  }
  return groups
}
export async function selection({root,project},args,w,ledger){
  const {docIds,designDigest:digest,force=false,combine=false,modId}=args
  const chat=args.transport==='chat'
  const desktop=chat&&args.desktop===true
  const cli=args.transport==='cli'&&args.cliAvailable===true
  const {mode,parallel}=args
  if(parallel!==undefined){
    if(!['off','category','document'].includes(parallel)||!['quick','deep'].includes(mode)||combine)
      stale('并行方式有误，请重新选择。')
    if(parallel==='document'&&docIds?.length<2)stale('按文档并行至少选择两篇设计稿。')
    if(partitioned(parallel)&&!cli&&(!desktop||!args.teamAvailable||args.automatic))
      stale('当前执行方无法提供独立聊天，请检查识别区和手动放行设置。')
  }
  if(cli&&(!mode||!args.settings||combine||args.textReceipt!==undefined||args.automatic!==undefined))stale('后台识别选项有误。')
  if(mode==='team'&&!cli&&(!desktop||args.teamAvailable!==true))throw Error('当前宿主不支持分工识别，请选择快速或深度识别。')
  if(mode!==undefined&&(!desktop&&!cli||!['quick','deep','team'].includes(mode)))throw Error('该识别模式尚未接入，请重新选择。')
  if(args.transport!==undefined&&!chat&&!cli)throw Error('未知的识别方式，请重新确认。')
  if(args.replaceBusy!==undefined&&(!chat||typeof args.replaceBusy!=='boolean'))throw Error('识别对话选项无效，请重新确认。')
  const settings=!chat&&args.settings===undefined?undefined:Object.freeze(cli?normalizeCliOptions(args.settings):desktop?
    {...normalizeDesktopSettings(args.settings),instruction:normalizeOptions(args.settings).instruction}:normalizeOptions(args.settings))
  const instruction=settings?.instruction||''
  const instructionHash=instruction?hash(instruction):''
  // The same model in a persistent thread is not a stateless cache hit.
  const transport=chat?{transport:'chat'}:cli?{transport:'cli'}:{}
  const receipt=settings?{...transport,settings:{...(desktop?{transport:'desktop'}:transport),model:settings.model,effort:settings.effort,instructionHash,
    ...(cli&&settings.model==='dsh-native'?{nativeSelection:args.nativeSelection??null}:{}),
    ...(cli&&mode==='deep'?{fullDocument:1}:{}),
    ...(parallel?{parallel,roleProtocol:'joint-v1'}:{}),
    ...(cli&&settings.model!=='dsh-native'?{profile:cliProfile()}:{}),
    ...(desktop||cli?{evidence:2,insights:1}:{})}}:{}
  if(modId!==project.modId||typeof force!=='boolean'||typeof combine!=='boolean')stale('工程或识别选项已变化，请重新确认。')
  const docs=selectedDesignDocs(w,docIds)
  if(docs.some(d=>typeof d.title!=='string'||d.title.length+d.content.length>60000))
    throw Error('单篇文档过长，请将标题与正文合计超过 6 万字的稿件拆分后再识别。未发送任何文档。')
  if(digest!==await designDigest(w,docIds))stale('文档或勾选范围已变化，请重新核对。')
  const {valid}=recognitionIndex(ledger,modId,w)
  const inputs=[],reuse=[],sends=[]
  let sendChars=0
  for(const d of docs){
    const docId=d.id,key=pageKey(root,modId,d,receipt.settings,mode,digest)
    inputs.push({docId,key})
    const hit=valid.get(docId)
    if(!force&&receipt.settings?.nativeSelection!==null&&hit?.key===key&&(!hit.warnings.length||hit.advisory))reuse.push(hit.ref)
    else{
      const length=d.title.length+d.content.length
      sendChars+=Array.from(d.title).length+Array.from(d.content).length
      sends.push({docId,weight:length*3+d.content.split('\n').length*50})
    }
  }
  const sendIds=sends.map(d=>d.docId),reuseIds=reuse.map(r=>r.docId)
  const groups=desktop&&!partitioned(parallel)?(sendIds.length?[sendIds]:[]):split(sends,combine,instruction?JSON.stringify(instruction).length:0)
  const options={...(parallel?{parallel,...workload(args,sendIds.length)}:{}),...(mode===undefined?{}:{mode,stages:recognitionStages(mode,parallel)}),docIds,designDigest:digest,modId,force,combine,...receipt,...(args.replaceBusy?{replaceBusy:true}:{}),
    ...(chat&&args.textReceipt===true?{textReceipt:true}:{}),...(desktop?{desktop:true}:{})}
  const signature=hash([root,options,latest(ledger)?.requestId,inputs,reuse,groups])
  return {docs,inputs,options,settings,signature,reuse,groups,summary:{force,combine,sendIds,reuseIds,sendChars,
    groupCount:groups.length,...(chat?{transport:'chat',replaceBusy:!!args.replaceBusy}:receipt)}}
}
