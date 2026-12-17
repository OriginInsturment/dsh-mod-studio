import {readableProjectPart,checkedImplementationFile,sourceOrigin} from '../../../design.js'
import {sourceOperations} from './source-operations.mjs'

async function historyText(root,oid){
  const size=Number(await git(root,'cat-file','-s',oid))
  if(!Number.isSafeInteger(size)||size<0||size>512*1024)throw Error('历史文件超过 512 KiB，请在本机 Git 客户端查看。')
  const data=await git(root,'cat-file','blob',oid)
  if(/[\0\uFFFD]/.test(data)||Buffer.byteLength(data)!==size)throw Error('历史文件为二进制或无法完整解码，请在 Git 客户端查看。')
  return data
}

// Only allow local ancestors. A full object ID alone is insufficient as a
// repository may contain unrelated or unreachable objects from other projects.
async function restoreHistory(root,s,args,current){
  const {oid,file}=args
  if(!s.repo||!s.head||!s.branch||s.revision!==args.revision)throw Error('请刷新并选择当前分支的提交。')
  if(typeof oid!=='string'||oid.length!==s.head.length||!/^[a-f0-9]+$/.test(oid)||
    await git(root,'cat-file','-t',oid)!=='commit'||await git(root,'merge-base',oid,s.head)!==oid)
    throw Error('请提供当前分支可追溯的完整提交编号。')
  const tree=await git(root,'ls-tree','-r','-z',oid,'--','Scripts')
  const allowed=new Map()
  for(const line of tree.split('\0')){
    const match=/^100(?:644|755) blob ([a-f0-9]{40,64})\t([^\uFFFD]+)$/.exec(line)
    if(!match||temporary.test(match[2])||/Pool\.cs$/i.test(match[2]))continue
    try{checkedImplementationFile(match[2])}catch{continue}
    allowed.set(match[2],match[1])
  }
  if(file===undefined&&args.confirm!==true)return {oid,files:[...allowed.keys()]}
  if(!allowed.has(file))throw Error('请选择当前工程中的历史 C# 文件。')
  if(!await checkFile(root,file)||path.relative(root,await realpath(path.join(root,file))).split(path.sep).join('/')!==file)
    throw Error('当前工程缺少同路径文件，请先核对文件名及大小写。')
  if(s.files.some(x=>x.path.toLowerCase()===file.toLowerCase()&&x.status[0]!==' '))
    throw Error('目标文件已暂存、存在冲突或未跟踪，请先在 Git 客户端处理。')
  const originalIndex=await git(root,'ls-files','--stage','-z','--',file)
  if(!/^100(?:644|755) [a-f0-9]{40,64} 0\t/.test(originalIndex)||originalIndex.split('\t')[1]!==file+'\0')
    throw Error('请仅恢复索引中已跟踪的普通文件。')
  const context={...current.sourceContext,root,modId:current.project.modId}
  const disk=await sourceOperations({...context,args:{action:'source-ops-read',path:file}})
  if(!disk.writable||disk.pending||disk.draft)throw Error('仅可恢复没有草稿或待恢复操作的手写 Scripts 源码。')
  const blob=await historyText(root,allowed.get(file))
  if(redact(blob)!==blob||redact(disk.text)!==disk.text)throw Error('代码含需遮蔽的内容，请改用本机 Git 客户端核对。')
  if(!blob.trim()||sourceOrigin(file,blob,{files:{}})!=='手写')throw Error('不能恢复空文件或生成代码。')
  const endings=value=>new Set(value.match(/\r\n?|\n/g)||[])
  if(endings(blob).size>1||endings(disk.text).size>1)throw Error('文件使用混合换行，请在外部编辑器中核对。')
  const eol=[...endings(disk.text)][0]||[...endings(blob)][0]||'\n'
  const after=(disk.text.startsWith('\uFEFF')?'\uFEFF':'')+blob.replace(/^\uFEFF/,'').replace(/\r\n?|\n/g,eol)
  if(Buffer.byteLength(after)>524288)throw Error('沿用当前换行后超过 512 KiB。')
  const stamp=digest([s.revision,oid,file,originalIndex,disk.revision,disk.stamp,after])
  if(args.confirm!==true)return {stamp,oid,file,before:disk.text,after,normalized:after!==blob}
  if(stamp!==args.stamp||after===disk.text)throw Error('内容没有变化或预览已失效，请重新核对。')
  // Recheck the selected version under the workspace lock before replacing
  // and again before closing the existing per-file undo journal.
  const guard=async()=>{
    await context.guard()
    if(await git(root,'rev-parse','HEAD')!==s.head||await git(root,'branch','--show-current')!==s.branch||
      await git(root,'ls-files','--stage','-z','--',file)!==originalIndex)throw Error('分支或暂存区已变化，请重新核对。')
  }
  const result=await sourceOperations({...context,guard,args:{action:'source-ops-save',path:file,confirm:true,
    revision:disk.revision,stamp:disk.stamp,base:disk.text,text:after}})
  return {...result,notice:'已恢复 '+file+'。可在代码结构的文件操作中撤销。尚未提交，请重新验证。'}
}

