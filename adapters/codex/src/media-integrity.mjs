import path from 'node:path'
import {readableProjectPart} from '../../../design.js'
import {scan} from './resource-index.mjs'
import {readRecord} from './project-data.mjs'
import {visualSlots} from './visual-slots.mjs'
import {soundCueRefs} from './sound-cues.mjs'
import {inspectExport} from './test-artifacts.mjs'

const key=s=>s.normalize('NFC').toLowerCase()
const asset=/\.(?:ttf|otf|woff2?|anim|spine-json|spine-binary|png|jpe?g|webp|ogg|wav|mp3|tres|tscn|atlas|skel|gdshader|svg|res|scn)$/i
const shorten=s=>String(s??'').slice(0,1024)
const exported=p=>/^test-export\//i.test(p)

// Only scan paths discovered by enumeration. Recorded paths and res:// literals
// are lookup keys, never inputs to a filesystem read.
export async function mediaIntegrity(ctx){
 const {root,reads,local,modId,guard}=ctx
 await guard()
 const {files,refs,unreadable}=await scan(root,reads)
 const index=new Map(),issues=[],counts={files:0,bindings:0,references:0,errors:0,warnings:0}
 const report=(type,target,source,message,warning=false,line=0)=>{
  const level=warning?'warnings':'errors'
  counts[level]++
  if(issues.length<300)issues.push({type,level,path:shorten(target),source:shorten(source),line,message:shorten(message)})
 }
 for(const f of files){
  if(exported(f.path))continue
  counts.files++
  const id=key(f.path)
  if(index.has(id))report('collision',f.path,'工程目录','与 '+index.get(id).path+' 仅大小写或字符形式不同，请区分文件名。')
  else index.set(id,f)
  if(f.size===0)report('empty',f.path,'工程目录','文件为空，请替换。')
 }
 for(const p of unreadable)if(!exported(p))report('unreadable',p,'工程目录','无法读取目录或文件，单个素材上限 16 MiB。',true)
 function check(target,source,{digest,line,external=false,linked=false}={}){
  if(linked)counts.bindings++
  else counts.references++
  if(typeof target!=='string'||target.length>1024||!target.split('/').every(readableProjectPart)){
   report('invalid',target,source,'路径无效或受保护，未读取。',!linked,line)
   return
  }
  const file=index.get(key(target))
  if(!file){
   report('missing',target,source,external?'工程内未找到，请核对是否来自游戏或依赖。':'未找到文件，请恢复或更新引用。',external,line)
   return
  }
  if(target!==file.path)report('case',target,source,'请按磁盘路径填写 '+file.path,false,line)
  if(linked&&!file.digest)report('unknown',target,source,'未能核实绑定的文件内容。',true)
  else if(linked&&file.digest!==digest)report('stale',target,source,'绑定后文件内容已变化或缺少摘要，请核对后重新绑定。')
 }
 const record=async(name,fn)=>{
  try{await fn()}catch{report('record',name,'创作台记录','无法核对该记录，请检查格式、权限和所属工程。')}
 }
 const items=new Map()
 await record('mechanism-library',async()=>{
  const lib=await readRecord(root,'design','mechanism-library')
  if(!lib)return
  if(lib.modId!==modId||!Array.isArray(lib.library?.items))throw Error()
  for(const item of lib.library.items)items.set(item.id,item.name)
 })
 const binding=(ref,label)=>{
  const name=items.get(ref.itemId)
  if(ref.itemId&&!items.has(ref.itemId))report('object',ref.path,label,'绑定对象已失效，请重新选择。')
  check(ref.path,name?label+' · '+name:label,{digest:ref.digest,linked:true})
 }
 await record('resource-links',async()=>{
  const raw=await readRecord(root,'design','resource-links',{version:1,modId,links:[]})
  if(raw.version!==1||raw.modId!==modId||!Array.isArray(raw.links))throw Error()
  for(const link of raw.links)binding(link,link.purpose||'素材绑定')
 })
 await record('sound-cues',async()=>{
  for(const cue of await soundCueRefs(root,modId))binding(cue,cue.file)
 })
 await record('visual-slots',async()=>{
  const {slots,heroes}=await visualSlots({...ctx,args:{action:'b2-visual-list'}})
  for(const slot of slots){
   const portrait=slot.role==='portrait'
   const label=(portrait?'角色立绘 · '+slot.subject:'战斗特效')+' · '+slot.event
   if(portrait&&!heroes.some(h=>h.id===slot.subject))report('object',slot.path,label,'角色已失效，请重新选择。')
   binding({...slot,itemId:portrait?'':slot.subject},label)
  }
 })
 await record('resource-pending',async()=>{
  if(await readRecord(root,'records','resource-pending'))report('pending','','素材操作','请先恢复上次中断的素材操作，再重新检查。')
 })
 await record('内容预设',async()=>{
  const [drafts]=await ctx.readMediaRefs?.()||[ctx.current.drafts]
  for(const value of Object.values(drafts||{})){
   for(const item of Array.isArray(value)?value:[value]){
    if(!item||typeof item!=='object')continue
    const label='预设 · '+(item.title||item.className||item.name||'未命名')
    for(const data of [item,...Array.isArray(item.stages)?item.stages:[]]){
     for(const k of ['portrait','frame','image','icon','bigIcon','backgroundImage']){
      const p=data?.[k]
      if(typeof p==='string'&&asset.test(p))check(p.replace(/^res:\/\//i,'').replaceAll('\\','/'),label+' · '+k,{external:true})
     }
    }
   }
  }
 })
 let pck=null
 for(const source of refs){
  if(exported(source))continue
  let text
  try{({text}=await reads.text(source))}
  catch{report('unreadable',source,'引用扫描','文本无法读取或超过 512 KiB，未检查内部路径。',true);continue}
  if(source===modId+'.json'){
   try{
    const data=JSON.parse(text.replace(/^\uFEFF/,''))
    if(data?.id===modId&&typeof data.has_pck==='boolean')pck=data.has_pck
   }catch{/* Report incomplete manifest evidence below. */}
  }
  const atlas=/\.atlas$/i.test(source)
  let line=0
  for(const raw of text.split(/\r?\n/)){
   line++
   if(atlas){
    if(/\.(?:png|jpe?g|webp)$/i.test(raw.trim()))check(path.posix.join(path.posix.dirname(source),raw.trim()),source,{line})
    continue
   }
   if(/^\s*(?:\/\/|#|;)/.test(raw))continue
   for(const [,p] of raw.matchAll(/["']res:\/\/([^"'\r\n]{1,1024})["']/gi)){
    if(!asset.test(p)||/[{}$%]/.test(p))continue
    check(p,source,{line,external:key(p.split('/')[0])!==key(modId)})
   }
  }
 }
 const compile=await local.compile.get(root)
 const result=compile?.passed===true?await inspectExport(ctx.current,compile):null
 const exportCheck={pck,verified:result?.artifactCurrent===true,
  reason:result?.reason||(!result?'尚无成功编译记录，无法比对独立导出目录。':'独立导出文件已与编译记录及清单核对。')}
 if(exportCheck.verified){
  const checked=result.files.some(f=>f.name===modId+'.pck')
  if(checked!==pck){exportCheck.verified=false;exportCheck.reason='清单状态不一致，请重新检查。'}
 }
 await guard()
 return {counts,issues,exportCheck}
}
