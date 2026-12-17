import {projectFileList} from './design-files.mjs'
import path from 'node:path'
import {primaryGaps} from './primary-locale.mjs'
import { lstat, open, readdir, mkdir, writeFile, rename, unlink } from 'node:fs/promises'
import { createHash, randomUUID } from 'node:crypto'

function bad(code = 'file-forbidden', message = '只能读取工程内允许的普通文件。') {
  throw Object.assign(new Error(message), { code: 'studio-codex/' + code })
}
const hash = data => createHash('sha256').update(data).digest('hex')
// Match the output directories and localization files used by draftFiles.
const targetTabs=new Map(['cards','powers','relics','potions','events','enchantments'].map(t=>[t,t]))
targetTabs.set('characters','character')
for(const name of ['keywords','dynamicvars','hovertips','card_keywords','static_hover_tips'])targetTabs.set(name,'tips')

export function pendingWriteCounts(changes){
  const counts={},seen=new Set()
  for(const {path:file,type} of changes){
    if(!['create','update','remove'].includes(type)||!file)continue
    const name=file.replaceAll('\\','/').toLowerCase()
    if(seen.has(name))continue
    const match=/^scripts\/(?:modstudio\/generated\/)?([^/]+)\/[^/]+\.cs$/.exec(name)||/^[^/]+\/localization\/zhs\/([^/]+)\.json$/.exec(name)
    const tab=match&&targetTabs.get(match[1])
    if(!tab)continue
    seen.add(name)
    counts[tab]=(counts[tab]||0)+1
  }
  return counts
}
// Generated code is one file per preset (Scripts/<Kind>/<ClassName>.cs), so the
// pending file list can also mark the individual card, relic and so on.
const generatedItemFile=/^scripts\/(?:modstudio\/generated\/)?([^/]+)\/([^/]+)\.cs$/i
export function changedItems(changes){
  const items=[],seen=new Set()
  for(const {path:file,type} of changes){
    if(!['create','update','remove'].includes(type)||!file)continue
    const match=generatedItemFile.exec(String(file).replaceAll('\\','/'))
    if(!match)continue
    const kind=targetTabs.get(match[1].toLowerCase())
    if(!kind)continue
    const className=match[2]
    const id=kind+':'+className.toLowerCase()
    if(seen.has(id))continue
    seen.add(id)
    items.push({kind,className,type})
  }
  return items
}
export function projectReads(root, contentPath, entries, readOwnership) {
  async function resolve(relative, directory = false) {
    if (typeof relative !== 'string' || !relative || path.win32.isAbsolute(relative) || relative.includes(':')) bad()
    const parts = relative.split(/[\\/]/)
    let current = root
    for (const [i,part] of parts.entries()) {
      if (!part || /[. ]$/.test(part) || /^\.git$/i.test(part) ||
          (/^\.modstudio$/i.test(part) && (i !== 0 || !['design','records'].includes(parts[1])))) bad()
      current = path.join(current,part)
      const info = await lstat(current)
      if (info.isSymbolicLink() || (info.isFile() && info.nlink > 1)) bad()
    }
    const real = await contentPath(current,root)
    if (path.relative(current,real) !== '' || path.relative(root,real).startsWith('..')) bad()
    const info = await lstat(real)
    if (directory ? !info.isDirectory() : !info.isFile()) bad()
    return real
  }
  async function bytes(file, max) {
    const handle = await open(await resolve(file),'r')
    try {
      const info = await handle.stat()
      if (!info.isFile() || info.nlink > 1) bad()
      if (info.size > max) throw Object.assign(Error('文件过大，请分段浏览。'),{code:'studio-codex/file-too-large',size:info.size})
      const buf = Buffer.alloc(info.size)
      let offset = 0
      while (offset < buf.length) {
        const {bytesRead} = await handle.read(buf,offset,buf.length-offset,offset)
        if (!bytesRead) break
        offset += bytesRead
      }
      // A concurrent rewrite can change the file between stat and read; returning a
      // short prefix would silently hide the rest of the file.
      const after = await handle.stat()
      if (offset !== buf.length || after.size !== buf.length || after.ctimeMs!==info.ctimeMs || after.mtimeMs!==info.mtimeMs) bad('file-changed','文件在读取过程中被修改，请重试。')
      return buf.subarray(0,offset)
    } finally { await handle.close() }
  }
  async function text(file) {
    const data = await bytes(file,512*1024)
    if (data.subarray(0,8192).includes(0)) bad('binary-file','不支持二进制文件。')
    return { path:file, text:data.toString('utf8'), size:data.length }
  }
  async function optional(operation, fallback) {
    try { return await operation() }
    catch (error) { if (error.code === 'ENOENT') return fallback; throw error }
  }
  async function pending(state, files) {
    const conflicts = [...new Set((state.lastSync?.conflicts || []).map(x=>x.path))]
    const changes=[]
    for (const file of files) {
      if (conflicts.includes(file.path)) continue
      if (file.bytes !== Buffer.byteLength(file.content)) bad('preview-truncated','预览内容不完整，无法比较文件。')
      const disk = await optional(()=>bytes(file.path,16*1024*1024),null)
      if (!disk || hash(disk)!==hash(file.content)) changes.push({path:file.path,type:disk?'update':'create'})
    }
    const {languages,primaryGaps:gaps,presetGaps}=await inspect(state)
    const missingLocalization=Object.create(null)
    for(const {code,total,covered} of languages)if(code!=='zhs'&&total!=null)missingLocalization[code]=total-covered
    const primary=languages.find(l=>l.code==='zhs')
    if(primary?.keys.length&&!languages.some(l=>l.code==='en'))missingLocalization.en=primary.keys.length
    if(gaps.length+presetGaps.length)missingLocalization.zhs=gaps.length+presetGaps.length
    const noPrimary=!languages.some(x=>x.code==='zhs')
    return {conflicts,unwritten:changes.length,writeCounts:pendingWriteCounts(changes),missingLocalization,noPrimary}
  }
  async function languages(modId){
    const base=modId+'/localization'
    const list=dir=>optional(async()=>readdir(await resolve(dir,true),{withFileTypes:true}),[])
    const result=[]
    for(const lang of await list(base)){
      if(!lang.isDirectory())continue
      let count=0
      for(const file of await list(base+'/'+lang.name)){
        if(!file.isFile()||!file.name.endsWith('.json'))continue
        const data=await bytes(base+'/'+lang.name+'/'+file.name,16*1024*1024)
        count+=Object.keys(JSON.parse(data.toString('utf8').replace(/^\uFEFF/,''))).length
      }
      result.push({code:lang.name,count})
    }
    return result
  }
  async function coverage(modId){
    const base=modId+'/localization'
    const folders=await optional(()=>list(base),[])
    async function list(dir){return readdir(await resolve(dir,true),{withFileTypes:true})}
    const languages=[],digests=[]
    let main
    for(const folder of folders){
      if(!folder.isDirectory())continue
      const code=folder.name,keys=[],declared=[]
      for(const f of await list(base+'/'+code)){
        if(!f.isFile()||!f.name.endsWith('.json'))continue
        const raw=await bytes(base+'/'+code+'/'+f.name,16*1024*1024)
        if(code==='zhs'||code==='en')digests.push([code,f.name,hash(raw)])
        const obj=JSON.parse(raw.toString('utf8').replace(/^\uFEFF/,''))
        if(!obj||typeof obj!=='object'||Array.isArray(obj))throw Error('语言文件不是键值表 '+f.name)
        for(const [key,v] of Object.entries(obj)){
          const id=f.name+'#'+key
          declared.push(id)
          if(typeof v==='string'&&v.trim())keys.push(id)
        }
      }
      if(code==='zhs')main=new Set(declared)
      languages.push({code,keys,declared})
    }
    return {localeRevision:hash(JSON.stringify([root,digests.sort()])),languages:languages.map(lang=>({...lang,total:main?.size??null,covered:main?lang.keys.filter(k=>main.has(k)).length:null}))}
  }
  async function inspect(state){
    const data=await coverage(state.project.modId)
    const owned=await readOwnership?.(root)
    const gaps=primaryGaps(state,data.languages,entries?.(state.project,state.drafts),owned?.localization)
    return {...data,primaryGaps:gaps.filter(x=>!x.managed),presetGaps:gaps.filter(x=>x.managed),fillRevision:hash(JSON.stringify([data.localeRevision,gaps]))}
  }
  async function fill(state,{confirm,file,key,value,fillRevision}){
    const {project}=state
    if(confirm!==true||typeof value!=='string'||!value.trim()||value.length>16000)throw Error('请核对非空中文内容并确认。')
    const latest=await inspect(state)
    if(!fillRevision||fillRevision!==latest.fillRevision||!latest.primaryGaps.some(x=>x.file===file&&x.key===key))throw Error('待补全内容已变化，请重新核对。')
    if(!/^[a-zA-Z0-9_-]+\.json$/.test(file)||!project.modId||/[\\/:]|[. ]$/.test(project.modId))bad()
    let parent=root,dir=''
    for(const segment of [project.modId,'localization','zhs']){
      dir=dir?dir+'/'+segment:segment
      const destination=path.join(parent,segment)
      try{await mkdir(destination)}catch(e){if(e.code!=='EEXIST')throw e}
      parent=await resolve(dir,true)
    }
    const name=dir+'/'+file,dest=path.join(parent,file)
    const before=await optional(()=>bytes(name,16*1024*1024),null)
    const data=before?JSON.parse(before.toString('utf8').replace(/^\uFEFF/,'')):{}
    if(Object.hasOwn(data,key)&&(typeof data[key]!=='string'||data[key].trim()))throw Error('该键已有内容，不会覆盖。')
    data[key]=value.trim()
    const output=JSON.stringify(data,null,2)+'\n'
    if(Buffer.byteLength(output)>16*1024*1024)throw Error('语言文件过大。')
    const temp=dest+'.'+randomUUID()+'.tmp'
    await writeFile(temp,output,{flag:'wx'})
    try{
      const check=await optional(()=>bytes(name,16*1024*1024),null)
      if(before?!check||!check.equals(before):check!==null)throw Error('文件已变化，请重新核对。')
      if(await resolve(dir,true)!==parent)bad()
      await rename(temp,dest)
    }finally{await unlink(temp).catch(e=>{if(e.code!=='ENOENT')throw e})}
    return {file,key}
  }
  return {text,bytes,resolve,pending,languages,coverage,inspect,fill,fileList:()=>projectFileList(root,resolve,text)}
}