async function compareHistory(root,s,args){
  if(!s.repo||s.revision!==args.revision)throw Error('仓库或工程已变化，请刷新后重新选择。')
  const {from,to}=args
  if(from===to||![from,to].every(oid=>typeof oid==='string'&&/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(oid)&&s.recent.some(x=>x.oid===oid)))
    throw Error('请选择当前工程最近历史中的两个不同提交。')
  const fields=(await git(root,'diff','--relative','--raw','--no-abbrev','-z','--no-renames','--no-ext-diff','--no-textconv','--ignore-submodules=all',from,to,'--','.')).split('\0')
  const allowed=new Map()
  let skipped=0
  for(let i=0;i<fields.length-1;i+=2){
    const file=fields[i+1]
    const match=/^:(000000|100644|100755) (000000|100644|100755) ([a-f0-9]{40,64}) ([a-f0-9]{40,64}) ([AMD])$/.exec(fields[i])
    if(!match||!file||file.includes('\uFFFD')||!file.split('/').every(readableProjectPart)||temporary.test(file)||/^test-export\//i.test(file)||
       !/\.(?:cs|csproj|sln|godot|gd|tscn|tres|gdshader|md|txt|json|xml|csv)$/i.test(file)){
      skipped++;continue
    }
    if(allowed.has(file))throw Error('历史路径存在歧义，请使用 Git 客户端。')
    allowed.set(file,match)
  }
  if(args.file===undefined)return {from,to,skipped,files:[...allowed].map(([path,m])=>({path,status:m[5]}))}
  const pair=allowed.get(args.file)
  if(!pair)throw Error('请选择已核对的工程文本文件。')
  await checkFile(root,args.file)
  async function version(oid){
    if(/^0+$/.test(oid))return null
    return redact(await historyText(root,oid))
  }
  const before=await version(pair[3]),after=await version(pair[4])
  return {from,to,path:args.file,before,after,oldMode:pair[1],newMode:pair[2]}
}
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { createHash, randomUUID } from 'node:crypto'
import { lstat, realpath, readFile, writeFile, rename, readdir } from 'node:fs/promises'
import path from 'node:path'
import { readRecord, writeRecord } from './project-data.mjs'
import {inspectRelease,requireRelease} from './debug-capabilities.mjs'

const exec = promisify(execFile)
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex')
const optional = file => lstat(file).catch(error=>{ if (error.code!=='ENOENT') throw error })
const text = (value,max=200) => {
  if(value==null) return ''
  if(typeof value!=='string'||value.length>max||/[\0\r\n]/.test(value)) throw Error('记录字段无效或过长。')
  return value.trim()
}
const ensure = (args,revision) => {
  if(args.confirm!==true || args.revision!==revision) throw Error('请刷新并核对最新内容，再确认执行。')
}
const libraryName = key => ({base:'BaseLib',ritsu:'RitsuLib',none:'无基础库'})[key] || '未指定'
const versionPattern = /^\d{1,6}\.\d{1,6}\.\d{1,6}(?:-[a-zA-Z0-9.-]+)?(?:\+[a-zA-Z0-9.-]+)?$/
const date = () => new Date().toISOString()

