import {flowCatalog} from './flow-catalog.mjs'
import {checkedResource} from './shell/resource-model.mjs'
import {resourceCode} from './resource-code.mjs'
import {checkRefs,distinctStatus,gamePower,resourceRefs} from './shell/flow-status.mjs'
import {checkedFlow,checkedScene,describeFlow} from './shell/flow-model.mjs'
import {casesIssue} from './shell/verification-cases.mjs'
import {defaultsFor,lineage} from './shell/group-progress.mjs'
import {readableProjectPart} from '../../../design.js'
import {objectIssue,schemaIssue} from './shell/mechanism-values.mjs'
import {configFile} from './shell/mapped-json.mjs'
import {fingerprint,readExact} from './entry-transaction.mjs'
import {readRecord,writeRecord} from './project-data.mjs'
import {readWorkspace,revision,hash,stale,withWorkspaceLock} from './review-store.mjs'
import {names,currentDesign,sourceRange} from './shell/design-model.mjs'
import {sourceVersions,retainSourceVersions} from './source-versions.mjs'

const empty=()=>({groups:[],types:[],items:[],edges:[],ignored:[]})
const label=x=>typeof x==='string'&&x.trim()!==''
function requireOk(ok,message='机制库格式不兼容，未覆盖原文件。'){
  if(!ok)throw Error(message)
}
function index(rows){
  requireOk(Array.isArray(rows))
  const map=new Map()
  for(const row of rows){
    requireOk(label(row?.id)&&label(row.name)&&!map.has(row.id),'请检查名称与重复标识。')
    map.set(row.id,row)
  }
  return map
}
function validate(data){
  requireOk(data&&Buffer.byteLength(JSON.stringify(data))<=16*1024*1024)
  const groups=index(data.groups),types=index(data.types),items=index(data.items)
  const seen=new Set()
  for(const g of groups.values()){
    const name=JSON.stringify([g.parentId||null,g.name.trim()])
    requireOk(!seen.has(name),'同级机制重名。')
    seen.add(name)
    for(const k of ['directory','namespace','commonRule','description','condition','goal','original']){
      if(g[k]!=null)requireOk(typeof g[k]==='string'&&g[k].length<=(['directory','namespace'].includes(k)?240:32768),'机制属性格式或长度不合要求。')
    }
    if(g.directory)requireOk(/^Scripts(?:\/[\p{L}\p{N}_-]+)*$/u.test(g.directory)&&g.directory.split('/').every(readableProjectPart),'建议目录仅限 Scripts 或其可用子目录。')
    if(g.namespace)requireOk(/^[A-Za-z_]\w*(\.[A-Za-z_]\w*)*$/.test(g.namespace),'请核对建议命名空间。')
    const path=new Set()
    for(let n=g;n;){
      requireOk(!path.has(n.id)&&(!n.parentId||groups.has(n.parentId)),'机制层级存在循环或上级失效。')
      path.add(n.id);n=groups.get(n.parentId)
    }
  }
  for(const t of types.values()){
    requireOk(!groups.has(t.id))
    const fields=[...index(t.fields).values()]
    const issue=schemaIssue(t)
    requireOk(!issue,issue)
    requireOk(new Set(fields.map(x=>x.name.trim())).size===fields.length,'字段名重复。')
  }
  for(const x of items.values()){
    requireOk(label(x.kind)&&Array.isArray(x.groupIds)&&x.groupIds.every(k=>groups.has(k))&&
      new Set(x.groupIds).size===x.groupIds.length&&Array.isArray(x.sources)&&x.sources.every(s=>s&&typeof s.text==='string'))
    for(const r of index(x.rules).values()){
      if(Object.hasOwn(r,'flow')||Object.hasOwn(r,'flowScene')){
        r.flow=checkedFlow(r.flow)
        r.flowScene=checkedScene(r.flowScene)
        requireOk(r.text===describeFlow(r.flow),'编排与规则文字不一致，请重新核对。')
      }
      const issue=casesIssue(r.cases)
      requireOk(!issue,issue)
      requireOk(Array.isArray(r.extraBindings||[]))
      for(const b of [r,...r.extraBindings||[]])if(b.file)
        requireOk(typeof b.file==='string'&&!/[\\:]/.test(b.file)&&!b.file.split('/').some(p=>!p||p.startsWith('.')),'方法绑定必须是工程相对路径。')
    }
  }
  requireOk(Array.isArray(data.edges)&&Array.isArray(data.ignored)&&data.ignored.every(label))
  const keys=new Set()
  for(const e of data.edges){
    requireOk(items.has(e.from)&&items.has(e.to)&&e.from!==e.to&&label(e.kind),'请检查关系两端。')
    const ends=[e.from,e.to]
    if(e.kind==='关联')ends.sort()
    const key=JSON.stringify([e.kind,...ends])
    requireOk(!keys.has(key),'该关系已存在。');keys.add(key)
  }
  return data
}

