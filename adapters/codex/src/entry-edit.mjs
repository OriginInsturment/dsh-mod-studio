import {randomUUID} from 'node:crypto'
import {hash,stale,readWorkspace,withWorkspaceLock} from './review-store.mjs'
import {workspace,sourceRange} from './shell/design-model.mjs'
import {saveDesign} from './workspace-actions.mjs'
import {identity,designBinding,sourceBinding,protectedField,ensureNoSync} from './entry-identity.mjs'
import {transactions,designPath,readExact} from './entry-transaction.mjs'

const string=v=>typeof v==='string'&&v.trim()
const changed=(before,after)=>Object.keys(after).filter(file=>after[file]!==before[file])
const stalePreview=()=>stale('目标已变化，请保留输入并重新预览。')
function exactChanges(before,after){
  return changed(before,after).map(file=>{
    if(!Object.hasOwn(before,file)||typeof after[file]!=='string'||Buffer.byteLength(after[file])>6*1024*1024)
      throw Error('修改超出授权范围或文件过大。')
    return {file,before:before[file],after:after[file]}
  })
}
function diffRows(changes){
  const out=[]
  for(const {file,before,after} of changes){
    const old=before.split('\n'),next=after.split('\n')
    let i=0,end=old.length,to=next.length
    while(i<end&&i<to&&old[i]===next[i])i++
    while(end>i&&to>i&&old[end-1]===next[to-1]){end--;to--}
    if(end!==to)out.push({file,line:i+1,before:old.slice(i,end).join('\n'),after:next.slice(i,to).join('\n')})
    else for(let j=i;j<end;j++)if(old[j]!==next[j])out.push({file,line:j+1,before:old[j],after:next[j]})
  }
  return out
}
function undoKey(ref){
  // The source range may no longer match after a design edit. Preserve the
  // stable design identity; undo only accepts an exact post-image on disk.
  return ref.designId?hash([ref.kind,ref.designId,ref.docId,ref.file]):identity(ref)
}
async function designSnapshot(current,ref){
  const {root}=current
  const raw=await readExact(root,designPath)
  const {doc,range,w,item}=await designBinding(root,ref)
  if(hash(JSON.parse(raw.replace(/^\uFEFF/,'')))!==hash(w))stalePreview()
  const normalized=doc.content.replaceAll('\r\n','\n')
  const line=normalized.slice(0,range.start).split('\n').length
  const value=normalized.slice(range.start,range.end)
  const fields=[{key:'content',type:'textarea',label:'设计段落 · '+doc.title,value,file:designPath,line}]
  function change({content}){
    if(!string(content)||content.includes('\0')||content.length>200000)throw Error('请填写有效设计段落。')
    const locate=i=>i+normalized.slice(0,i).split('\n').slice(1).reduce((n,_,j)=>n+(eols[j]==='\r\n'?1:0),0)
    const eols=doc.content.match(/\r?\n/g)||[]
    const begin=locate(range.start),end=locate(range.end)
    const replacement=content.replace(/\r?\n/g,eols[0]||'\n')
    const text=doc.content.slice(0,begin)+replacement+doc.content.slice(end)
    if(text===doc.content)throw Error('没有需要保存的变化。')
    if(sourceRange({...doc,content:text},item))
      throw Error('旧摘录仍会指向部分正文或另一位置。请在设计文档中修改完整段落并重新识别。')
    // Repeated excerpts can resolve to a different occurrence at the old
    // line after an edit. Never silently move another item's evidence.
    const updated={...doc,content:text.replaceAll('\r\n','\n')}
    const delta=updated.content.length-normalized.length
    const beforeDoc={...doc,content:normalized}
    for(const other of w.items){
      if(other.docId!==doc.id||other===item)continue
      const after=sourceRange(updated,other)
      if(!after)continue
      const before=sourceRange(beforeDoc,other)
      if(!before||before.start<range.end&&before.end>range.start||
          after.start!==before.start+(before.start>=range.end?delta:0))
        throw Error('修改会让其他条目指向错误段落，请在设计文档中核对全文。')
    }
    // Find the original JSON string token. Never serialize the entire design
    // file or change another document with identical body text.
    let candidate
    for(const match of raw.matchAll(/"(?:[^"\\]|\\.)*"/g)){
      if(JSON.parse(match[0])!==doc.content)continue
      // Map UTF-16 positions back into this particular JSON string token.
      const offset=n=>{
        let p=1
        for(let j=0;j<n;j++)p+=match[0][p]!=='\\'?1:match[0][p+1]==='u'?6:2
        return match.index+p
      }
      const trial=raw.slice(0,offset(begin))+JSON.stringify(replacement).slice(1,-1)+raw.slice(offset(end))
      const next=JSON.parse(trial.replace(/^\uFEFF/,''))
      const target=next.docs.find(d=>d.id===doc.id)
      if(target?.content!==text)continue
      target.content=doc.content
      if(candidate||hash(next)!==hash(w))stalePreview()
      candidate=trial
    }
    if(!candidate)stalePreview()
    return {[designPath]:candidate}
  }
  return {files:{[designPath]:raw},fields,warnings:['仅更新本工程内设计正文，不写外部文档；原识别结果将失效。'],change}
}

