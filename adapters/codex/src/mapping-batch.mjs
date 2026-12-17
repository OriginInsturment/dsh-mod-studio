import {checkedImplementationFile,sourceOrigin} from '../../../design.js'
import {configFile,jsonSlots} from './shell/mapped-json.mjs'
import {assertWritable,isNumberField,percentTarget,resolvedValue,valueProblem} from './shell/mechanism-values.mjs'
import {constantEdit} from './constant-target.mjs'
import {transactions,fingerprint,ownership} from './entry-transaction.mjs'
import {revision,stale,withWorkspaceLock} from './review-store.mjs'
import {readRecord,writeRecord} from './project-data.mjs'
import {mechanismLibrary} from './mechanism-library.mjs'

const batchKey=id=>'mapping-batch:'+id
export async function pendingMapping(local,root,modId,file){
 const state=await local.sourceDraft.get(root,batchKey(modId))
 return !!state?.pending?.changes.some(c=>c.file===file)
}
function jsonEdit(doc,item,field,target,library){
 const value=resolvedValue(field,item)
 if(!isNumberField(field)&&!['文本','是非','枚举','多行文本'].includes(field.kind)||value==null||value===''||valueProblem(field,value,library.items))
  throw Error('请补齐并核对配置项类型和值。')
 const slot=(doc.slots??=jsonSlots(doc.before)).get(target.member)
 const literal=field.kind==='百分比'?percentTarget(field,value):String(value)
 if(isNumberField(field)&&(!Number.isFinite(Number(literal))||String(Number(literal))!==literal))throw Error('需指定数值单位，或转换会损失精度。')
 const converted=isNumberField(field)?Number(literal):field.kind==='是非'?[true,'是'].includes(value):String(value)
 if(!slot||slot.type!==typeof converted||target.before!==slot.before)throw Error('JSON 键、类型或原值不符。')
 const after=JSON.stringify(converted)
 if(after===slot.before)throw Error('配置项已与设计一致。')
 return {...slot,after,line:doc.before.slice(0,slot.start).split(/\r\n?|\n/).length}
}
function lineEdit(source,edit){
 const start=source.split(/(\r\n?|\n)/).slice(0,(edit.line-1)*2).join('').length
 if(source.slice(start,start+edit.before.length)!==edit.before)stale()
 return {start,end:start+edit.before.length,after:edit.after,before:edit.before,line:edit.line}
}
export async function mappingBatch({root,modId,local,args,guard,reads}){
 const key=batchKey(modId)
 const marker='mapping-pending'
 const journal=transactions({
  get:r=>local.sourceDraft.get(r,key),
  async save(r,data){
   if(data.pending){
    await local.sourceDraft.save(r,key,data)
    await writeRecord(r,'design',marker,{id:data.pending.id})
   }else{
    await writeRecord(r,'design',marker,null)
    await local.sourceDraft.save(r,key,data)
   }
  }
 })
 async function run(){
  await guard()
  const state=await journal.status(root,modId),record=state.pending||state.history[0]
  const pending=await readRecord(root,'design',marker)
  if(pending&&pending.id!==state.pending?.id)stale('请在原宿主恢复未完成的字段批次。')
  const manifest=await ownership(root)
  const listing=await reads.fileList(),docs=new Map()
  let bytes=0
  async function load(file){
   if(docs.has(file))return docs.get(file)
   const meta=listing.files.find(x=>x.path===file)
   if(!meta||meta.large||/Pool\.cs$/i.test(file)||Object.keys(manifest.files).concat(Object.keys(manifest.standalone||{}),Object.keys(manifest.localization)).some(k=>k.toLowerCase()===file.toLowerCase()))
    throw Error('仅可修改已索引、无生成归属的小型手写文件。')
   const json=configFile(file,modId)
   if(!json)checkedImplementationFile(file)
   if(await local.sourceDraft.get(root,JSON.stringify([modId,file]))||(await local.sourceDraft.get(root,'journal:'+modId+':'+file))?.pending)
    throw Error('请先处理草稿或待恢复修改。')
   const {text:before}=await reads.text(file),digest=fingerprint(before)
   if(before.includes('\0')||before.includes('\uFFFD')||!json&&(meta.fingerprint!==digest||meta.origin!=='手写')||sourceOrigin(file,before,manifest,digest)!=='手写')stale('文件归属或内容已变化。')
   bytes+=Buffer.byteLength(before)
   if(bytes>8*1024*1024)throw Error('批次超过 8 MiB，请分批处理。')
   const doc={before,digest,meta,file,json,edits:[]}
   docs.set(file,doc)
   return doc
  }
  if(args.operation==='restore'){
   if(!record)throw Error('本机暂无可撤销的字段批次。')
   const recovering=!!state.pending,files=[]
   for(const c of record.changes){
    const {before}=await load(c.file)
    if(before!==c.after&&!(recovering&&before===c.before))stale('恢复目标已变化，保留本机备份，没有覆盖。')
    files.push({file:c.file,unchanged:before===c.before})
   }
   const stamp=revision(root,[state,manifest,files])
   if(!args.confirm)return {stamp,files,recovering,at:record.at}
   if(args.confirm!==true||stamp!==args.stamp)stale()
   await guard()
   if(recovering){await journal.recover(state);return {restored:true}}
   return journal.undo(state,record)
  }
  if(state.pending)stale('请先通过「恢复字段批次」处理上次中断。')
  if(!Array.isArray(args.picks)||!args.picks.length||args.picks.length>100)throw Error('每批请选择 1 至 100 个字段。')
  const data=await mechanismLibrary(root,modId,{action:'mechanism-library-read'},{fileList:async()=>listing},guard)
  if(data.revision!==args.libraryRevision||data.migration)stale('请先升级机制库或刷新后重新预览。')
  const targets=[]
  for(const item of data.library.items){
   const type=data.library.types.find(t=>t.id===item.kind)
   for(const field of type?.fields||[]){
    const target=item.mappingOverrides?.[field.id]||field.mapping
    if(target?.file&&target.member)targets.push({item,field,target,disabled:type.disabled})
   }
  }
  const rows=[]
  for(const {itemId,fieldId} of args.picks){
   const found=targets.find(t=>t.item.id===itemId&&t.field.id===fieldId)
   if(!found||found.disabled)throw Error('字段未映射或类型已停用。')
   const {item,field,target}=found
   try{
    assertWritable(data.library,item,field)
    const doc=await load(target.file)
    if(item.needsSourceReview||item.sources.some(s=>s.stale)||target.fingerprint!==doc.digest)stale('来源或绑定已变化，请重新核对。')
    if(targets.some(t=>t!==found&&t.target.file===target.file&&t.target.member===target.member&&(doc.json||t.target.className===target.className&&t.target.namespace===target.namespace)))
     throw Error('写入位置与其他对象或字段冲突。')
    const edit=doc.json?jsonEdit(doc,item,field,target,data.library):lineEdit(doc.before,constantEdit(data.library,itemId,fieldId,doc.meta,doc.before))
    doc.edits.push(edit)
    rows.push({...edit,file:doc.file,member:target.member,name:item.name+' / '+field.name})
   }catch(e){e.message=item.name+' / '+field.name+' · '+e.message;throw e}
  }
  const changes=[]
  let outBytes=0
  for(const {file,before,edits} of docs.values()){
   let after=before,limit=before.length
   for(const edit of edits.sort((a,b)=>b.start-a.start)){
    if(edit.end>limit)throw Error('存在重复或重叠的目标。')
    after=after.slice(0,edit.start)+edit.after+after.slice(edit.end)
    limit=edit.start
   }
   if(!after.isWellFormed()||after.includes('\uFFFD')||Buffer.byteLength(after)>512*1024)throw Error('目标编码无效或超过 512 KiB。')
   outBytes+=Buffer.byteLength(after)
   if(outBytes>8*1024*1024)throw Error('批次结果超过 8 MiB，请分批处理。')
   changes.push({file,before,after})
  }
  const stamp=revision(root,[state,manifest,data.revision,rows,changes])
  if(!args.confirm)return {stamp,rows,count:changes.length}
  if(args.confirm!==true||args.stamp!==stamp)stale()
  await guard()
  return journal.commit(state,'mapping',changes,null,async()=>{
   await guard()
   if(revision(root,await ownership(root))!==revision(root,manifest))stale()
  })
 }
 if(!args.confirm)return run()
 const recoveryId=args.operation==='restore'?(await journal.status(root,modId)).pending?.id:undefined
 return withWorkspaceLock(root,run,undefined,recoveryId)
}