function memberships(data,legacy=false){
  const groups=new Set(data.groups.map(g=>g.id)),issues=[]
  for(const x of data.items){
    if(!Object.hasOwn(x,'primaryGroupId')){
      requireOk(Array.isArray(x.groupIds))
      const ids=x.groupIds
      x.primaryGroupId=groups.has(ids[0])?ids[0]:null
      x.sharedGroupIds=[...new Set(ids.slice(1).filter(id=>groups.has(id)&&id!==x.primaryGroupId))]
      if(legacy){
        const invalid=ids.filter(id=>!groups.has(id)),duplicates=ids.length-new Set(ids).size
        if(invalid.length||duplicates||ids.length){
          x.ownershipReview={original:ids,invalid,duplicates}
          issues.push(x.name+'（原顺序 '+(ids.join(' → ')||'无')+'，失效 '+invalid.length+'，重复 '+duplicates+'）')
        }
      }else requireOk(ids.length===x.sharedGroupIds.length+Number(!!x.primaryGroupId))
    }
    requireOk((x.primaryGroupId===null||groups.has(x.primaryGroupId))&&Array.isArray(x.sharedGroupIds))
    x.groupIds=[...(x.primaryGroupId?[x.primaryGroupId]:[]),...x.sharedGroupIds]
  }
  return legacy?{issues,message:'将 '+data.items.length+' 个对象转换到机制库 v2。迁移前保存旧库快照，旧版不能继续写入。历史主归属无法反推，请按原顺序人工核对。\n'+issues.join('\n')+'\n确认迁移并保存本次修改？'}:null
}
const normalized=text=>text.replace(/\r?\n/g,'')
function candidatesOf(w){
  const active=currentDesign(w)
  const docs=new Map(active.docs.map(d=>[d.id,{...d,revision:hash(d.content)}]))
  const entries=new Map(active.items.map(x=>[x.id,x]))
  return active.items.map(x=>{
    const d=docs.get(x.docId),range=sourceRange(d,x)
    const batch=x.batchId||d.batchId||x.requestId||null
    const content=d.content.replaceAll('\r\n','\n')
    return {
      id:hash([d.id,d.revision,batch,x.id,x.kind,x.name,range,x.excerpt]),legacyId:hash([x.docId,x.kind,x.name,x.excerpt]),
      revision:d.revision,batch,range,line:content.slice(0,range.start).split('\n').length,
      before:content.slice(Math.max(0,range.start-48),range.start),after:content.slice(range.end,range.end+48),
      designId:x.id,docId:x.docId,contentKind:x.kind,docName:d.title||'设计文档',name:x.name,
      kind:['器具','词条'].includes(x.subtype)?x.subtype:names[x.kind]||x.kind,
      text:x.excerpt,file:x.files?.[0]||'',groupHint:entries.get(x.mechanisms?.[0])?.name||''
    }
  })
}
function sourcesOf(data,candidates,w){
  const archived=new Set(),bound=new Set()
  for(const x of data.items){
    for(const [i,a] of (x.sourceHistory||[]).entries()){
      a.sourceId||=hash([x.id,'archived',a.docId,a.designId,a.text,i])
      if(a.candidateId)archived.add(a.candidateId)
    }
    for(const [i,s] of x.sources.entries()){
      s.sourceId||=hash([x.id,s.docId,s.designId,s.text,i])
      const possible=candidates.filter(c=>c.docId===s.docId&&(!s.contentKind||s.contentKind===c.contentKind)&&normalized(c.text)===normalized(s.text))
      const exact=possible.filter(c=>c.designId===s.designId&&(s.candidateId===c.id||possible.length===1))
      const c=exact.length===1?exact[0]:null
      s.stale=!c
      if(c){
        if(s.candidateId&&s.candidateId!==c.id){
          const {anchors=[],...old}=s
          s.anchors=[...anchors,old]
        }
        Object.assign(s,{candidateId:c.id,revision:c.revision,range:c.range,line:c.line,contentKind:c.contentKind,batch:c.batch,before:c.before,after:c.after})
        bound.add(c.id)
      }
      const doc=w?.docs?.find(d=>d.id===s.docId)
      s.status=c?'有效':possible.length?'待续接':doc?.recognitionComplete===true&&!doc.partial&&!normalized(doc.content).includes(normalized(s.text))?'删段':'待核对'
    }
    requireOk(new Set(x.sources.map(s=>s.sourceId)).size===x.sources.length,'同一条目存在重复来源。')
    x.needsSourceReview=x.sources.some(s=>s.stale)||(!x.sources.length&&!!x.sourceHistory?.length)
  }
  return candidates.map(c=>({...c,bound:bound.has(c.id),archived:archived.has(c.id),ignored:data.ignored.includes(c.id)||archived.has(c.id),
    legacyIgnored:data.ignored.includes(c.legacyId)}))
}
function mappingContext(data,x){
  const fields=data.types.find(t=>t.id===x.kind)?.fields.map(f=>[f.id,f.kind,f.mapping,...(!Object.hasOwn(x.values||{},f.id)&&f.defaultValue!=null?[f.defaultValue]:[])])
  const rules=new Set(x.rules.map(r=>r.id))
  const lifecycles=data.groups.filter(g=>{
    const life=g.lifecycle
    return life&&(x.groupIds.includes(g.id)||
      life.steps?.some(step=>step.actor===x.id||rules.has(step.ruleId))||
      life.transitions?.some(t=>rules.has(t.ruleId)))
  }).map(g=>[g.id,g.lifecycle])
  const context=[fields,x.mappingOverrides,lifecycles]
  const schema=data.types.find(t=>t.id===x.kind)
  const constraints=schema?.fields.map(({id,unit,scale,conditionId,conditionValue,required,unique,step,precision})=>({id,unit,scale,conditionId,conditionValue,required,unique,step,precision}))
  if(schema?.generation||constraints?.some(({id,...values})=>Object.values(values).some(v=>v!=null)))context.push([schema.generation,constraints])
  if(schema){
    const rules=schema.fields.map(({id,min,max,integer,options,labels})=>({id,min,max,integer,options,labels}))
    if(schema.disabled||rules.some(({id,...rest})=>Object.values(rest).some(v=>v!=null)))context.push([!!schema.disabled,rules])
  }
  const shared=defaultsFor(data.groups,x.primaryGroupId).shared.map(g=>[g.id,g.text])
  const conditions=lineage(data.groups,x.primaryGroupId).filter(g=>g.condition).map(g=>[g.id,g.condition])
  if(shared.length||conditions.length)context.push([shared,conditions])
  return context
}
function archiveEvidence(r,old){
  if(!old.note)return
  const entry={note:old.note,result:old.result,at:old.checkedAt||'',evidenceKey:old.verifiedKey||old.evidenceKey}
  if(!r.history.some(h=>h.note===entry.note&&h.at===entry.at))r.history.push(entry)
}
const checked=result=>['静态检查通过','编译通过','游戏验证通过','验证失败'].includes(result)
function implementationKey(data,x,r){
  return hash([r.text,r.test,r.scope,x.text,x.values,mappingContext(data,x),[r,...r.extraBindings||[]].map(b=>[b.file,b.method]),...(r.flow?[r.flow]:[])])
}
function projectResources(records,files,library){
  if(records===undefined)return []
  requireOk(Array.isArray(records)&&records.length<=64,'资源目录格式无效，请核对机制库。')
  const seen=new Set()
  return records.map(r=>{
    const spec=checkedResource(r.spec)
    const type=spec.namespace+'.'+spec.name,file=spec.folder+'/'+spec.name+'.cs'
    requireOk(!seen.has(type.toLowerCase()),'存在重复的资源遗物类型。')
    seen.add(type.toLowerCase())
    const source=files.get(file)
    const invalid=!!(library&&library!==r.library)||!source||source.parseFailed||source.fingerprint!==r.hash||
      !['base','ritsu'].includes(r.library)||fingerprint(resourceCode(spec,r.library))!==r.hash||
      [...files.values()].flatMap(f=>f.declarations||[]).filter(d=>d.className===spec.name).length!==1
    return {kind:'resource',type,file,spec,invalid}
  })
}
function evaluate(data,files,prior,legacy=false,confirm,catalog=[]){
  const availablePowers=new Map(catalog.filter(x=>x.kind!=='resource').map(x=>[x.type,x.file]))
  const resources=new Map(catalog.filter(x=>x.kind==='resource').map(x=>[x.type,x]))
  for(const x of data.items){
    const previous=prior?.items.find(y=>y.id===x.id)
    const schema=data.types.find(t=>t.id===x.kind)
    x.fieldIssue=schema?.disabled?'类型已停用':objectIssue(schema,x,data.items,true)
    const context=mappingContext(data,x)
    for(const f of data.types.find(t=>t.id===x.kind)?.fields||[]){
      const target=x.mappingOverrides?.[f.id]||f.mapping
      if(target?.file)context.push([f.id,files.get(target.file)?.fingerprint||null])
    }
    for(const r of x.rules){
      const prev=previous?.rules.find(y=>y.id===r.id)||
        previous?.sourceHistory?.flatMap(s=>s.exceptions||[]).find(y=>y.id===r.id&&y.sourceId===r.sourceId)
      const links=[r,...r.extraBindings||[]].filter(b=>b.file)
      const signatures=links.map(b=>[b.file,b.method,files.get(b.file)?.fingerprint||null])
      const dependencies=r.flow?[...new Set(distinctStatus(r.flow).map(s=>s.power).filter(p=>!gamePower(p)))]:[]
      delete r.unresolvedPowers
      for(const type of dependencies){
        const path=availablePowers.get(type)
        if(!path||path===r.file)(r.unresolvedPowers??=[]).push(type)
        signatures.push(['power',type,path,files.get(path)?.fingerprint||null])
      }
      delete r.unresolvedResources
      for(const type of r.flow?resourceRefs(r.flow):[]){
        const entry=resources.get(type)
        if(!entry||entry.invalid||entry.file===r.file||r.flow.steps.some(s=>s.resource===type&&s.slot>=entry.spec.slots.length))
          (r.unresolvedResources??=[]).push(type)
        signatures.push(['resource',type,entry?.spec,files.get(entry?.file)?.fingerprint||null])
      }
      const digest=hash([r.text,r.test,r.state,x.text,x.values,x.sources.map(s=>[s.sourceId,s.docId,normalized(s.text)]),signatures,context,r.scope,...(r.flow?[r.flow,r.flowScene]:[])])
      const matches=links.map(b=>{
        const file=files.get(b.file),signature=String(b.method||'').replace(/\s/g,'')
        const members=file?.declarations?.flatMap(x=>x.members||[])||[]
        const found=members.filter(m=>['方法','构造','运算符','转换','析构'].includes(m.kind)&&(m.name===signature||m.signature?.replace(/\s/g,'')===signature))
        return !file?.parseFailed&&signature&&found.length===1?found[0].line:0
      })
      const invalid=matches.includes(0)||!!r.unresolvedPowers?.length||!!r.unresolvedResources?.length
      r.boundLine=matches[0]||0
      r.invalidBinding=invalid
      const currentKey=implementationKey(data,x,r)
      const confirmed=confirm&&confirm.itemId===x.id&&confirm.ruleId===r.id
      if(confirmed)requireOk(!invalid&&links.length&&!x.fieldIssue&&!x.needsSourceReview,'请核对来源、字段约束及实现绑定。')
      r.implementationKey=r.state!=='已实现'?null:confirmed||prev?.state!=='已实现'?currentKey:
        prev.implementationKey||implementationKey(prior,previous,prev)
      r.syncRequired=!!r.implementationKey&&r.implementationKey!==currentKey

      const previousKey=legacy&&prev?.evidenceKey===hash([r.text,r.test,r.state,x.text,x.values,previous.sources,signatures])?digest:prev?.evidenceKey
      r.history=structuredClone(prev?.history||[])
      r.verifiedKey=legacy?previousKey:prev?.verifiedKey||(checked(prev?.result)?previousKey:null)
      r.evidenceKey=digest
      const old=prev?.suspendedEvidence||prev
      const retain=old&&checked(old.result)&&r.verifiedKey===digest&&!invalid&&links.length&&r.state==='已实现'&&label(old.note)
      delete r.suspendedEvidence
      if(retain&&!x.needsSourceReview&&!x.fieldIssue){
        Object.assign(r,{result:old.result,note:old.note,checkedAt:old.checkedAt})
      }else{
        if(old&&checked(old.result)){
          if(retain&&x.sources.some(s=>s.status==='待续接')){
            r.suspendedEvidence={result:old.result,note:old.note,checkedAt:old.checkedAt}
          }else archiveEvidence(r,old)
        }
        r.result=old&&old.result!=='未验证'?'待重验':'未验证'
        r.note=''
        delete r.checkedAt
      }
    }
  }
  return data
}
function applyVerification(data,v,events){
  const x=data.items.find(x=>x.id===v.itemId),r=x?.rules.find(r=>r.id===v.ruleId)
  if(!r||v.evidenceKey!==r.evidenceKey)stale('复验对象或代码已变化，请保留输入并重新检查。')
  requireOk((!r.syncRequired||['静态检查通过','验证失败'].includes(v.result))&&!x.fieldIssue&&label(v.operationId)&&checked(v.result)&&label(v.note)&&!x.needsSourceReview&&r.state==='已实现'&&
    !r.invalidBinding&&[r,...r.extraBindings||[]].every(b=>b.file&&b.method),'请绑定唯一有效方法，核对来源并提交本次验证的新依据。')
  const note=v.note.trim()
  requireOk(![r,...r.history,...events.filter(e=>e.itemId===x.id&&e.ruleId===r.id)].some(h=>h.note?.trim()===note),'请填写新的验证依据。')
  archiveEvidence(r,r)
  const event={...v,note,at:new Date().toISOString()}
  Object.assign(r,{result:v.result,note,checkedAt:event.at,verifiedKey:r.evidenceKey})
  return event
}

