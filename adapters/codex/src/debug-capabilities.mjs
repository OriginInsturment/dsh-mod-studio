import path from 'node:path'
import {createHash} from 'node:crypto'
import {lstat,open,readdir,realpath,mkdir} from 'node:fs/promises'
import {hash,withWorkspaceLock} from './review-store.mjs'

export function debugCapabilities(project,targets={}){
  const targetVersion=targets.gameVersion||project.gameVersion||''
  const minimumVersion=targets.manifest?.min_game_version||project.modJson?.min_game_version||''
  const library=({base:'BaseLib',ritsu:'RitsuLib',none:'无基础库'})[project.library]||'基础库待核对'
  return {referenceVersion:'0.111.1',targetVersion,minimumVersion,library,automatic:false,
    reason:(!targetVersion?'尚未确认目标游戏版本。':String(targetVersion).replace(/^v/,'')!=='0.111.1'?'目标版本与命令参考版本不同。':'')+
      '当前工程没有经实机验证的独立调试接口，自动执行不可用。'}
}
export function allowRelease(m){
  return m?.verified===true&&m.debugEnabled===false&&Array.isArray(m.debugFiles)&&m.debugFiles.length===0
}
const canonical=p=>process.platform==='win32'?path.resolve(p).toLowerCase():path.resolve(p)
const inside=(root,file)=>{
  const relative=path.relative(root,file)
  return relative!=='..'&&!relative.startsWith('..'+path.sep)&&!path.isAbsolute(relative)
}
const fail=reason=>{throw Error(reason)}
const privateName=/^(?:\.env(?:\..*)?|\.ssh|\.aws|\.nuget|\.codex|\.dsh|credentials?|secrets?)(?:\.json)?$|\.(?:pem|key|pfx|p12|sav|keystore)$/i
const testDir=/^(?:debug|exportdebug|test-export|test-tools|testtools|test-logs|test-targets|test-backups|debugtools|debug-tools|studio-debug|\.modstudio|\.godot|\.git|obj)$/i
const residue=name=>testDir.test(name)||/\.(?:pdb|dbg|dmp|log|tmp|bak|user|csproj|sln|cs|vdf)$/i.test(name)||
  /(?:^|[_.-])(?:debug(?:ger|tools|bridge|harness)?|testtools|testbridge|testharness|testhost|testadapter|test-run|test-only|modstudiodebug|studio-debug|devtools|hotreload)(?:[_.-]|$)/i.test(name)||
  /(?:DebugTools|TestTools|DebugBridge|TestBridge|DebugHarness|TestHarness|StudioDebug)\.(?:dll|pck|json)$/i.test(name)
const stable=(a,b)=>a.dev===b.dev&&a.ino===b.ino&&a.size===b.size&&a.mtimeNs===b.mtimeNs&&a.ctimeNs===b.ctimeNs
const stat=file=>lstat(file,{bigint:true})
async function check(file,dir){
  const s=await stat(file)
  if(s.isSymbolicLink()||path.relative(file,await realpath(file))||
    (dir?!s.isDirectory():!s.isFile()||s.nlink!==1n))fail('正式包包含链接或非普通文件，请核对目录。')
  return s
}

