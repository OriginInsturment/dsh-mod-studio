import path from 'node:path'
import {tmpdir} from 'node:os'
import {execFile} from 'node:child_process'
import {lstat,mkdtemp,readdir,realpath,rm,writeFile} from 'node:fs/promises'
import {currentCode,implementationFile} from './implementation-files.mjs'
import {hash,stale} from './review-store.mjs'

export function buildPolicy(cap){
  return cap?.isolated===true&&cap.outputConfined===true?'compile':'skip'
}

export function proposalDigest({scope,groupId,presetRevisions,changes,compileStatus,diagnostics}){
  return hash([scope,groupId,presetRevisions,changes,compileStatus,diagnostics])
}

function targets(files){
  const names=new Set()
  for(const file of files){
    const key=implementationFile(file).toUpperCase()
    if(/\/(?:Registries|Registry|Registrations)\/|(?:Registry|Registration)\.cs$/i.test(file))
      throw Error('注册表由本地管理。')
    if(names.has(key))throw Error('提案包含重复文件。')
    names.add(key)
  }
}

function validate(scope,changes){
  if(!scope||!path.isAbsolute(scope.root)||!scope.modId||!scope.groupId||!scope.revision||
     !scope.presetRevisions||Object.getPrototypeOf(scope.presetRevisions)!==Object.prototype||
     Object.entries(scope.presetRevisions).some(([id,v])=>!id.trim()||typeof v!=='string'||!v.trim())||
     !Array.isArray(scope.approvedFiles)||!Array.isArray(changes)||!changes.length)
    throw Error('提案范围或版本不完整。')
  targets(scope.approvedFiles)
  targets(changes.map(c=>c.file))
  const approved=new Set(scope.approvedFiles)
  for(const {file,before,after,ruleIds} of changes){
    if(!approved.has(file))throw Error('提案超出核准文件范围。')
    if(before!==null&&typeof before!=='string'||typeof after!=='string'||!after.trim()||
       after===before||!after.isWellFormed()||Buffer.byteLength(after)>512*1024||
       !Array.isArray(ruleIds)||ruleIds.some(id=>typeof id!=='string'||!id.trim()))
      throw Error('文件提案或关联规则无效。')
  }
}

async function checkSources(root,changes,signal){
  if(!(await lstat(root)).isDirectory()||path.relative(root,await realpath(root)))
    throw Error('工程目录未经核实或存在链接。')
  for(const {file,before} of changes){
    signal?.throwIfAborted()
    if(await currentCode(root,file)!==before)stale('原文件已变化，请重新核对提案。')
  }
}

// Only use the system .NET 10 installation. No project, PATH, global.json,
// user compiler options, analyzer or plugin participates in this invocation.
const dotnet='C:/Program Files/dotnet'
async function trusted(file){
  if(path.relative(file,await realpath(file)))throw Error('不支持重定向的 SDK。')
  return file
}
async function latest10(folder){
  const base=path.join(dotnet,folder)
  const versions=(await readdir(await trusted(base),{withFileTypes:true}))
    .filter(d=>d.isDirectory()&&/^10\.0\.\d+$/.test(d.name)).map(d=>d.name)
    .sort((a,b)=>Number(b.slice(5))-Number(a.slice(5)))
  if(!versions.length)throw Error('未找到 .NET 10。')
  return path.join(base,versions[0])
}
async function compiler(){
  const host=await trusted(path.join(dotnet,'dotnet.exe'))
  const csc=await trusted(path.join(await latest10('sdk'),'Roslyn/bincore/csc.dll'))
  const pack=await trusted(path.join(await latest10('packs/Microsoft.NETCore.App.Ref'),'ref/net10.0'))
  const refs=(await readdir(pack,{withFileTypes:true}))
    .filter(d=>d.isFile()&&/^[\w.]+\.dll$/i.test(d.name)).map(d=>d.name).sort()
  if(!refs.includes('System.Runtime.dll'))throw Error('缺少框架引用程序集。')
  return {host,csc,pack,refs}
}

