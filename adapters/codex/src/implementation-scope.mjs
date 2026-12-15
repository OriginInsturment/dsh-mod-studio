import {basename} from 'node:path/posix'
import {safe} from './entry-materials.mjs'
import {parseClass} from './entry-csharp.mjs'
import {designBinding} from './entry-identity.mjs'
import {ownership,optionalText} from './entry-transaction.mjs'
import {currentCode,implementationFile} from './implementation-files.mjs'
import {hash,stale,readWorkspace} from './review-store.mjs'
import {hasInsights,linkedRules} from './insight-handoff.mjs'
import {rulesForItem} from './rule-evidence.mjs'
import {dependencyIndex,impact} from './rule-dependencies.mjs'
import {implementationPrompt} from './implementation-diff.mjs'

const unavailable=()=>stale('文件、预设或来源已变化，请刷新并重新核对 AI 写入范围。')
const one=items=>{if(items.length!==1)unavailable();return items[0]}
const clean=s=>typeof s==='string'?s.replaceAll('\\','/'):''
const filtered=(items,name)=>items.filter(i=>i.className===name)
// The shared design omits preset IDs. Resolve local bindings again for each
// preview, send and apply. A preset may have been renamed since import.
export function designFileOwners(current,tools,w,file,generated=false){
  const path=file.toLowerCase()
  const rows=current.scan.items.filter(row=>clean(row.file).toLowerCase()===path)
  const names=new Set(rows.map(row=>row.className?.toLowerCase()).filter(Boolean))
  const uids=new Set(rows.map(row=>row.uid).filter(Boolean))
  // Generated targets follow <className>.cs even before the first scan.
  if(generated||!names.size)names.add(basename(path,'.cs'))
  const matches=name=>typeof name==='string'&&names.has(name.toLowerCase())
  const {drafts,ledger}=tools
  const presets=['characters','cards','powers','relics','events','potions','enchantments'].flatMap(key=>drafts?.[key]??[])
  if(drafts?.character)presets.push(drafts.character)
  for(const p of presets)if(p?.uid&&matches(p.className))uids.add(p.uid)
  for(const row of ledger?.pending??[])if(row.id&&matches(row.preset?.className))uids.add(row.id)
  const bound=new Set((ledger?.bindings??[]).filter(b=>matches(b.className)||b.uid&&uids.has(b.uid)).map(b=>b.designId))
  return w.items.filter(i=>bound.has(i.id)||matches(i.className)||matches(i.candidate?.preset?.className)||
    i.files?.some(f=>clean(f).toLowerCase()===path))
}
function affectedTarget(current,tools,w,affected,target,file){
  if(target.mode==='mechanism'&&affected.has(target.mechanism.id))return true
  return designFileOwners(current,tools,w,file,target.mode==='sync').some(i=>affected.has(i.id))
}
export async function implementationShape(text){
  const shape=await parseClass(text,{kind:'implementationDiff',className:''})
  if(shape.error||!shape.name||!shape.header||!shape.structure)throw Error(shape.error||'无法核对目标 C# 类型。')
  const {structure,...identity}=shape
  return {structure:hash(structure),identity:hash(identity)}
}
function excerpt(value,max){
  if(value==null)return ''
  if(typeof value!=='string'||value.length>max||!value.isWellFormed()||value.includes('\0'))
    throw Error('材料过长或格式无效，请检查后重试。')
  return value.trim()
}

// A generator conflict can be a concrete tracked path, or a class colliding
// with an author-owned file. For the latter generate a comparison in memory
// only, without changing ownership, drafts, or the engine's actual scan.
async function generatedReference(current,target,tools){
  const {root,scan,project}=current,{file,syncToken}=target
  const inspected=await tools.invoke('sync-inspect',{projectRoot:root})
  if(!syncToken||inspected.token!==syncToken)unavailable()
  const rows=[...inspected.changes.filter(c=>c.type!=='remove'),...inspected.conflicts]
  const direct=rows.find(r=>r.path===file&&!r.key)
  if(direct){
    const result=await tools.invoke('preview-generation',{projectRoot:root,includeContent:true})
    const row=result.files.find(r=>r.path===file)
    if(row&&Buffer.byteLength(row.content)!==row.bytes)unavailable()
    if(!row&&!direct.reason)unavailable()
    return row?.content
  }
  const conflict=one(inspected.conflicts.filter(c=>c.reason==='class-already-exists'&&
    scan.items.some(i=>i.className===c.path&&!i.isGenerated&&clean(i.file)===file)))
  const match=one(filtered(scan.items,conflict.path))
  const compare=tools.engine.previewGeneration(project,tools.drafts,
    {...scan,items:scan.items.filter(i=>i!==match)},{includeContent:true})
  return one(compare.files.filter(r=>basename(r.path)===conflict.path+'.cs')).content
}

