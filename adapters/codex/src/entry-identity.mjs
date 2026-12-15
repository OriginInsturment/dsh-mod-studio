import {implementationPathIndex,resolveImplementationPath} from '../../../design.js'
import {readWorkspace,stale,hash} from './review-store.mjs'
import {sourceRange,sourceStatus,workspace} from './shell/design-model.mjs'
import {checkedPath,fingerprint,optionalText,ownership,readExact} from './entry-transaction.mjs'

const sources={character:'character',cards:'card',relics:'relic',powers:'power',potions:'potion',events:'event',enchantments:'enchantment'}
const termKinds=['keywords','tips','variables']
const otherKinds=['monster','monsterRule','orb','ancient','mechanism']
const localeNames={character:'characters',keywords:'card_keywords',tips:'static_hover_tips',variables:'static_hover_tips',orb:'orbs',ancient:'ancients',monster:'monsters'}
const clean=s=>typeof s==='string'?s.replaceAll('\\','/'):''
const list=v=>Array.isArray(v)?v:[]
const blocked=()=>{throw Error('未找到唯一的当前工程定义，无法确定写入位置。请重新扫描或核对关联。')}
export function identity(ref){
  if(!ref||!(ref.kind==='file'||Object.hasOwn(sources,ref.kind)||termKinds.includes(ref.kind)||otherKinds.includes(ref.kind)))blocked()
  return hash([ref.kind,ref.subtype,ref.uid,ref.docId,ref.designId,ref.namespace,ref.className,ref.key,clean(ref.file)])
}
export function findDesign(w,ref){
  const matches=w.items.filter(i=>i.id===ref.designId&&(!ref.docId||i.docId===ref.docId)&&i.kind===ref.kind)
  if(matches.length!==1)blocked()
  const item=matches[0],doc=w.docs.find(d=>d.id===item.docId)
  if(!doc||doc.referenceOnly||sourceStatus(w,item)!=='已核对')stale('关联原文已失效，请回到设计文档核对。')
  const range=sourceRange(doc,item)
  if(!range)blocked()
  return {item,doc,range}
}
export async function designBinding(root,ref){
  const w=workspace(await readWorkspace(root))
  return {...findDesign(w,ref),w}
}
function presetFor(current,kind,name){
  const d=current.drafts||{}
  return (kind==='character'?[d.character,...list(d.characters)]:list(d[kind])).some(x=>x&&x.className===name)
}
const termsOf=(current,ref)=>list(current.project.keywordLibrary?.[ref.kind]).filter(t=>{
  if(t.source!=='mod'||!ref.key)return false
  const name=t.holder&&t.field?t.holder+'.'+t.field:undefined
  return [t.locKey,t.key,t.code,name].includes(ref.key)
})
// Resolve the selected implementation from the engine, never from a predicted
// generated path, display name, or list of files supplied by the renderer.
export async function implementation(current,ref,reads,{analysis=false}={}){
  identity(ref)
  const {root,project,scan}=current,kind=ref.kind
  const paths=ref.file?implementationPathIndex((await reads.fileList()).files):new Map()
  const file=ref.file?resolveImplementationPath(paths,ref.file):''
  if(ref.file&&!file)blocked()
  const entries=list(scan?.items)
  let name=ref.className,term,namespace=ref.namespace
  if(kind==='file'){
    if(!analysis||!file||!/\.(cs|gd)$/i.test(file)||ref.designId||ref.docId)blocked()
    return {kind,file}
  }
  if(termKinds.includes(kind)){
    const match=termsOf(current,ref)
    if(match.length!==1)blocked()
    term=match[0]
    if(clean(term.file)!==file)blocked()
    name=term.className||term.holder
    namespace=term.namespace
  }
  if(!file&&(!term||analysis))blocked()
  if(file){
    if(!/\.(cs|gd)$/i.test(file)||!analysis&&!/\.cs$/i.test(file))blocked()
    if(!file.startsWith('Scripts/')&&!otherKinds.includes(kind))blocked()
  }
  if(otherKinds.includes(kind)){
    if(ref.designId){
      const {item,w}=await designBinding(root,ref)
      if(!list(item.files).some(f=>resolveImplementationPath(paths,f)===file))blocked()
      if(!analysis&&kind==='mechanism'&&w.items.some(x=>x.id!==item.id&&x.kind==='mechanism'&&list(x.files).some(f=>resolveImplementationPath(paths,f)===file)))
        throw Error('此实现被多个机制共用，无法独立修改参数。')
      if(item.className&&name&&item.className!==name)blocked()
      name=item.className||name
    }else if(kind==='mechanism'||kind==='monsterRule')blocked()
    if(kind!=='mechanism'&&kind!=='monsterRule'){
      const candidates=(await reads.fileList()).files.filter(x=>x.kind===kind&&x.path===file)
      if(candidates.length!==1||name&&candidates[0].className!==name)blocked()
      name=candidates[0].className
    }
  }
  if(file){
    const match=entries.filter(x=>clean(x.file)===file&&(!name||x.className===name))
    if(analysis&&!match.length&&!Object.hasOwn(sources,kind)&&ref.designId)return {...ref,file,className:name,namespace}
    if(match.length!==1)blocked()
    const row=match[0]
    if(Object.hasOwn(sources,kind)&&![kind,sources[kind]].includes(row.kind))blocked()
    if(namespace&&namespace!==row.namespace)blocked()
    name=row.className
    namespace=row.namespace
    if(!analysis&&entries.filter(x=>x.className===name).length!==1)blocked()
    if(!analysis&&row.abstract)blocked()
    if(!analysis&&row.isGenerated&&(!Object.hasOwn((await ownership(root)).files,file)||!presetFor(current,kind,name)))
      throw Error('此文件的生成归属与预设无法核对。')
  }
  const displayed=list(project[kind==='character'?'characters':kind]).find(i=>i.className===name&&clean(i.file)===file)
  return {kind:kind==='variables'&&!file?'tips':kind,file,namespace,className:name,
    projectNamespace:project.namespace,library:project.library,localizationKey:displayed?.localizationKey,
    key:term?.locKey||term?.key,varKey:term?.key,subtype:ref.subtype,...(kind==='mechanism'?{files:[file]}:{})}
}
// Build an evidence chain from the fresh project scan, never from a supplied
// class/file list. The syntax reader separately proves constructor forwarding.
function cardAncestors(scan,ref){
  const items=list(scan?.items)
  const parents=[],seen=new Set([ref.file])
  let cursor=items.find(i=>clean(i.file)===ref.file&&i.className===ref.className)
  while(cursor?.base){
    const candidates=items.filter(i=>i.className===cursor.base)
    if(['CustomCardModel','ModCardTemplate','CardModel'].includes(cursor.base))
      return candidates.length?null:parents
    if(candidates.length!==1||parents.length>=8)return null
    const next=candidates[0],file=clean(next.file)
    if(seen.has(file)||!next.abstract||next.namespace!==ref.namespace||
      !file.startsWith('Scripts/')||!file.endsWith('.cs'))return null
    parents.push(file)
    seen.add(file)
    cursor=next
  }
  return null
}
export async function sourceBinding(current,ref,reads,contentPath){
  const {project,root}=current
  const actual=await implementation(current,ref,reads)
  const {kind,file,className}=actual
  const manifest=await ownership(root)
  const files={},warnings=[]
  const add=async name=>{
    const dest=await checkedPath(root,name)
    if(await contentPath(dest,root)!==dest)blocked()
    files[name]=await readExact(root,name)
  }
  if(file){
    await add(file)
    if(kind==='cards'){
      const parents=cardAncestors(current.scan,actual)
      const allowed=new Set(parents?.length?(await reads.fileList()).files.map(i=>i.path):[])
      if(!parents||parents.some(p=>!allowed.has(p))){
        actual.unverifiedParent=true
        warnings.push('无法确认这张牌的继承关系，代码字段仅供查看。')
      }else{
        actual.baseFiles=parents
        for(const parent of parents)await add(parent)
      }
    }
    const expected=manifest.files[file]
    const generated=expected||list(current.scan?.items).some(x=>clean(x.file)===file&&x.isGenerated)
    if(generated){
      if(!expected||!presetFor(current,kind,className))throw Error('生成文件缺少可核验的原预设或归属，请先恢复预设。')
      warnings.push(fingerprint(files[file])===expected?'源码由预设管理，仅列出可独立修改的文案。':'文件有手工改动。仅修改已选字段，不重新登记生成归属。')
    }
  }
  const locale=(localeNames[kind]||kind)+'.json'
  // The game converts both FogLight and Fog_Light to FOG_LIGHT. A unique
  // declaration alone cannot authorize editing a shared localization key.
  const normalize=name=>String(name||'').replace(/([a-z0-9])([A-Z])/g,'$1_$2').replace(/[^A-Za-z0-9]+/g,'_').replace(/^_+|_+$/g,'').toUpperCase()
  if(className&&!termKinds.includes(kind)&&list(current.scan?.items).filter(x=>normalize(x.className)===normalize(className)).length>1){
    warnings.push('多个类型对应同一语言键，已锁定本地化文案。')
    return {files,actual,manifest,warnings}
  }
  for(const raw of list(project.localizationFiles)){
    const name=clean(raw),parts=name.split('/')
    if(parts.length!==4||parts[0]!==project.modId||parts[1]!=='localization'||!/^[a-z]{2,3}$/i.test(parts[2])||parts[3]!==locale)continue
    await add(name)
  }
  if(Object.keys(files).length===0)blocked()
  return {files,actual,manifest,warnings}
}
export function protectedField(field,manifest,files,current,ref){
  if(manifest.files[field.file]&&fingerprint(files[field.file])===manifest.files[field.file])return '此文件由预设管理，请编辑原预设。'
  const owned=manifest.localization?.[field.file]
  if(!owned)return false
  const key=field.key.split(':').slice(2).join(':')
  const reason='此语言键由生成器管理或无法证明归属。'
  if(!key||Array.isArray(owned))return reason
  if(!Object.hasOwn(owned,key))return false
  if(!ref.className||!presetFor(current,ref.kind,ref.className))return reason
  const value=JSON.parse(files[field.file].replace(/^\uFEFF/,''))[key]
  return !owned[key]?.hash||typeof value!=='string'||hash(value)===owned[key].hash?reason:false
}

// Old engine's code-only removal accepts a marker as ownership. Require the
// actual last-generated digest too; a later manual edit never renews it.
export async function guardDestructive(current,args){
  const card=args.action==='delete-card'
  if(typeof args.className!=='string'||!/^[A-Za-z_]\w*$/.test(args.className)||args.className!==args.className.trim())blocked()
  if(card&&args.code===false)return
  const {root}=current
  const manifest=await ownership(root)
  const rows=list(current.scan?.items).filter(i=>i.className===args.className&&
    (card?['card','cards']:['character','characters']).includes(i.kind))
  if(rows.length!==1)blocked()
  for(const row of rows){
    const file=clean(row.file)
    const expected=manifest.files[file]
    if(!expected||fingerprint(await readExact(root,file))!==expected)
      throw Error('原文件有手工改动或缺少生成归属，禁止直接删除或替换。')
  }
}
export async function ensureNoSync(root){
  if(await optionalText(root,'.modstudio/sync-journal.json')!==null)stale('请先恢复工程写入记录。')
}
