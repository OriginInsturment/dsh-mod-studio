import * as design from './shell/design-model.mjs'
import path from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import { rename, writeFile, rm, mkdir, open, unlink, lstat } from 'node:fs/promises'
import { spawn } from 'node:child_process'
import { readRecord, writeRecord, recordFile } from './project-data.mjs'

const digest = text => createHash('sha256').update(text).digest('hex')
function bounded(value) {
  if(!value || typeof value!=='object' || Array.isArray(value) || Buffer.byteLength(JSON.stringify(value))>6*1024*1024)throw Error('数据格式不正确或超出 6 MiB 限制。')
}

export const issueRevision=(root,value)=>digest(JSON.stringify([root,value]))

async function saveIssues(root,args){
  const file=await recordFile(root,'design','issues')
  await mkdir(path.dirname(file),{recursive:true})
  const lock=file+'.lock'
  let handle
  try{
    handle=await open(lock,'wx')
  }catch(e){
    if(e.code!=='EEXIST')throw e
    // A crash can leave the lock behind; only a fresh lock means a save is running.
    const info=await lstat(lock).catch(()=>null)
    if(info&&Date.now()-info.mtimeMs<60_000)throw Error('问题记录正在保存。请稍后重新核对。')
    await rm(lock,{force:true})
    try{handle=await open(lock,'wx')}
    catch(retry){if(retry.code==='EEXIST')throw Error('问题记录正在保存。请稍后重新核对。');throw retry}
  }
  try{
    const disk=await readRecord(root,'design','issues')
    if((args.expectedRevision!==undefined||disk!==null)&&args.expectedRevision!==issueRevision(root,disk))
      throw Error('问题记录已变更，请重新核对，本次未覆盖。')
    await writeRecord(root,'design','issues',args.value)
    return {saved:true,revision:issueRevision(root,args.value)}
  }finally{
    await handle.close()
    await unlink(lock)
  }
}

export async function saveDesign(current,args) {
  const {root,drafts}=current
  if(args.kind!=='design'||!['workspace','issues'].includes(args.name))throw Error('未知的设计存储位置。')
  bounded(args.value)
  if(args.name==='issues')return saveIssues(root,args)
  if(args.name==='workspace' && drafts?.design?.length && !await readRecord(root,'design','original-drafts')){
    await writeRecord(root,'design','original-drafts',{version:1,docs:drafts.design})
  }
  await writeRecord(root,'design',args.name,args.value)
  return {saved:true}
}

export async function receiveAI(root,args,request) {
  const batch=args.batch
  bounded(batch)
  design.safeResult(batch)
  if(request||batch.items?.length||batch.flow||batch.dataflow||batch.hierarchy){
    const workspace=await readRecord(root,'design','workspace')||{docs:[]}
    // Only the host's saved request can narrow validation. Never accept a
    // scope or a list of document IDs supplied in an AI handback.
    await design.assertCurrent(workspace,request||{designDigest:batch.designDigest})
  }
  const history=await readRecord(root,'design','ai-history')
  const legacy=history?null:await readRecord(root,'design','ai-results')
  const batches=history?history.batches:legacy?[legacy]:[]
  if(batches.some(x=>x.id===batch.id))throw Error('AI 批次编号重复，请使用新编号。')
  const previous=batches[0]
  const token=digest(JSON.stringify([root,batches,batch]))
  if(!args.write)return {ok:true,data:{write:false,token,previousId:previous?.id,batch}}
  if(token!==args.token)throw Error('请先预览本次 AI 结果，确认工程和结果没有变化。')
  // Prior work and the last graph of each kind must survive unrelated replies.
  await writeRecord(root,'design','ai-history',{version:1,batches:[{...batch,savedAt:new Date().toISOString()},...batches]})
  return {ok:true,data:{write:true,id:batch.id}}
}

export async function settings(current,reads,args) {
  const {root,project}=current
  const file=project.modJsonFile
  const original=file ? (await reads.text(file)).text : ''
  const manifest=original?JSON.parse(original.replace(/^\uFEFF/,'')):{}
  const revision=digest(original)
  if(args.action==='studio-settings')return {manifest,revision,languages:await reads.languages(project.modId)}
  if(!file||path.basename(file)!==file||!file.endsWith('.json')||revision!==args.revision||manifest.id!==project.modId)throw Error('清单缺失或已经变化，请重新加载工程。')
  for(const field of ['name','author','description']){
    const value=args.form?.[field]
    if(typeof value!=='string'||value.length>16000||(field==='name'&&!value.trim()))throw Error('请检查名称、作者和描述。')
    manifest[field]=value.trim()
  }
  const dest=path.join(root,file),temp=dest+'.'+randomUUID()+'.tmp'
  await writeFile(temp,JSON.stringify(manifest,null,2)+'\n',{flag:'wx'})
  try{
    if((await reads.text(file)).text!==original)throw Error('清单已更改，请重新加载。')
    await rename(temp,dest)
  } finally {await rm(temp,{force:true})}
  return {manifest,revision:digest(JSON.stringify(manifest,null,2)+'\n')}
}

export function editorArgs(editor,target,line,column){
  if(!Number.isSafeInteger(line)||line<1)return [target]
  const col=Number.isSafeInteger(column)&&column>0?column:1
  const name=path.win32.basename(editor).toLowerCase()
  if(['code.exe','cursor.exe','vscodium.exe','windsurf.exe'].includes(name))return ['--goto',target+':'+line+':'+col]
  if(name==='notepad++.exe')return ['-n'+line,'-c'+col,target]
  if(name==='sublime_text.exe')return [target+':'+line+':'+col]
  if(name==='rider64.exe')return ['--line',String(line),target]
  return [target]
}
export async function openFile(root,reads,file,editor,line,column){
  try{await reads.text(file)}
  catch(error){
    if(error.code!=='studio-codex/file-too-large')throw error
    const handle=await open(await reads.resolve(file),'r')
    try{
      const prefix=Buffer.alloc(8192)
      const {bytesRead}=await handle.read(prefix,0,prefix.length,0)
      if(prefix.subarray(0,bytesRead).includes(0))throw Error('不支持二进制文件。')
    }finally{await handle.close()}
  }
  if(!/\.(cs|json|md|txt|tscn|tres|gd|csproj|cfg|godot|xml)$/i.test(file))throw Error('仅支持打开工程文本文件。')
  const target=path.join(root,file)
  if(process.platform!=='win32')throw Error('请复制文件路径到编辑器。')
  // Open as text. Never invoke a file association that could run the project.
  await new Promise((resolve,reject)=>{
    const child=spawn(editor,editorArgs(editor,target,line,column),{shell:false,stdio:'ignore',windowsHide:false})
    child.once('error',reject)
    child.once('spawn',()=>{child.unref();resolve()})
  })
  return {opened:true}
}