async function skeleton(current,target,tools){
  const {className,namespace,mechanism:m,directory}=target
  if(!m?.id||!m.docId||directory!=='Scripts/Mechanisms'||typeof className!=='string'||
    !/^[A-Za-z_]\w{0,79}$/.test(className)||typeof namespace!=='string'||namespace.length>160||
    !/^[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*$/.test(namespace))unavailable()
  const {item}=await designBinding(current.root,{kind:'mechanism',designId:m.id,docId:m.docId})
  if(item.files?.length||!item.excerpt||m.name!==item.name||m.excerpt!==item.excerpt||
     /[\r\n]/.test(item.name)||filtered(current.scan.items,className).length)unavailable()
  const file=implementationFile(directory+'/'+className+'.cs')
  if(await currentCode(current.root,file)!==null)unavailable()
  const args={className,namespace,directory,mechanism:{name:item.name,excerpt:item.excerpt},projectRoot:current.root}
  const plan=await tools.invoke('mechanism-plan',args)
  if(plan.exists||plan.path!==file||!plan.content)unavailable()
  return {file,base:plan.content,context:item.excerpt}
}

export async function captureImplementation(current,{target,instruction,desktop=false},tools){
  const {root,project}=current
  const materials=[]
  let file,base,before,context,reference,linked
  if(target?.mode==='mechanism'){
    ;({file,base,context}=await skeleton(current,target,tools))
    before=null
  }else{
    if(!['source','sync'].includes(target?.mode))unavailable()
    file=implementationFile(target.file)
    before=await currentCode(root,file)
    if(before!==null&&!(await tools.reads.fileList()).files.some(x=>x.path===file))unavailable()
    if(target.mode==='source'){
      if(target.binding){
        const {item,doc}=await designBinding(root,target.binding)
        if(item.excerpt!==target.binding.excerpt||!item.files?.map(clean).includes(file))unavailable()
        linked=hash([item,doc])
      }
      context=excerpt(target.context,12000)
      if(!context&&!instruction)throw Error('请填写需要实现的效果或冲突取舍。')
      if(before===null)unavailable()
    }else reference=await generatedReference(current,target,tools)
    base=before??reference
    if(!base)unavailable()
    if(!instruction&&!context&&(!reference||reference===before||before===null))
      throw Error('请说明需要 AI 实现的特殊逻辑。普通改动请直接使用本地写入。')
  }
  if(!tools.reviewedBatch){
    const w=await readWorkspace(root)
    const complex=w?.items?.filter(hasInsights)??[]
    if(complex.length){
      const docs=new Map(w.docs.map(d=>[d.id,d]))
      const linked=w.items.map(i=>linkedRules(i,rulesForItem(docs.get(i.docId),i)))
      const {edges}=dependencyIndex(linked)
      const affected=new Set(impact(edges,complex.map(i=>i.id)).flat())
      if(affectedTarget(current,tools,w,affected,target,file))
        throw Error('此文件关联复杂规则，请从机制复核的 AI 实现计划核对后发送。')
    }
  }
  if(current.scan.items.some(i=>clean(i.file)===file&&['pool','cardPool','relicPool','potionPool'].includes(i.kind)))
    throw Error('池类由本地管理，不能通过 AI 写入。')
  const add=(label,text)=>materials.push({label,text:safe(text)})
  add(before===null?'待新建 · 本地生成的 C# 基础代码':'现有 C# 源码 · 以此为准',base)
  if(reference&&reference!==base)add('本地预设生成版本 · 仅作合并参考',reference)
  if(context)add(target.mode==='mechanism'?'机制设计原文':'本次参考内容',context)
  const meta='Mod: '+project.modId+'；框架: '+(project.library||'未知')+'；版本: '+(project.gameVersion||'未知')
  add('工程信息',meta)
  if(instruction)add('本次实现要求',instruction)
  if(materials.reduce((sum,m)=>sum+m.text.length,0)>150000)throw Error('材料总计超过 15 万字，请缩小范围。')
  const manifest=await ownership(root)
  if(before===null&&Object.hasOwn(manifest.files,file))stale('该文件原由创作台管理，请先恢复已删除的原件。')
  const definition=project.modJsonFile?await optionalText(root,clean(project.modJsonFile)):null
  const stamp=hash([root,project.modId,project.namespace,definition,manifest,tools.drafts,file,before,materials,target,tools.revisions,linked])
  return {file,base,before,materials,stamp,ownedHash:manifest.files[file],prompt:implementationPrompt(materials,desktop)}
}