async function digestFile(file,manifest){
  const before=await check(file,false)
  if(manifest&&before.size>2097152n)fail('正式包清单过大。')
  const fd=await open(file,'r')
  const sha=createHash('sha256'),chunks=[]
  try{
    if(!stable(before,await fd.stat({bigint:true})))fail('正式包文件已变化。')
    for await(const data of fd.createReadStream({autoClose:false})){
      sha.update(data)
      if(manifest)chunks.push(data)
    }
    if(!stable(before,await fd.stat({bigint:true})))fail('正式包文件已变化。')
    return {hash:sha.digest('hex'),size:Number(before.size),before,
      ...(manifest?{text:new TextDecoder('utf8',{fatal:true}).decode(Buffer.concat(chunks))}:{})}
  }finally{await fd.close()}
}
function flags(value,report){
  if(!value||typeof value!=='object')return
  for(const [key,field] of Object.entries(value)){
    const k=key.replace(/[-_]/g,'').toLowerCase()
    if(['debug','debugenabled','enabledebug','debugmode','testmode','testing','debugbuild','testonly','isdebug'].includes(k)&&field!==false)
      report.debugEnabled=true
    if(['buildtype','configuration','buildconfiguration'].includes(k)&&/^(?:debug|exportdebug|test)$/i.test(field))report.debugEnabled=true
    if(['debugfiles','debugmodules','testmodules'].includes(k)&&(!Array.isArray(field)||field.length))
      report.debugFiles.push('清单 · '+key)
    flags(field,report)
  }
}

// Inspect the actual tree twice for identity and snapshot the bytes, including
// nested resources. No caller-supplied "verified" flag participates.
export async function inspectRelease({root,project,folder,activeTargets=[],debugHashes=[]}){
  const report={folder,files:[],verified:false,debugEnabled:false,debugFiles:[],digest:'',reason:'',allowed:false}
  try{
    const id=project?.modId
    if(!id||!/^[a-z0-9_][a-z0-9_.-]{0,63}$/i.test(id)||!path.isAbsolute(root)||!path.isAbsolute(folder)||
       path.relative(root,await realpath(root))||inside(folder,root))fail('请选择独立的正式包目录。')
    folder=path.resolve(folder)
    const relative=inside(root,folder)?path.relative(root,folder):folder
    if(relative.split(path.sep).some(name=>testDir.test(name)))fail('测试、调试目录或工程内部记录不能用作正式包。')
    if(!Array.isArray(activeTargets)||activeTargets.some(dir=>inside(dir,folder)||inside(folder,dir)))
      fail('正式包与正在测试或待恢复的部署目录重叠。')
    const paths=[],seen=new Set(),manifest=id+'.json'
    let json
    async function walk(dir,prefix){
      paths.push([dir,await check(dir,true),true])
      for(const name of (await readdir(dir)).sort()){
        const file=path.join(dir,name),rel=prefix+name
        if(/[\x00-\x1f\\:\uFFFD]|[. ]$/.test(name)||seen.has(rel.toLowerCase()))fail('正式包路径有歧义。')
        seen.add(rel.toLowerCase())
        if(privateName.test(name))fail('正式包中发现不应公开的配置、存档或密钥文件，请移出后重新核对。')
        if(rel.split('/').some(residue))report.debugFiles.push(rel)
        const info=await stat(file)
        if(info.isDirectory()){
          await walk(file,rel+'/')
          continue
        }
        const {before,hash,size,text}=await digestFile(file,rel===manifest)
        if(/\.dll$/i.test(rel)&&debugHashes.includes(hash)&&!report.debugFiles.includes(rel))report.debugFiles.push(rel)
        paths.push([file,before,false])
        report.files.push({path:rel,hash,size})
        if(rel===manifest)json=text
      }
    }
    await walk(folder,'')
    if(!json)fail('正式包缺少同名清单 '+manifest+'。')
    let data
    try{data=JSON.parse(json)}catch{fail('正式包清单不是可读取的 JSON。')}
    if(data?.id!==id||typeof data.version!=='string'||!data.version.trim()||
      project.version&&project.version!==data.version||typeof data.has_dll!=='boolean'||typeof data.has_pck!=='boolean'||
      !data.has_dll&&!data.has_pck)fail('正式包清单的 Mod ID、版本或产物声明不匹配。')
    flags(data,report)
    for(const ext of ['dll','pck']){
      const name=id+'.'+ext
      const entry=report.files.find(f=>f.path===name)
      if(data['has_'+ext]?!entry?.size:!!entry)fail('正式包文件与清单声明不一致，请核对 '+name+'。')
    }
    if(report.files.some(f=>/\.(dll|pck|exe|so|dylib|zip|7z|rar)$/i.test(f.path)&&
      ![id+'.dll',id+'.pck'].includes(f.path))&&!report.debugFiles.length)
      fail('正式包包含清单外的程序、资源包或归档，无法核实用途。')
    for(const [file,info,dir] of paths)if(!stable(info,await check(file,dir)))fail('正式包已变化，请重新核对。')
    report.modId=id
    report.version=data.version
    report.verified=true
    report.digest=hash([canonical(folder),id,data.version,report.files,report.debugEnabled,report.debugFiles])
    report.allowed=allowRelease(report)
    if(!report.allowed)report.reason=report.debugEnabled?'正式包清单仍启用调试或测试模式。':'请移除调试文件：'+report.debugFiles.slice(0,6).join('、')
  }catch(e){report.reason=e.code?'无法核实正式包目录或文件，请重新检查。':e.message}
  return report
}
export function requireRelease(report){
  if(!allowRelease(report)||!report.digest||!report.allowed)fail(report?.reason||'未核实正式包文件清单。')
  return report
}

