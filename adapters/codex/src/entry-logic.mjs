import {parseClass} from './entry-csharp.mjs'
import {readExact} from './entry-transaction.mjs'
import {stale} from './review-store.mjs'

const normalize=text=>text.replace(/\r\n?/g,'\n')
const limit=512*1024
async function boundaries(ref,text){
  if(typeof text!=='string'||Buffer.byteLength(text)>limit||!text.isWellFormed()||/[\0\uFFFD]/.test(text))
    throw Error('请检查文件编码或大小。内嵌编辑仅支持 512 KiB 以内的完整 C# 类型。')
  const {parts,error}=await parseClass(text,{...ref,kind:'entryLogic:'+ref.kind})
  if(error||!Array.isArray(parts))throw Error(error||'无法核实类定义，请重新读取源码。')
  let offset=0
  const shape=[]
  const seen=new Set()
  for(const p of parts){
    // Use the actual signature rather than a source ordinal. Inserting a
    // different member must not rebind an existing draft to that member.
    p.key='member:'+p.part+':'+p.label
    if(seen.has(p.key))throw Error('代码段签名重复，无法独立定位。')
    seen.add(p.key)
    if(!Number.isSafeInteger(p.start)||!Number.isSafeInteger(p.end)||p.start<offset||p.start>=p.end||p.end>text.length)
      throw Error('成员范围有重叠，请核对原文件。')
    shape.push([text.slice(offset,p.start),p.key,p.label,p.part])
    offset=p.end
  }
  // All bytes outside the exact member bodies, including other classes,
  // signatures, attributes, initializer names and comments, are immutable.
  shape.push(text.slice(offset))
  return {parts,shape:JSON.stringify(shape),fields:parts.map(p=>({
    key:p.key,label:p.label,part:p.part,file:ref.file,line:p.line,
    type:'code',value:normalize(text.slice(p.start,p.end))
  }))}
}

export async function logicSnapshot(current,binding){
  const {actual,files,manifest,warnings}=binding
  if(['keywords','tips'].includes(actual.kind))throw Error('词条共享登记类，请在所属内容中编辑对应逻辑。')
  const file=actual.file
  if(!file?.endsWith('.cs')||!Object.hasOwn(files,file)||!actual.className)throw Error('没有可核实的 C# 主实现。')
  const original=files[file]
  const originalShape=await boundaries(actual,original)
  const fieldSet=new Map(originalShape.fields.map(f=>[f.key,f]))
  const previewWarnings=[]
  const validate=async next=>{
    for(const parent of actual.baseFiles||[])if(await readExact(current.root,parent)!==files[parent])stale()
    const candidate=await boundaries(actual,next[file])
    if(originalShape.shape!==candidate.shape)
      throw Error('修改不能超出所选代码段，也不能新增、删除或重命名成员。')
    return candidate.fields
  }
  async function change(values){
    let next=original
    for(const p of [...originalShape.parts].reverse()){
      if(!Object.hasOwn(values,p.key))continue
      const value=values[p.key]
      if(typeof value!=='string'||!value.trim()||value.length>limit||!value.isWellFormed()||value.includes('\0'))
        throw Error('代码段不能为空或包含无效字符。')
      const eol=original.slice(p.start,p.end).match(/\r\n|\r|\n/)?.[0]||original.match(/\r\n|\r|\n/)?.[0]||'\n'
      const code=normalize(value).replaceAll('\n',eol)
      next=next.slice(0,p.start)+code+next.slice(p.end)
    }
    const result={...files,[file]:next}
    for(const f of await validate(result)){
      const expected=Object.hasOwn(values,f.key)?values[f.key]:fieldSet.get(f.key).value
      if(f.value!==expected)throw Error('源代码修改越界，或表达式首尾有多余空白。请核对后再试。')
    }
    return result
  }
  const notes=warnings.filter(w=>!w.includes('代码字段仅供查看')&&!w.includes('仅列出可独立修改的文案'))
  if(!originalShape.parts.length)notes.push('未找到可单独修改的方法体、属性或表达式。')
  if(manifest.files[file]){
    const note='这是受预设管理的文件。手动写入后，后续生成会标记为冲突。'
    notes.push(note)
    previewWarnings.push(note)
  }
  return {files,manifest,fields:originalShape.fields,warnings:notes,previewWarnings,change,validate}
}