async function inspect(current,ref,mode,reads,contentPath){
  if(mode==='design')return designSnapshot(current,ref)
  if(!['source','logic'].includes(mode))throw Error('请选择编辑设计或编辑原文件。')
  const binding=await sourceBinding(current,ref,reads,contentPath)
  if(mode==='logic'){
    const {logicSnapshot}=await import('./entry-logic.mjs')
    return logicSnapshot(current,binding)
  }
  const {files,actual,manifest,warnings}=binding
  const input={files,ref:actual,modId:current.project.modId}
  const {inspectFields,patchFields}=await import('./entry-fields.mjs')
  const result=await inspectFields(input)
  const fields=result.fields.map(f=>{
    const reason=actual.unverifiedParent&&f.file===actual.file?'无法确认原卡的父类。':protectedField(f,manifest,files,current,actual)
    return reason?{...f,readOnly:true,reason}:f
  })
  const previewWarnings=[]
  return {files,fields,manifest,warnings:[...warnings,...result.warnings],previewWarnings,
    change:async values=>{
      const patch=await patchFields({...input,values})
      if(actual.baseFiles?.some(file=>files[file]!==patch.files[file]))stalePreview()
      previewWarnings.push(...patch.warnings)
      return patch.files
    },
    validate:async next=>{
      for(const file of actual.baseFiles||[])if(await readExact(current.root,file)!==files[file])stalePreview()
      const reread=await inspectFields({...input,files:next})
      return reread.fields
    }}
}
function version(current,ref,mode,snapshot){
  const {files,fields,manifest}=snapshot
  return hash([current.root,current.project.modId,current.project.library,current.project.namespace,identity(ref),mode,files,fields,manifest,current.drafts])
}
function validateValues(values,fields){
  if(!values||typeof values!=='object'||Array.isArray(values)||!Object.keys(values).length||
    Object.keys(values).some(key=>fields.filter(f=>f.key===key&&!f.readOnly).length!==1))
    throw Error('仅允许修改有明确来源的可编辑字段。')
}