export async function verifyReleaseCopy(folder,report){
  requireRelease(report)
  const copy=await inspectRelease({root:path.dirname(folder),folder,project:{modId:report.modId,version:report.version}})
  if(!copy.allowed||hash(copy.files)!==hash(report.files))fail('工坊副本与核对清单不符，请重新生成。')
}

export async function withReleaseTargets({dataRoot,guardData,local,root},fn){
  const dir=await guardData(path.join(dataRoot,'codex','test-targets'))
  await mkdir(dir,{recursive:true})
  await check(dir,true)
  // Same mutex and lock order as test deployment: project, then target.
  return withWorkspaceLock(dir,async()=>{
    await check(dir,true)
    const active=new Set(),debugHashes=new Set()
    const compile=await local.compile.get(root)
    for(const value of Object.values(compile?.afterBuild?.outputs??{}))if(value?.hash)debugHashes.add(value.hash)
    // A missing claim does not mean a deployment has been restored. The
    // journal may have survived a failed claim or a partial recovery.
    const journals=await guardData(path.join(dataRoot,'codex','test-deployments'))
    const records=await readdir(journals).catch(e=>{if(e.code==='ENOENT')return [];throw e})
    if(records.length)await check(journals,true)
    for(const name of records){
      if(!name.endsWith('.json'))continue
      const {text}=await digestFile(await guardData(path.join(journals,name)),true)
      const {signature,...run}=JSON.parse(text)
      if(signature!==hash(run)||!path.isAbsolute(run.target)||!Array.isArray(run.files)||
         !['running','recovery-required','restored','rolled-back'].includes(run.status))fail('无法核实测试部署记录。')
      if(!['restored','rolled-back'].includes(run.status))active.add(run.target)
      for(const f of run.files)if(/\.dll$/i.test(f.name)&&f.hash)debugHashes.add(f.hash)
    }
    for(const name of await readdir(dir)){
      if(!name.endsWith('.json'))continue
      const file=await guardData(path.join(dir,name))
      const {text}=await digestFile(file,true)
      const claim=JSON.parse(text)
      if(!path.isAbsolute(claim.target)||!path.isAbsolute(claim.root)||name!==hash(canonical(claim.target))+'.json')
        fail('测试目录占用记录无法核实。')
      const record=await local.testDeployments.get(claim.root,claim.modId)
      if(!record)fail('测试部署记录缺失，无法确定发布范围。')
      const {signature,...run}=record
      if(signature!==hash(run)||run.root!==claim.root||run.modId!==claim.modId||run.runId!==claim.runId||
        canonical(run.target)!==claim.target)fail('测试部署记录不一致。')
      if(!['restored','rolled-back'].includes(run.status))active.add(run.target)
    }
    return fn([...active],[...debugHashes])
  })
}
