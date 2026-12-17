import path from 'node:path'
import {mkdir,realpath} from 'node:fs/promises'
import {readRecord} from './project-data.mjs'
import {revision,stale,withWorkspaceLock} from './review-store.mjs'
import {fingerprint,optionalText,ownership,transactions} from './entry-transaction.mjs'
import {parseClass} from './entry-csharp.mjs'
import {audioType} from './resource-audio.mjs'
import {readCues} from './sound-cues.mjs'
import {example,renderSound} from './sound-runtime.mjs'

const file='Scripts/StudioSoundEvents.cs'
const same=p=>p.toLowerCase()===file.toLowerCase()
const hash=text=>text===null?null:fingerprint(text)

async function verifyCues({root,modId,reads},library){
 const {cues}=await readCues(root,modId)
 if(cues.length>1000)throw Error('音频事件超过 1000 条，请减少后再生成。')
 const files=new Map()
 for(const c of cues){
  if(c.itemId&&!library?.items?.some(i=>i.id===c.itemId))stale('音频关联对象失效 · '+c.target)
  if(!files.has(c.path)){
   const meta={}
   try{
    const bytes=await reads.bytes(c.path,16*1024*1024)
    const format=audioType(bytes,meta)
    if(!format||format!==c.path.split('.').pop().toLowerCase()||
       path.relative(root,await realpath(path.join(root,c.path))).split(path.sep).join('/')!==c.path)
     stale()
    if(format==='ogg'&&bytes.toString('ascii',27+bytes[26],35+bytes[26])==='OpusHead')
     throw Error('Opus')
    files.set(c.path,{duration:meta.duration,digest:fingerprint(bytes)})
   }catch(e){
    throw Error((e.message==='Opus'?'请将 Opus 转为 Ogg Vorbis':'请检查文件、格式和路径大小写')+' · '+c.path)
   }
  }
  const {digest,duration}=files.get(c.path)
  if(c.digest!==digest)stale('音频已变化，请重新绑定 · '+c.path)
  if(c.loop&&(!Number.isFinite(duration)||c.start>=duration||c.end!==null&&
    (c.end>duration||Math.fround(c.end)<=Math.fround(c.start))))stale('请核对循环范围 · '+c.target)
 }
 return cues
}

export async function soundOutput(ctx){
 const {root,modId,args,local,current,reads,guard}=ctx
 const key='sound-output:'+modId
 const tx=transactions({get:r=>local.projectOps.get(r,key),save:(r,data)=>local.projectOps.save(r,key,data)})
 async function run(){
  await guard()
  const state=await tx.status(root,modId)
  const op=state.pending||state.history[0]
  if(op&&(op.changes.length!==1||op.changes[0].file!==file))stale('音频恢复记录不匹配。')
  const previous=op?.changes[0]
  const undo=args.undo===true
  if(state.pending&&!undo)stale('请先通过「撤销上次生成」恢复中断写入。')
  if(await readRecord(root,'records','resource-pending'))stale('请先恢复未完成的素材操作。')
  if(await local.sourceDraft.get(root,JSON.stringify([modId,file]))||
    (await local.sourceDraft.get(root,'journal:'+modId+':'+file))?.pending)stale('请先处理本机草稿或中断的保存。')
  const manifest=await ownership(root),record=await readRecord(root,'design','mechanism-library')
  if(['files','standalone','released','localization'].some(k=>Object.keys(manifest[k]||{}).some(same))||
    record?.objectOutputs?.some(o=>same(o.file)))stale('文件已由其他生成器管理。')
  const before=await optionalText(root,file)
  if(undo){
   if(!op)throw Error('本机暂无可撤销的音频代码。')
   if(before!==previous.after&&(!state.pending||before!==previous.before))stale('文件已手改或缺失，未覆盖。')
   const stamp=revision(root,['undo',state,before])
   if(!args.confirm)return {file,stamp,before,text:previous.before,recovering:!!state.pending}
   if(args.confirm!==true||args.stamp!==stamp)stale()
   await guard()
   if(state.pending)await tx.recover(state)
   // After undo keep ownership of the restored generation without enabling a second undo.
   else await tx.commit({...state,anchor:hash(previous.before)},op.identity,[{file,before,after:previous.before}],op.id,guard)
   return {restored:true}
  }
  if(hash(before)!==(previous?hash(previous.after):state.anchor??null))
   stale('目标已手改、缺失或由其他宿主创建，未覆盖。')
  const ns=current.project.namespace||modId
  if(typeof ns!=='string'||ns.length>180||!ns.split('.').every(s=>/^[A-Za-z_]\w*$/.test(s)))throw Error('请核对工程命名空间。')
  const library=record?.modId===modId?record.library:null
  const cues=await verifyCues(ctx,library)
  if(!cues.length&&before===null)throw Error('请先保存场景音乐或技能音效绑定。')
  const text=renderSound(ns,cues)
  if(Buffer.byteLength(text)>512*1024)throw Error('音频代码超过 512 KiB。')
  const parsed=await parseClass('',{kind:'structureBatch'},[text])
  if(!parsed[0]||parsed[0].parseFailed)throw Error(parsed.error||'生成代码未通过语法检查，请核对命名空间。')
  const {files}=await reads.fileList()
  if(files.some(f=>same(f.path)?f.path!==file:/\.cs$/i.test(f.path)&&(f.large||f.parseFailed||
    f.declarations?.some(d=>d.namespace===ns&&d.className==='StudioSoundEvents'))))
   stale('同名声明或无法核对的脚本，请先检查工程。')
  const stamp=revision(root,[state,manifest,before,text,cues])
  if(!args.confirm)return {file,stamp,before,text,unchanged:text===before,count:cues.length,
   examples:cues.map(c=>example(ns,c))}
  if(args.confirm!==true||args.stamp!==stamp||before===text)stale()
  await guard()
  await mkdir(path.join(root,'Scripts')).catch(e=>{if(e.code!=='EEXIST')throw e})
  return tx.commit(state,'object-output',[{file,before,after:text}],null,async()=>{
   await guard()
   if(revision(root,await verifyCues(ctx,library))!==revision(root,cues))stale()
  })
 }
 return args.confirm===true?withWorkspaceLock(root,run):run()
}