async function manifest(root,project) {
  const name=project.modJsonFile
  if(!name) return {version:'',file:null}
  if(!/^[^\\/:]+\.json$/i.test(name)||path.basename(name)!==name) throw Error('清单必须位于工程根目录。')
  const file=path.join(root,name), info=await lstat(file)
  if(!info.isFile()||info.nlink!==1||path.relative(root,await realpath(file))!==name) throw Error('清单路径已改变。')
  const raw=await readFile(file,'utf8'), value=JSON.parse(raw.replace(/^\uFEFF/,''))
  if(!value.id||value.id!==project.modId) throw Error('清单身份已改变，请重新扫描工程。')
  return {file,value,version:text(value.version,64),raw}
}
async function records(root) {
  const data=await readRecord(root,'records','releases',{version:1,entries:[]})
  if(data?.version!==1||!Array.isArray(data.entries)) throw Error('发布记录格式无效，请检查 records/releases.json。')
  return data
}
function compileSummary(current,version,since) {
  const c=current.compile
  if(!c || c.projectRoot!==current.root || c.modVersion!==version || c.library!==current.project.library ||
    (since && !(Date.parse(c.at)>=Date.parse(since)))) return null
  return {at:c.at,passed:c.passed===true,errors:c.errors?.length||0,warnings:c.warnings?.length||0}
}
// Older records have no batch and belong to the pre-migration project only.
const batchKey = migrations => migrations.length ? digest(migrations.map(({at,from,to})=>[at,from,to])) : ''
const sameRelease = (entry,version,library,batch) =>
  entry.version===version && entry.library===library && (entry.batch??'')===batch