export async function mechanismLibrary(root,modId,args,reads,check){
  const write=args.action==='mechanism-library-save'
  async function run(){
    await check()
    const prior=await readRecord(root,'design','mechanism-library')
    if(prior)requireOk([1,2].includes(prior.version)&&prior.modId===modId&&prior.library,'机制库版本或 Mod ID 不匹配。')
    const legacy=prior?.version===1
    const snapshots=prior?.groupHistory||[]
    const original=structuredClone(prior?.library??empty())
    const migration=memberships(original,legacy)
    validate(original)
    const w=await readWorkspace(root)
    const available=candidatesOf(w)
    async function scan(){
      const entries=(await reads.fileList()).files.filter(f=>/\.cs$/i.test(f.path)||configFile(f.path,modId)&&!f.large)
      for(const f of entries)if(configFile(f.path,modId))f.fingerprint=fingerprint(await readExact(root,f.path))
      return entries
    }
    const fileList=await scan()
    const catalog=reads.text?await flowCatalog({files:fileList},reads):[]
    const files=new Map(fileList.map(f=>[f.path,f]))
    catalog.push(...projectResources(prior?.resources,files,reads.resourceLibrary))
    const signature=list=>list.map(f=>[f.path,f.fingerprint])
    const token=value=>revision(root,[modId,value,w,signature(fileList)])
    const v=write&&args.verification,events=prior?.events||[]
    const retry=v&&events.find(e=>e.operationId===v.operationId)
    if(retry)requireOk(['itemId','ruleId','evidenceKey','note','result'].every(k=>v[k]===retry[k]),'操作编号已被其他验证记录占用。')
    const commit=write&&!retry
    if(commit&&args.revision!==token(prior))stale('机制库、文档或源码已变化，请刷新后再核对。')
    if(commit&&legacy)requireOk(args.migrate===true,migration.message)
    const data=commit&&!v?structuredClone(args.library):original
    if(data!==original){
      memberships(data)
      requireOk(original.items.every(old=>data.items.some(x=>x.id===old.id)),'不能在保存时移除既有对象。')
    }
    validate(data)
    if(commit&&!v&&reads.text)for(const item of data.items)for(const rule of item.rules){
      if(!rule.flow)continue
      const old=original.items.find(x=>x.id===item.id)?.rules.find(r=>r.id===rule.id)
      if(hash(old?.flow??null)!==hash(rule.flow)||old?.file!==rule.file)checkRefs(rule.flow,catalog,rule.file)
    }
    const candidates=sourcesOf(data,available,w)
    if(data!==original&&!legacy){
      for(const old of original.items){
        const item=data.items.find(x=>x.id===old.id)
        const ids=new Set([...item.sources,...item.sourceHistory||[]].map(s=>s.sourceId))
        requireOk([...old.sources,...old.sourceHistory||[]].every(s=>!s.sourceId||ids.has(s.sourceId)),'请先归档原来源，保留来源历史。')
      }
    }
    const library=evaluate(data,files,prior?.library,legacy,commit&&!v?args.confirmImplementation:null,catalog)
    const event=retry||(v?applyVerification(library,v,events):null)
    const currentVersions=sourceVersions(w,library)
    let record=prior
    if(commit){
      const next={...prior,version:2,modId,library:validate(library),events:event?[...events,event]:events}
      if(!v)next.sourceHistory=retainSourceVersions(prior?.sourceHistory?.versions,currentVersions)
      if(!legacy&&!v){
        const recent=[]
        for(const old of prior?.library?.groups||[]){
          const updated=library.groups.find(g=>g.id===old.id)
          if(hash(old)!==hash(updated??null))recent.push({before:old,at:new Date().toISOString(),ref:hash(old)})
        }
        if(recent.length){
          next.groupHistory=[]
          let bytes=0
          for(const snap of [...recent,...snapshots].slice(0,50)){
            bytes+=Buffer.byteLength(JSON.stringify(snap))
            if(bytes>1024*1024)break
            next.groupHistory.push(snap)
          }
          requireOk(next.groupHistory.length>=recent.length,'机制历史单次变更超过备份上限，请分组修改。')
        }
      }
      if(legacy){
        const backup='mechanism-library-v1-'+hash(prior).slice(0,16)
        const existing=await readRecord(root,'design',backup)
        if(existing)requireOk(hash(existing)===hash(prior),'旧版备份与当前数据不符。')
        else await writeRecord(root,'design',backup,prior)
        next.migration={from:1,backup,at:new Date().toISOString(),issues:migration.issues}
      }
      await check()
      if(hash(signature(await scan()))!==hash(signature(fileList))||hash(await readWorkspace(root))!==hash(w)||
        hash(await readRecord(root,'design','mechanism-library'))!==hash(prior))stale()
      await writeRecord(root,'design','mechanism-library',next)
      record=await readRecord(root,'design','mechanism-library')
      if(hash(record)!==hash(next))stale('写入后机制库已变化，请重新核对。')
    }
    return {library,catalog,objectOutputs:record?.objectOutputs||[],currentVersions,sourceHistory:record?.sourceHistory,groupHistory:record?.groupHistory||[],revision:token(record),candidates,files:[...files.keys()],migration:commit?null:migration,event}
  }
  return write?withWorkspaceLock(root,run):run()
}