const skip=reason=>({compileStatus:'skipped',diagnostics:[reason]})
const limit='仅对本组核准源码和 .NET 10 引用程序集做静态编译，未构建完整工程，未加载游戏或 Mod 依赖。'
function run({host,csc,pack,refs},cwd,units,signal){
  const args=[csc,'/noconfig','/nostdlib+','/nologo','/utf8output','/preferreduilang:en-US',
    '/target:library','/out:Proposal.dll','/lib:'+pack,...refs.map(name=>'/r:'+name),...units]
  return new Promise((resolve,reject)=>{
    signal?.throwIfAborted()
    const child=execFile(host,args,{
      cwd,windowsHide:true,timeout:15000,maxBuffer:1024*1024,encoding:'utf8',
      env:{SystemRoot:process.env.SystemRoot,TEMP:cwd,TMP:cwd,DOTNET_EnableDiagnostics:'0',
        DOTNET_CLI_TELEMETRY_OPTOUT:'1',DOTNET_CLI_HOME:cwd}
    },(err,stdout,stderr)=>{
      signal?.removeEventListener('abort',stop)
      if(err&&(err.code!==1||err.killed))reject(err)
      else resolve({failed:!!err,output:stdout+stderr})
    })
    // Wait for exit before removing the private directory, even on Windows.
    const stop=()=>child.kill()
    signal?.addEventListener('abort',stop,{once:true})
  })
}

export async function isolatedTemp(root){
  const temp=await realpath(tmpdir())
  const relative=path.relative(root,temp)
  const outside=path.isAbsolute(relative)||relative==='..'||relative.startsWith('..'+path.sep)
  if(buildPolicy({isolated:process.platform==='win32',outputConfined:outside})==='compile')return temp
}

// A compiler invocation may stop after declaration errors. Other Roslyn
// versions can also report downstream member errors in the same response.
export function classifyCompilation(failed,lines){
  const errors=lines.filter(line=>/\berror CS\d+:/.test(line))
  if(failed&&!errors.length)return skip('无法核实编译器结果，已跳过静态编译。')
  if(failed&&errors.some(line=>/\berror CS(?:0012|0234|0246|1069):/.test(line)))
    return {compileStatus:'skipped',diagnostics:[limit,'缺少类型或引用，其他错误也可能受影响。请核对完整工程，不自动建议修复。',...lines]}
  return {compileStatus:failed?'failed':'passed',diagnostics:[limit,...lines]}
}

async function compile(root,changes,signal){
  let cwd
  try{
    const temp=await isolatedTemp(root)
    if(!temp)
      return skip('无法隔离编译环境或输出目录，已跳过静态编译。')
    const sdk=await compiler()
    signal?.throwIfAborted()
    cwd=await mkdtemp(path.join(temp,'studio-proposal-'))
    const units=[]
    for(const [i,{after}] of changes.entries()){
      signal?.throwIfAborted()
      const unit='Source'+i+'.cs'
      await writeFile(path.join(cwd,unit),after,{flag:'wx',mode:0o600})
      units.push(unit)
    }
    const {failed,output}=await run(sdk,cwd,units,signal)
    const lines=output.replaceAll(cwd+path.sep,'').split(/\r?\n/).filter(Boolean)
      .map(line=>line.replace(/^Source(\d+)\.cs(?=\()/, (unit,i)=>changes[i]?.file??unit))
    return classifyCompilation(failed,lines)
  }catch{
    signal?.throwIfAborted()
    return skip('无法使用受信任的 .NET 10 SDK 或隔离编译未完成，已跳过静态编译。')
  }finally{
    if(cwd)await rm(cwd,{recursive:true,force:true,maxRetries:3})
  }
}

// Caller supplies local destinations and validated literal edits (including
// the original class identity). Snapshot the complete approval before any I/O.
export async function prepareProposal(scope,changes,signal){
  signal?.throwIfAborted()
  const proposal=structuredClone({scope,changes,groupId:scope?.groupId,presetRevisions:scope?.presetRevisions})
  validate(proposal.scope,proposal.changes)
  const {root}=proposal.scope
  await checkSources(root,proposal.changes,signal)
  Object.assign(proposal,await compile(root,proposal.changes,signal))
  await checkSources(root,proposal.changes,signal)
  signal?.throwIfAborted()
  proposal.digest=proposalDigest(proposal)
  return proposal
}