export function createEntryEdit({store,contentPath,unlocked,checkpoint,scanCurrent}){
  const tx=transactions(store,checkpoint)
  const previews=new Map()
  async function guard(current){
    const data=await tx.status(current.root,current.project.modId)
    if(data.pending)stale('请在原条目中先恢复上次中断的修改。')
  }
  async function run(current,args,reads){
    const {root,project}=current
    const {action,ref,mode}=args
    const modId=project.modId
    const key=undoKey(ref)
    if(args.modId!==modId||!modId)stalePreview()
    const data=await tx.status(root,modId)
    if(!['entry-read','entry-preview'].includes(action)&&args.confirm!==true)throw Error('需要明确确认。')
    await unlocked(root)
    await ensureNoSync(root)
    if(action==='entry-recover'){
      if(!data.pending||data.pending.id!==args.recoveryId)stalePreview()
      await tx.recover(data)
      return {recovered:true}
    }
    const record=data.history.find(h=>h.identity===key)
    if(data.pending){
      if(action==='entry-read')return {recoveryId:data.pending.id,fields:[],warnings:['上次修改中断。请先恢复工程，再继续编辑。']}
      stale('请先恢复中断的修改。')
    }
    if(action==='entry-undo'){
      if(!record||record.id!==args.undoId)stalePreview()
      return tx.undo(data,record)
    }
    if(action==='entry-design-copy'){
      if(!string(args.title)||args.title.length>180||!string(args.content)||args.content.length>200000)
        throw Error('请核对设计标题和正文。')
      const w=workspace(await readWorkspace(root),current.drafts?.design)
      const docId=randomUUID()
      w.docs.unshift({id:docId,uid:docId,category:'设计',title:args.title,content:args.content,status:'草稿',updatedAt:new Date().toISOString()})
      await saveDesign(current,{name:'workspace',kind:'design',value:w})
      return {docId}
    }
    if(action==='entry-apply'){
      const p=previews.get(args.token)
      if(!p||p.key!==key||p.root!==root||p.modId!==modId||identity(ref)!==identity(p.ref)||p.until<Date.now())stalePreview()
      previews.delete(args.token)
      const snapshot=await inspect(current,p.ref,p.mode,reads,contentPath)
      if(version(current,p.ref,p.mode,snapshot)!==p.revision)stalePreview()
      const next=await snapshot.change(p.values)
      const changes=exactChanges(snapshot.files,next)
      if(hash(changes)!==p.digest)stalePreview()
      return tx.commit(data,key,changes,null,async()=>{
        if(snapshot.validate){
          const verified=await snapshot.validate(next)
          for(const [k,v] of Object.entries(p.values))
            if(!verified.some(f=>f.key===k&&String(f.value)===String(v)))throw Error('修改后字段未通过复核。')
        }else workspace(await readWorkspace(root))
      })
    }
    if(!['entry-preview','entry-read'].includes(action))throw Error('未知条目操作。')
    let snapshot
    try{snapshot=await inspect(current,ref,mode,reads,contentPath)}
    catch(e){
      if(action==='entry-read'&&record&&mode==='design')return {fields:[],warnings:[e.message],undoId:record.id}
      throw e
    }
    const {fields,warnings,files}=snapshot
    const revision=version(current,ref,mode,snapshot)
    if(action==='entry-read')return {revision,fields,warnings,undoId:record?.id}
    if(args.revision!==revision)stalePreview()
    validateValues(args.values,fields)
    const next=await snapshot.change(args.values)
    const changes=exactChanges(files,next)
    if(!changes.length)throw Error('没有需要保存的变化。')
    const token=randomUUID()
    if(previews.size>=50)previews.delete(previews.keys().next().value)
    previews.set(token,{key,ref:structuredClone(ref),mode,revision,modId,root,until:Date.now()+600000,
      digest:hash(changes),values:structuredClone(args.values)})
    const after=snapshot.validate?await snapshot.validate(next):[]
    const differences=mode==='design'?[{file:designPath,line:fields[0].line,before:fields[0].value,after:args.values.content}]:diffRows(changes)
    const notes=[...(snapshot.previewWarnings||[])]
    if(mode==='logic')notes.push('修改代码段：'+fields.filter(f=>Object.hasOwn(args.values,f.key)).map(f=>f.label).join('、'))
    return {token,changes:differences,warnings:notes,fieldChanges:mode==='logic'?[]:fields.flatMap(f=>{
      const a=after.find(v=>v.key===f.key)
      return a&&f.value!==a.value?[{label:f.label,before:f.value,after:a.value}]:[]
    })}
  }
  return {run:(current,args,reads)=>withWorkspaceLock(current.root,async()=>{
    const fresh=await scanCurrent(current.root,args.modId)
    return run(fresh,args,reads)
  }),guard,reset:()=>previews.clear()}
}
