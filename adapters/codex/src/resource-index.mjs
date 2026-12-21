import {organize,readCollections} from './media-collections.mjs'
import {energyScene} from './energy-inspect.mjs'
import {artRoles} from './art-roles.mjs'
import {visualRefs} from './visual-slots.mjs'
import {soundCueRefs} from './sound-cues.mjs'
import {inspectResource} from './resource-inspection.mjs'
import {createHash,randomUUID} from 'node:crypto'
import {readdir} from 'node:fs/promises'
import path from 'node:path'
import {readableProjectPart} from '../../../design.js'
import {revision,stale,withWorkspaceLock} from './review-store.mjs'
import {readRecord,writeRecord} from './project-data.mjs'
const sha=x=>createHash('sha256').update(x).digest('hex')
const types={'spine-json':'Spine','spine-binary':'Spine',ttf:'字体',otf:'字体',woff:'字体',woff2:'字体',anim:'动画',png:'图片',jpg:'图片',jpeg:'图片',webp:'图片',ogg:'音频',wav:'音频',mp3:'音频',tres:'资源',tscn:'场景',atlas:'Spine',skel:'Spine',gdshader:'着色器',gdshaderinc:'着色器',svg:'图片',res:'资源',scn:'场景'}
const ext=p=>p.split('.').pop().toLowerCase()
import {resourceBatch,imageType} from './resource-batch.mjs'
import {audioType,audioMime} from './resource-audio.mjs'
const maxAudio=16*1024*1024
const chunkSize=384*1024 // divisible by three, concatenated base64 needs no intermediate padding
export async function scan(root,reads){
 const files=[],unreadable=[],refs=[],dirs=[],duplicates=new Map()
 async function walk(folder,relative){
  for(const e of await readdir(folder,{withFileTypes:true})){
   if(e.isSymbolicLink()||!readableProjectPart(e.name))continue
   const p=relative+e.name
   if(e.isDirectory()){
    try{const dir=await reads.resolve(p,true);dirs.push(p);await walk(dir,p+'/')}catch{unreadable.push(p)}
   }else if(e.isFile()){
    const suffix=ext(p),type=Object.hasOwn(types,suffix)?types[suffix]:/\/localization\/.*\.json$/i.test(p)?'本地化':''
    if(type){
     try{
      const data=await reads.bytes(p,16*1024*1024),digest=sha(data)
      duplicates.set(digest,(duplicates.get(digest)||0)+1)
      files.push({path:p,type,digest,size:data.length,...(imageType(data)==='png'&&data.length>=24?{width:data.readUInt32BE(16),height:data.readUInt32BE(20)}:{})})
     }catch{unreadable.push(p);files.push({path:p,type,unknown:true})}
    }
    if(['cs','tscn','tres','gd','json','godot','atlas','gdshader','gdshaderinc','anim'].includes(suffix))refs.push(p)
   }
  }
 }
 await walk(root,'')
 return {files:files.map(f=>({...f,duplicate:duplicates.get(f.digest)>1})).sort((a,b)=>a.path.localeCompare(b.path)),refs,unreadable,dirs}
}
const resourceKey=p=>p.replaceAll('\\','/').replace(/^res:\/\//i,'').replace(/^(?:\.\/|\/)+/,'').normalize('NFC').toLowerCase()
async function contentRefs(ctx,paths){
 const [drafts,buffers,revisions]=await ctx.readMediaRefs?.()||[ctx.current?.drafts,[],[]]
 const known=new Map([...paths.keys()].map(p=>[resourceKey(p),p]))
 const hits=new Map()
 const collect=(entry,kind,tab)=>{
  const title=entry?.title||entry?.className||entry?.name||'未命名'
  const id=typeof entry?.uid==='string'&&entry.uid
  const direct=tab&&id&&['cards','powers','relics','potions','events','enchantments'].includes(tab)
  const media=new Set([entry?.portrait,entry?.frame,entry?.image,entry?.icon,entry?.bigIcon,entry?.backgroundImage,
   ...(Array.isArray(entry?.stages)?entry.stages.map(s=>s?.backgroundImage):[])].filter(s=>typeof s==='string').map(resourceKey))
  const stack=[entry]
  while(stack.length){
   const value=stack.pop()
   if(value&&typeof value==='object')stack.push(...Object.values(value))
   else if(typeof value==='string'){
    const file=known.get(resourceKey(value))
    if(!file)continue
    if(!hits.has(file))hits.set(file,new Map())
    const ref=direct&&media.has(resourceKey(value))?{tab,id,title}:null
    hits.get(file).set(JSON.stringify([kind,title,id]),{file:kind+' · '+title,...ref})
   }
  }
 }
 for(const [k,v] of Object.entries(drafts||{})){
  if(Array.isArray(v))for(const entry of v)collect(entry,'预设 '+k,k)
  else if(v&&typeof v==='object')collect(v,'预设 '+k)
 }
 for(const b of [...buffers||[],...revisions||[]])collect(b.value||b,'本机草稿')
 // A scanner may infer an image from a class name without a path literal.
 // Include both resolved assets and newly imported conventional candidates.
 const names=new Map()
 for(const p of paths.keys()){
  const base=path.posix.basename(resourceKey(p))
  if(!base.endsWith('.png'))continue
  if(!names.has(base))names.set(base,[])
  names.get(base).push(p)
 }
 for(const tab of ['cards','relics','powers','potions','events','characters','enchantments']){
  for(const model of ctx.current?.project?.[tab]||[]){
   const {title,className,image,imageResPath,portrait,background,backgroundImage,frame,icon,bigIcon}=model
   collect({title,className,image,imageResPath,portrait,background,backgroundImage,frame,icon,bigIcon},'扫描 '+tab)
   if(className&&!model.imageExists){
    for(const candidate of names.get(resourceKey(className+'.png'))||[])collect({title,className,candidate},'同名图片候选 '+tab)
   }
  }
 }
 return [...hits.entries()].map(([file,labels])=>[file,[...labels.values()]])
}
export async function resources(ctx){
 const {root,modId,args,guard,reads}=ctx
 const batch=resourceBatch(ctx)
 const load=async()=>{
  const raw=await readRecord(root,'design','resource-links',{version:1,modId,links:[]})
  if(raw.version!==1||raw.modId!==modId||!Array.isArray(raw.links))throw Error('资源记录与当前工程不匹配。')
  const lib=await readRecord(root,'design','mechanism-library')
  const items=lib?.modId===modId?lib.library.items.map(({id,name,kind})=>({id,name,kind,kindName:lib.library.types?.find(t=>t.id===kind)?.name||kind})):[]
  const {files,refs,unreadable,dirs}=await scan(root,reads)
  let collections,collectionsError
  try{collections=await readCollections(root,modId)}catch{collectionsError='素材分组记录不可用。请检查 .modstudio/design/media-collections.json，未覆盖原记录。'}
  const paths=new Map(files.map(f=>[f.path,f]))
  for(const row of raw.links)if(!paths.has(row.path)){
   const missing={path:row.path,missing:true,type:'缺失'}
   files.push(missing);paths.set(row.path,missing)
  }
  const cueRefs=[...await soundCueRefs(root,modId),...(await visualRefs(root,modId)).map(x=>({...x,visual:true}))]
  const keys=new Map([...paths.keys()].map(k=>[resourceKey(k),k]))
  const usedMap=new Map(await contentRefs(ctx,paths))
  for(const cue of cueRefs){
   const p=keys.get(resourceKey(cue.path))||cue.path
   if(!paths.has(p)){
    const missing={path:p,missing:true,type:'缺失'}
    files.push(missing);paths.set(p,missing);keys.set(resourceKey(p),p)
   }
   if(!usedMap.has(p))usedMap.set(p,[])
   usedMap.get(p).push({file:cue.file,cue:!cue.visual,visual:!!cue.visual,version:cue.version,volume:cue.volume,range:cue.range,
    itemId:cue.itemId,stale:paths.get(p).digest!==cue.digest})
  }
  const status=await batch.status()
  const used=[...usedMap]
  return {...status,files,refs,unreadable,items,raw,paths,dirs,collections,collectionsError,used:new Map(used),revision:revision(root,[modId,raw,items,files,status.undo,status.pending,used,dirs,collections,collectionsError])}
 }
 const {action}=args
 if(action==='b2-resource-chunk'){
  const {path:file,digest,offset}=args
  if(typeof file!=='string'||!file.split('/').every(readableProjectPart)||!Object.hasOwn(audioMime,ext(file))||
     !Number.isSafeInteger(offset)||offset<0||offset>=maxAudio||offset%chunkSize||
     typeof digest!=='string'||!/^[a-f0-9]{64}$/.test(digest))throw Error('音频路径、摘要或分段位置无效。')
  // Read only the chosen file and pin every reply to the digest from detail.
  const bytes=await reads.bytes(file,maxAudio)
  if(sha(bytes)!==digest||offset>=bytes.length||audioType(bytes)!==ext(file))stale('音频已变化或格式不支持，请重新扫描。')
  await guard()
  const next=Math.min(offset+chunkSize,bytes.length)
  return {content:bytes.toString('base64',offset,next),next,done:next===bytes.length}
 }
 if(action==='b2-resource-list'){
  const {files,items,unreadable,raw,revision,undo,blocked,dirs,collections,collectionsError}=await load()
  return {files,items,unreadable,links:raw.links,revision,undo,blocked,dirs,groups:collections?.groups||[],collectionsError}
 }
 if(action==='b2-resource-roles'){
  const state=await load()
  if(state.revision!==args.revision)stale()
  const report=await artRoles(state.files,state.refs,reads)
  await guard()
  return {report}
 }
 if(action==='b2-resource-preview'){
  const state=await load()
  if(args.revision!==state.revision)stale()
  if(args.retain===true)return batch.retain(state)
  return (await batch.plan(state,args.undo===true)).preview
 }
 if(action==='b2-resource-detail'){
  const {paths,refs,unreadable,revision,used}=await load()
  if(args.revision!==revision)stale()
  const file=paths.get(args.path)
  if(!file)stale()
  const uses=[...used.get(file.path)||[]]
  for(const p of refs){
   if(p===file.path)continue
   try{
    const {text}=await reads.text(p)
    const line=text.split(/\r?\n/).findIndex(l=>l.includes(file.path)||l.includes(path.basename(file.path)))
    if(line>=0)uses.push({file:p,line:line+1})
   }catch{unreadable.push(p)}
  }
  let preview
  if(file.size&&file.size<=1048576&&file.type==='图片'){
   const data=await reads.bytes(file.path,1048576),type=imageType(data)
   if(type&&sha(data)===file.digest)preview='data:image/'+type+';base64,'+data.toString('base64')
  }
  let audio,audioInfo
  if(file.size&&file.size<=maxAudio&&file.type==='音频'){
   const bytes=await reads.bytes(file.path,maxAudio)
   if(sha(bytes)!==file.digest)stale()
   const format=audioType(bytes)
   if(format&&format===ext(file.path)){
    const mime=audioMime[format]
    audioInfo={mime,size:bytes.length,digest:file.digest}
    if(bytes.length<=1048576)audio='data:'+mime+';base64,'+bytes.toString('base64')
   }
  }
  const notes=await inspectResource(file,paths,refs,reads)
  if(file.type==='音频'&&!audioInfo)notes.push(file.unknown?'无法读取或超过 16 MiB 的试听上限。':'音频格式不支持、损坏或扩展名不符。')
  let dial
  if(file.digest&&/\.tscn$/i.test(file.path)&&file.size<=524288){
   const bytes=await reads.bytes(file.path,524288)
   if(sha(bytes)!==file.digest)stale()
   dial=energyScene(bytes.toString('utf8'),file.path)
   await guard()
  }
  return {...(dial?{dial}:{}),preview,audio,audioInfo,notes,uses,unreadable:[...new Set(unreadable)]}
 }
 return withWorkspaceLock(root,async()=>{
  await guard()
  const state=await load()
  const {raw,paths,revision,items}=state
  if(args.revision!==revision||args.confirm!==true)stale('请重新核对工程和资源清单。')
  if(action==='b2-resource-organize')return organize(ctx,state)
  if(action==='b2-resource-retain')return batch.retain(state,true)
  if(action==='b2-resource-import'||action==='b2-resource-undo')return batch.apply(state,action==='b2-resource-undo')
  if(state.pending)stale('请先恢复未完成的资源操作。')
  if(action!=='b2-resource-bind')throw Error('未知资源操作。')
  const {itemId,purpose}=args
  if((!args.remove&&!items.some(x=>x.id===itemId))||typeof purpose!=='string'||!purpose.trim()||purpose.length>120)throw Error('选择当前对象并填写用途。')
  const existing=raw.links.find(l=>l.itemId===itemId&&l.purpose===purpose.trim())
  const target=paths.get(args.path)
  if(!args.remove&&!target?.digest)throw Error('无法核对资源。')
  if(existing)raw.links.splice(raw.links.indexOf(existing),1)
  if(!args.remove)raw.links.push({id:existing?.id||randomUUID(),itemId,purpose:purpose.trim(),path:target.path,digest:target.digest})
  await guard()
  await writeRecord(root,'design','resource-links',raw)
  return {saved:true}
 })
}