export function resolvedFor(entries,version){
  if(!Array.isArray(entries))throw Error('已解决问题记录格式无效。')
  const byId=new Map()
  for(const entry of entries){
    if(!entry||entry.version!==version||entry.status!=='已解决')continue
    const id=text(entry.id)
    if(id)byId.set(id,{id,title:typeof entry.title==='string'?entry.title.replace(/[\0\s]+/g,' ').trim().slice(0,1000):'',at:entry.at})
  }
  return [...byId.values()]
}
async function releases(root,action,args,current) {
  const m=await manifest(root,current.project), data=await records(root)
  const migrations=(await readRecord(root,'records','migrations',{entries:[]})).entries
  if(!Array.isArray(migrations)) throw Error('迁移记录格式无效。')
  const issues=resolvedFor((await readRecord(root,'records','resolved-issues',{entries:[]})).entries,m.version)
  const latest=migrations.at(-1), compile=compileSummary(current,m.version,latest?.at)
  const revision=digest([m.raw,data,migrations,current.project.library,issues,compile])
  const batch=batchKey(migrations), library=libraryName(current.project.library)
  if(action==='studio-release-status') return {revision,version:m.version,batch,entries:data.entries,migrations,compile,issues,
    library:libraryName(current.project.library),game:text(m.value?.min_game_version),file:current.project.modJsonFile}
  ensure(args,revision)
  if(!m.file) throw Error('未找到 Mod 清单。')
  let releaseCheck
  if((action==='studio-release-check'||action==='studio-release-save'&&args.entry?.status==='已发布')){
    const relative=text(args.folder,500).replaceAll('\\','/')
    if(!relative||relative.split('/').some(p=>!p||p==='.'||p==='..'||p.startsWith('.')||/[:\0-\x1f]|[ .]$/.test(p)))
      throw Error('请填写工程内正式包的相对目录。')
    const folder=path.join(root,relative)
    if(current.contentPath&&await optional(folder))await current.contentPath(folder,root)
    releaseCheck=await inspectRelease({root,project:{...current.project,version:m.version},folder,
      activeTargets:current.activeTargets,debugHashes:current.debugHashes})
    if(action==='studio-release-check')return {releaseCheck}
    requireRelease(releaseCheck)
    if(!args.releaseDigest||args.releaseDigest!==releaseCheck.digest)throw Error('正式包已变化，请重新核对文件清单。')
    releaseCheck={folder:relative,digest:releaseCheck.digest,count:releaseCheck.files.length}
  }
  if(action==='studio-release-version') {
    const version=text(args.version,64)
    if(!versionPattern.test(version)||version===m.version) throw Error('请填写新的三段版本号，例如 0.2.0。')
    const tmp=m.file+'.'+randomUUID()+'.tmp'
    const indent=m.raw.match(/\n([ \t]+)"/)?.[1] || 2
    let content=JSON.stringify({...m.value,version},null,indent)
    if(m.raw.endsWith('\n')) content+='\n'
    if(m.raw.includes('\r\n')) content=content.replaceAll('\n','\r\n')
    await writeFile(tmp,(m.raw.startsWith('\uFEFF')?'\uFEFF':'')+content,{flag:'wx'})
    if((await manifest(root,current.project)).raw!==m.raw) throw Error('清单已变化。')
    await rename(tmp,m.file)
    return {notice:'清单已更新为 '+version+'，请重新编译。'}
  }
  if(action!=='studio-release-save') throw Error('未知发布操作。')
  const e=args.entry
  if(!m.version || e?.version!==m.version || !['开发中','已发布'].includes(e.status)) throw Error('请核对当前版本和发布状态。')
  const choice=(v,options)=>{if(!options.includes(v)) throw Error('无效的核对结果。');return v}
  const saves=['config','unlocks','run'].map(key=>({key,
    status:choice(e.saves?.find(s=>s.key===key)?.status??'未验证',['未验证','已验证','不支持','无此数据']),
    note:text(e.saves?.find(s=>s.key===key)?.note,500)}))
  const migrationItems=migrations.map(item=>({at:item.at,items:Object.fromEntries(
    ['id','registration','assets','saves'].map(key=>[key,choice(e.migrationItems?.find(x=>x.at===item.at)?.items?.[key]??'未处理',
      ['未处理','处理中','已对照','不适用','未验证','已验证'])]))}))
  const old=data.entries.find(x=>sameRelease(x,m.version,library,batch))
  if((e.batch??batch)!==batch || (e.library??library)!==library) throw Error('基础库或迁移批次已改变，请重新核对。')
  const at=date()
  const testedAt=e.tested===true?(old?.tested&&old.testedAt?old.testedAt:at):null
  const entry={version:m.version,status:e.status,at,game:text(e.game,50),library,batch,migratedAt:latest?.at||null,
    libraryVersion:text(e.libraryVersion,50),location:text(e.location),tag:text(e.tag,100),installed:e.installed===true,
    tested:!!testedAt,testedAt,testNote:text(e.testNote,500),saves,migrationItems,
    publishedAt:e.status==='已发布'?(old?.publishedAt||date()):null,...(releaseCheck?{releaseCheck}:{})}
  await writeRecord(root,'records','releases',{...data,entries:[entry,...data.entries.filter(x=>x!==old)]})
  return {notice:'已保存 '+m.version+' 的核对与发布记录。'}
}

const gitEnv=()=>({
  ...Object.fromEntries(Object.entries(process.env).filter(([key])=>!/^GIT_/i.test(key))),
  GIT_TERMINAL_PROMPT:'0',GCM_INTERACTIVE:'Never',GIT_OPTIONAL_LOCKS:'0',
  GIT_ALLOW_PROTOCOL:'https:ssh',GIT_LITERAL_PATHSPECS:'1',GIT_NO_REPLACE_OBJECTS:'1',
})
const redact = s => String(s).replace(/(https?:\/\/)[^\s/]+@/gi,'$1***@')
  .replace(/(?:gh[pousr]_|github_pat_|glpat-)[\w-]+/gi,'***').replace(/([?&](?:token|key|password)=)[^&\s]*/gi,'$1***')
// Never resolve git.exe from a project-provided working directory on Windows.
let executable
async function gitPath() {
  if(executable) return executable
  for(const dir of (process.env.PATH||'').split(path.delimiter)) {
    if(!path.isAbsolute(dir)) continue
    const candidate=path.join(dir,process.platform==='win32'?'git.exe':'git')
    const info=await optional(candidate)
    if(info?.isFile()||info?.isSymbolicLink()) return executable=await realpath(candidate)
  }
  throw Object.assign(Error('Git unavailable'),{code:'ENOENT'})
}
async function git(root,...args) {
  try {
    const result=await exec(await gitPath(),['-c','core.hooksPath=/dev/null','-c','core.fsmonitor=false','-c','commit.gpgSign=false',
      '-c','tag.gpgSign=false','-c','push.followTags=false','-c','push.recurseSubmodules=no',
      '-c','credential.interactive=false','-c','http.followRedirects=false','-c','gc.auto=0','-c','maintenance.auto=false',...args],
    {cwd:root,env:gitEnv(),windowsHide:true,timeout:45000,maxBuffer:4*1024*1024})
    return args[0]==='cat-file'&&args[1]==='blob'?result.stdout:result.stdout.replace(/\r?\n$/,'')
  } catch(error) {
    if(error.code==='ENOENT') throw Error('本机未找到 Git，请先安装 Git 并检查 PATH。')
    throw Error(redact(error.stderr||'Git 操作失败或超时。').trim())
  }
}
function remoteURL(input) {
  const url=text(input,500)
  if(!/^(?:https:\/\/[a-z0-9.-]+(?::\d+)?\/|git@[a-z0-9.-]+:|ssh:\/\/git@[a-z0-9.-]+(?::\d+)?\/)[\w.-]+(?:\/[\w.-]+)+$/i.test(url)||
    /(?:^|\/)\.{1,2}(?:\/|$)|(?:gh[pousr]_|github_pat_|glpat-)/i.test(url)) throw Error('请使用无凭据的 HTTPS 或 Git SSH 仓库地址。')
  return url
}
async function detect(root) {
  for(let dir=root;;dir=path.dirname(dir)){
    const info=await optional(path.join(dir,'.git'))
    if(info) return dir
    if(path.dirname(dir)===dir) return null
  }
}
async function guardRepository(root) {
  const dir=path.join(root,'.git')
  if(!(await lstat(dir)).isDirectory() || path.relative(dir,await realpath(dir))) throw Error('不支持外部 Git 目录或链接仓库。')
  for(const name of ['config','HEAD','index','refs','objects','logs','packed-refs','info','objects/info','objects/pack','refs/heads','refs/tags']){
    const info=await optional(path.join(dir,name))
    if(info?.isSymbolicLink()||info?.isFile()&&info.nlink>1) throw Error('Git 元数据包含外部链接。')
  }
  for(const name of ['commondir','objects/info/alternates','config.worktree','MERGE_HEAD','CHERRY_PICK_HEAD','rebase-merge','rebase-apply']){
    if(await optional(path.join(dir,name))) throw Error('请先在 Git 中处理工作树、共享对象或进行中的操作。')
  }
  async function checkRefs(folder) {
    if(!await optional(folder)) return
    for(const entry of await readdir(folder,{withFileTypes:true})){
      const file=path.join(folder,entry.name)
      if(entry.isSymbolicLink()||entry.isFile()&&(await lstat(file)).nlink!==1) throw Error('Git 引用包含外部链接。')
      if(entry.isDirectory()) await checkRefs(file)
    }
  }
  await checkRefs(path.join(dir,'refs'))
  await checkRefs(path.join(dir,'logs'))
  for(const entry of await readdir(path.join(dir,'objects'),{withFileTypes:true})){
    if(entry.isSymbolicLink()) throw Error('Git 对象目录包含外部链接。')
  }
  const keys=await git(root,'config','--no-includes','--file',path.join(dir,'config'),'--name-only','--list')
  for(const key of keys.split(/\r?\n/).filter(Boolean)){
    if(!/^(?:core\.(?:repositoryformatversion|filemode|bare|logallrefupdates|symlinks|ignorecase|autocrlf|precomposeunicode|eol|longpaths|safecrlf)|user\.(?:name|email|signingkey)|branch\..+\.(?:remote|merge|rebase|vscode-merge-base|description)|remote\.[\w.-]+\.(?:url|fetch|tagopt)|extensions\.objectformat|init\.defaultbranch|gui\..+|commit\.gpgsign|pull\.rebase|push\.default)$/i.test(key))
      throw Error('仓库包含创作台不支持的本地 Git 配置，请在 Git 客户端核对。')
  }
  const top=await git(root,'rev-parse','--show-toplevel')
  if(path.relative(root,await realpath(top))) throw Error('仓库根目录不匹配。')
}
const temporary=/(^|\/)(?:\.godot|bin|obj|\.vs|\.idea|\.vscode|\.env(?:\..*)?|\.ssh|\.nuget|\.modstudio\/sync-journal\.json|[^/]*(?:secret|token|password|credential|local\.|\.user|\.suo|\.pfx|\.pem|\.key|\.sav|\.log|\.tmp|\.bak)[^/]*)(?:\/|$)/i
function group(name) {
  if(temporary.test(name)) return '默认不提交'
  if(/^\.modstudio\//.test(name)) return '设计与记录'
  if(/(^|\/)localization\//i.test(name)) return '本地化'
  return '源码'
}
async function changed(root,repoRoot) {
  const raw=await git(root,'status','--porcelain=v1','--no-renames','--ignore-submodules=all','-z','-uall','--','.')
  const prefix=root===repoRoot?'':path.relative(repoRoot,root).split(path.sep).join('/')+'/'
  return Promise.all(raw.split('\0').filter(Boolean).map(async line=>{
    if(!line.slice(3).startsWith(prefix)) throw Error('文件超出当前工程范围。')
    const name=line.slice(3+prefix.length),status=line.slice(0,2),kind=group(name)
    if(!name||/[\x00-\x1f\\:\uFFFD]/.test(name)||name.split('/').some(x=>!x||x==='..'||x==='.'||x.toLowerCase()==='.git')) throw Error('存在无法安全处理的文件名，请先用 Git 客户端处理。')
    const info=await checkFile(root,name)
    const privateRecord=/^\.modstudio\//i.test(name)&&!/^\.modstudio\/(?:design\/documents|records\/(?:releases|migrations))\.json$/i.test(name)
    return {path:name,status,stamp:info&&[info.size,info.mtimeMs,info.ctimeMs,info.ino],group:kind,selected:!privateRecord&&kind!=='默认不提交'&&
      (/^(?:\.gitignore|project\.godot|[^/]+\.json)$/i.test(name)||/\.(?:cs|csproj|sln|gd|tscn|tres|svg|png|jpg|webp|md)$/i.test(name)||kind!=='源码')}
  }))
}
async function checkFile(root,name) {
  let file=root
  for(const part of name.split('/')){
    file=path.join(file,part)
    const info=await optional(file)
    if(!info) return
    if(info.isSymbolicLink()||info.isFile()&&info.nlink!==1) throw Error('请在 Git 客户端核对链接文件。')
  }
  const info=await lstat(file)
  if(!info.isFile()) throw Error('仅支持逐个提交普通文件。')
  return info
}
async function state(root,current,args) {
  const repoRoot=await detect(root)
  if(args.parentRoot && (repoRoot===root||repoRoot!==args.parentRoot)) throw Error('上级仓库已改变。')
  if(repoRoot!==root&&!args.parentRoot){
    await git(root,'--version')
    return {repo:false,parent:repoRoot,revision:digest([root,repoRoot,!!await optional(path.join(root,'.gitignore'))]),
      ignore:!await optional(path.join(root,'.gitignore'))}
  }
  await guardRepository(repoRoot)
  const branch=await git(root,'branch','--show-current')
  const refs=await git(root,'for-each-ref','--format=%(refname)%09%(objectname)%09%(creatordate:iso8601-strict)%09%(*objectname)','refs/heads','refs/tags')
  const rows=refs.split('\n').filter(Boolean).map(line=>line.split('\t'))
  const head=branch?(rows.find(x=>x[0]==='refs/heads/'+branch)?.[1]||''):await git(root,'rev-parse','HEAD')
  const files=await changed(root,repoRoot)
  for(const file of files)if(/^test-export\//i.test(file.path)){
    file.selected=false
    file.group='默认不提交'
  }
  // Git status may launch commands inside untrusted submodules. Inspect only the
  // parent index and tree, and fail closed when nested cleanliness is unknown.
  const gitlink=/(?:^|\0)160000 /
  const tagBlocked=!args.parentRoot&&!!head&&(
    gitlink.test(await git(root,'ls-files','--stage','-z','--','.'))||
    gitlink.test(await git(root,'ls-tree','-r','-z',head,'--','.')))
  const remotes=args.parentRoot?[]:(await git(root,'remote')).split(/\r?\n/).filter(Boolean)
  const origin=remotes.includes('origin')?'origin':remotes[0]
  let remote='',blocked=false
  if(origin) {
    try {
      if(!/^[a-zA-Z0-9][\w.-]*$/.test(origin)) throw Error()
      remote=remoteURL(await git(root,'remote','get-url','--push','--all',origin))
      if(remote!==await git(root,'config','--local','--get-all','remote.'+origin+'.url')) throw Error()
    } catch {remote='';blocked=true}
  }
  const tags=args.parentRoot?[]:rows.filter(x=>x[0].startsWith('refs/tags/')).map(([ref,oid,at,target])=>({tag:ref.slice(10),oid,at,target:target||oid})).reverse()
  const recent=head?(await git(root,'log','-8','--format=%H%x09%aI%x09%s','--','.')).split('\n').filter(Boolean).map(line=>{
    const [oid,at,...subject]=line.split('\t')
    return {oid,at,subject:redact(subject.join(' '))}
  }):[]
  const m=await manifest(root,current.project)
  const migrations=await readRecord(root,'records','migrations',{entries:[]})
  const batch=batchKey(migrations.entries)
  const release=(await records(root)).entries.find(e=>sameRelease(e,m.version,libraryName(current.project.library),batch))
  const since=migrations.entries.at(-1)?.at
  const compile=compileSummary(current,m.version,since)
  const verification=(compile?(compile.passed?'编译通过':'编译失败')+'（'+compile.at+'）':'无匹配的编译记录')+'，'+
    (release?.tested&&release.testedAt&&(!since||Date.parse(release.testedAt)>=Date.parse(since))?'已有游戏实测记录':'未进游戏实测')
  const selected=files.filter(f=>f.selected)
  const message='更新 '+selected.length+' 个工程文件'+(selected.length?'（'+selected.map(f=>f.path).join('、')+'）':'')+'\n验证：'+verification
  return {repo:true,parentRoot:args.parentRoot,branch,head,files,remote,blocked,origin,tags,recent,message,verification,tagBlocked,
    revision:digest([root,repoRoot,branch,head,files,remote,origin,tags,blocked,tagBlocked,verification,batch,m.version])}
}
async function remoteRefs(root,remote,branch) {
  const result=await git(root,'ls-remote','--refs','--',remote,'refs/heads/'+branch,'refs/tags/*')
  return Object.fromEntries(result.split(/\r?\n/).filter(Boolean).map(line=>line.split('\t').reverse()))
}
async function repository(root,action,args,current) {
  if(action==='studio-git-restore'&&current.compile===undefined&&current.sourceContext)
    current={...current,compile:await current.sourceContext.local.compile.get(root)}
  const s=await state(root,current,args)
  if(action==='studio-git-status') return s
  if(action==='studio-git-compare')return compareHistory(root,s,args)
  if(action==='studio-git-restore')return restoreHistory(root,s,args,current)
  ensure(args,s.revision)
  if(s.parentRoot&&action!=='studio-git-commit') throw Error('复用时只允许提交当前工程文件。')
  if(action==='studio-git-init'&&!s.repo) {
    if(s.parent&&args.nested!==true) throw Error('请明确确认嵌套仓库。')
    await git(root,'init','--quiet','--template=','.')
    if(s.ignore) await writeFile(path.join(root,'.gitignore'),'.godot/\nbin/\nobj/\n.vs/\n*.user\n.env\n.env.*\n.modstudio/sync-journal.json\n*.tmp\n',{flag:'wx'})
    return {notice:'已建立本地仓库。'}
  }
  if(!s.repo) throw Error('请先建立独立工程仓库。')
  if(action==='studio-git-link'&&!s.origin){
    await git(root,'remote','add','origin',remoteURL(args.url))
    return {notice:'已关联 origin，尚未推送。'}
  }
  if(!s.branch||s.branch.startsWith('-')) throw Error('请先在 Git 客户端切换到一个本地分支。')
  if(action==='studio-git-tag'){
    const tag=text(args.tag,100)
    if(s.tagBlocked) throw Error('仓库含子模块，请在 Git 客户端核对工作区后打标签。')
    if(!s.head||s.files.length||!/^[a-zA-Z0-9][\w.-]*$/.test(tag)) throw Error('请先提交所有更改，再填写合法标签。')
    await git(root,'tag','--',tag,s.head)
    return {notice:'已在本地创建标签 '+tag+'。'}
  }
  if(action==='studio-git-commit'){
    const files=args.files, message=args.message?.trim()
    if(!Array.isArray(files)||!files.length||!message||message.length>4000||message.includes('\0')) throw Error('请勾选文件并填写提交说明。')
    if(new Set(files).size!==files.length) throw Error('不能重复提交同一路径。')
    const add=[]
    for(const name of files){
      const matches=s.files.filter(f=>f.path===name)
      if(matches.length!==1) throw Error('文件不在改动清单中，或存在重复的暂存路径。')
      const {status}=matches[0]
      const info=await checkFile(root,name)
      if(status.includes('U') || (status!=='??'&&status[0]!==' '&&status[1]!==' ') || (status[0]==='D'&&info))
        throw Error('请先在 Git 中处理部分暂存、删除后重建的文件或冲突。')
      if(status==='??'||status[0]===' ') add.push(name)
    }
    if(files.join('').length>20000) throw Error('文件路径总长度超出限制，请分批提交。')
    if(add.length) await git(root,'add','--',...add)
    try { await git(root,'commit','--only','--no-gpg-sign','-m',message,'--',...files) }
    catch(e){throw Error('提交未完成，所选文件可能已暂存。'+e.message)}
    return {notice:'已提交到本地。',head:await git(root,'rev-parse','HEAD')}
  }
  if(!['studio-git-push','studio-git-check'].includes(action)||!s.remote||args.remote!==s.remote||args.branch!==s.branch)
    throw Error('请重新确认远端和分支。')
  const ref='refs/heads/'+s.branch
  if(action==='studio-git-push'){
    if(!s.head||args.head!==s.head) throw Error('待推送的提交已改变。')
    await git(root,'push','--no-follow-tags','--',s.remote,s.head+':'+ref)
  }
  const refs=await remoteRefs(root,s.remote,s.branch)
  if(action==='studio-git-push'&&refs[ref]!==s.head) throw Error('远端读回未匹配本地提交，请先核对远端。')
  return {refs,remote:s.remote,branch:s.branch,head:s.head,notice:action==='studio-git-push'?'已推送并读回 '+s.head.slice(0,8):'已核对远端分支和标签。'}
}

export async function releaseAction(root,action,args,current) {
  if(!root || args.projectRoot!==root || current.root!==root || current.project?.root!==root ||
    !path.isAbsolute(root)||path.relative(root,await realpath(root))) throw Error('所选工程路径或身份已变化。')
  if(action.startsWith('studio-release-')) return releases(root,action,args,current)
  return repository(root,action,args,current)
}
