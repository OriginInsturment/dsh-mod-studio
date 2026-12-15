import path from 'node:path'
import {createHash,randomUUID} from 'node:crypto'
import {constants} from 'node:fs'
import {copyFile,link,lstat,mkdir,open,readdir,realpath,rename,rmdir,unlink} from 'node:fs/promises'
import {hash,stale,withWorkspaceLock} from './review-store.mjs'

export function deploymentState({passed,artifactCurrent,targetKnown,confirmed}){
  if(passed!==true||artifactCurrent!==true||targetKnown!==true)return 'manual'
  return confirmed===true?'ready':'preview'
}

const changed=()=>stale('工程、产物或部署目录已变化，请重新核对。')
const validId=id=>typeof id==='string'&&/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(id)&&
  !/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(id)
const absolute=file=>typeof file==='string'&&path.isAbsolute(file)&&
  (path.resolve(file)===file||path.resolve(file)+path.sep===file)
const inside=(base,file)=>{
  const rel=path.relative(base,file)
  return rel!=='..'&&!rel.startsWith('..'+path.sep)&&!path.isAbsolute(rel)
}
const overlap=(a,b)=>inside(a,b)||inside(b,a)
const fileKey=stat=>[stat.dev,stat.ino,stat.birthtimeNs].join('/')
const statOf=file=>lstat(file,{bigint:true}).catch(e=>{if(e.code!=='ENOENT')throw e})
const active=run=>run?.status==='running'||run?.status==='recovery-required'
const output=({name,hash,action})=>({name,hash,action})
const targetFor=(gameRoot,id)=>path.join(gameRoot,'mods',id)
const backupFor=(dataRoot,runId)=>path.join(dataRoot,'codex','test-backups',runId)
const canonical=target=>process.platform==='win32'?path.resolve(target).toLowerCase():path.resolve(target)
const claimFor=({root,modId,runId,target})=>({root,modId,runId,target:canonical(target)})
const occupied=()=>stale('此目标由其他测试部署占用或归属不明，请先到原工程核对恢复。')
const extensions=['json','dll','pck']

// Launchers and filesystem APIs can include full command lines and local paths
// in their diagnostics. Only pass the failure phase and a known cause to the UI.
function failureReason(phase,error){
  const cause={
    ENOENT:'找不到所需文件。',EACCES:'访问权限不足。',EPERM:'权限不足或文件被占用。',
    EBUSY:'文件正在使用中。',ENOSPC:'磁盘空间不足。',EEXIST:'文件已由其他程序创建。',
    'studio-codex/review-stale':'工程、文件或目标状态已变化。'
  }
  const prefix={apply:'写入测试文件失败。',verify:'启动前核对失败。',launch:'游戏启动失败。'}
  return prefix[phase]+(Object.hasOwn(cause,error?.code)?cause[error.code]:'')
}

// Reject redirected parents as well as links at the leaf. Persist the directory
// identities so swapping in another ordinary directory also invalidates consent.
async function directory(dir){
  if(!absolute(dir))changed()
  const stat=await statOf(dir)
  if(!stat)return null
  if(!stat.isDirectory()||!stat.ino||stat.isSymbolicLink()||path.relative(dir,await realpath(dir)))
    stale('部署路径包含链接或非普通目录，请改用手动测试。')
  return fileKey(stat)
}

async function snapshot(file,links=1n){
  const s=await statOf(file)
  if(!s)return null
  if(!s.isFile()||s.nlink!==links||!s.ino||path.relative(file,await realpath(file)))
    stale('部署文件不是独立普通文件，已停止覆盖。')
  const handle=await open(file,'r')
  try{
    const check=actual=>{
      if(!actual||fileKey(s)!==fileKey(actual)||s.size!==actual.size||s.mtimeNs!==actual.mtimeNs||
         actual.nlink!==links)changed()
    }
    check(await handle.stat({bigint:true}))
    const digest=createHash('sha256')
    for await(const bytes of handle.createReadStream({autoClose:false}))digest.update(bytes)
    check(await handle.stat({bigint:true}))
    check(await statOf(file))
    return {key:fileKey(s),hash:digest.digest('hex')}
  }finally{await handle.close()}
}
async function checkFile(file,expected){
  const current=await snapshot(file)
  if(current?.key!==expected?.key||current?.hash!==expected?.hash)changed()
}

async function checkManifest(file,modId,artifacts){
  const handle=await open(file,'r')
  try{
    if((await handle.stat()).size>2*1024*1024)changed()
    const text=await handle.readFile('utf8')
    let m
    try{m=JSON.parse(text.replace(/^\uFEFF/,''))}catch{stale('无法核对 Mod 清单。')}
    if(m?.id!==modId)stale('清单与当前 Mod 不符，未覆盖其他 Mod。')
    if(artifacts&&(m.version!==artifacts.version||m.has_dll!==true||
      m.has_pck!==artifacts.files.some(f=>f.name===modId+'.pck')))
      stale('清单版本或所需产物不符。')
  }finally{await handle.close()}
}
async function inspectPaths({gameRoot,target,modId}){
  const game=await directory(gameRoot)
  if(!game)stale('游戏目录不可用。')
  const mods=await directory(path.dirname(target))
  if(mods){
    const contents=await readdir(path.dirname(target))
    if(contents.some(name=>name.toUpperCase()===modId.toUpperCase()&&name!==modId))
      stale('存在大小写不同的同名 Mod 目录。')
  }
  return {game,mods,folder:await directory(target)}
}
async function checkPaths(run){
  if(hash(run.dirs)!==hash(await inspectPaths(run)))changed()
}
async function checkContents(run){
  await checkPaths(run)
  if(run.dirs.folder&&(await readdir(run.target)).some(name=>!run.files.some(f=>f.name===name)))
    stale('目标目录含清单外文件，未覆盖。请核对原有 Mod。')
}

async function inspect(identity,artifacts,dataRoot,runId){
  const {root,modId}=identity
  const {gameRoot,version,revision,files}=artifacts
  if(deploymentState({...artifacts,targetKnown:absolute(gameRoot)})==='manual')
    stale(artifacts.reason||'未找到已通过验证的当前产物或游戏目录。')
  const target=targetFor(gameRoot,modId),backup=backupFor(dataRoot,runId)
  if(!absolute(root)||!absolute(dataRoot)||!validId(modId)||!version||!revision||
     overlap(root,path.dirname(target))||overlap(dataRoot,path.dirname(target))||overlap(root,backup)||
     !await directory(root)||!await directory(dataRoot))changed()
  await directory(path.join(dataRoot,'codex'))
  await directory(path.dirname(backup))
  if(await statOf(backup))changed()
  if(!Array.isArray(files)||![2,3].includes(files.length)||
     !extensions.slice(0,files.length).every(ext=>files.some(f=>f.name===modId+'.'+ext)))
    stale('未找到完整的同名 Mod 产物。')
  const run={root,modId,runId,gameRoot,target,backup,version,revision,files:[]}
  if(artifacts.launchKey!==undefined)run.launchKey=artifacts.launchKey
  run.dirs=await inspectPaths(run)
  for(const f of files){
    if(!absolute(f.path)||!inside(root,f.path)||path.basename(f.path)!==f.name)changed()
    const source=await snapshot(f.path)
    if(!source||source.hash!==f.hash)changed()
    const prior=await snapshot(path.join(target,f.name))
    run.files.push({name:f.name,source:f.path,sourceKey:source.key,hash:f.hash,prior,
      action:!prior?'create':prior.hash===f.hash?'keep':'replace'})
  }
  await checkContents(run)
  const manifest=run.files.find(f=>f.name===modId+'.json')
  await checkManifest(manifest.source,modId,artifacts)
  if(run.files.some(f=>f.prior)){
    if(!manifest.prior)stale('目标目录缺少可核对的 Mod 清单。')
    await checkManifest(path.join(target,manifest.name),modId)
  }
  return run
}

// Backups are immutable run-specific files, never binary strings in the journal.
async function backupFiles(run,dataRoot){
  const codex=path.join(dataRoot,'codex')
  for(const dir of [codex,path.dirname(run.backup),run.backup]){
    if(!await directory(dir))await mkdir(dir).catch(e=>{if(e.code!=='EEXIST'||dir===run.backup)throw e})
    else if(dir===run.backup)changed()
    if(!await directory(dir))changed()
  }
  run.backupKey=await directory(run.backup)
  for(const f of run.files){
    if(!f.prior)continue
    await checkPaths(run)
    if(run.backupKey!==await directory(run.backup))changed()
    const target=path.join(run.target,f.name),backup=path.join(run.backup,f.name)
    await checkFile(target,f.prior)
    await copyFile(target,backup,constants.COPYFILE_EXCL)
    if((await snapshot(backup))?.hash!==f.prior.hash)changed()
  }
}
async function checkBackup(run,f){
  if(run.backupKey!==await directory(run.backup))changed()
  if(f.prior&&f.action!=='keep'&&(await snapshot(path.join(run.backup,f.name)))?.hash!==f.prior.hash)changed()
}

const stagedPath=(run,f)=>path.join(run.target,f.name+'.'+run.runId+'.tmp')
async function clearStage(run,f){
  await checkPaths(run)
  const temp=stagedPath(run,f)
  const s=await statOf(temp)
  if(!s)return
  if(!f.stage||![1n,2n].includes(s.nlink)||fileKey(s)!==f.stage.key)changed()
  if(s.nlink===2n&&fileKey(await lstat(path.join(run.target,f.name),{bigint:true}))!==f.stage.key)changed()
  if(f.stage.hash===null){
    // Interrupted before the copy completed. Only the original, unpublished
    // scratch inode is ours. A competing replacement or extra link is not.
    if(!s.isFile()||s.nlink!==1n)changed()
  }else if((await snapshot(temp,s.nlink))?.hash!==f.stage.hash)changed()
  await unlink(temp)
}

// Journal the identity before publication. On interruption, neither a new
// competing file nor another file with the same bytes belongs to this run.
async function publish(run,f,restoring,save,verify){
  const target=path.join(run.target,f.name),temp=stagedPath(run,f)
  const source=restoring?path.join(run.backup,f.name):f.source
  const expected=restoring?f.deployed:f.prior
  const digest=restoring?f.prior.hash:f.hash
  await checkPaths(run)
  await checkFile(target,expected)
  const out=await open(temp,'wx',0o600)
  try{
    const stat=await out.stat({bigint:true})
    if(!stat.ino||!stat.isFile()||stat.nlink!==1n)changed()
    f.stage={key:fileKey(stat),hash:null}
    await save(run)
    await verify()
    await checkPaths(run)
    const input=await open(source,'r')
    try{
      const info=await input.stat({bigint:true})
      if(!info.isFile()||info.nlink!==1n||(!restoring&&fileKey(info)!==f.sourceKey)||
         path.relative(source,await realpath(source)))changed()
      for await(const chunk of input.createReadStream({autoClose:false}))await out.writeFile(chunk)
      await out.sync()
    }finally{await input.close()}
  }finally{await out.close()}
  const staged=await snapshot(temp)
  if(staged?.key!==f.stage.key||staged.hash!==digest)changed()
  f.stage=staged
  if(restoring)f.restored=f.stage
  else f.deployed=f.stage
  await save(run)
  await verify()
  await checkPaths(run)
  await checkFile(temp,f.stage)
  await checkFile(target,expected)
  if(!expected)await link(temp,target)
  else await rename(temp,target)
  await clearStage(run,f)
  await checkFile(target,f.stage)
  delete f.stage
}

function receipt(run,message){
  if(!run)return {run:null}
  const {runId,version,gameRoot,target,backup,revision,status,blocked,files,startedAt,log,reason}=run
  return {run:{runId,version,gameRoot,target,backup,revision,status,blocked:[...blocked],files:files.map(output),
    ...(reason?{reason}:{}),...(startedAt?{startedAt}:{}),...(log?{log}:{})},...(message?{message}:{})}
}

// The host holds withWorkspaceLock. No renderer path, program or binary data
// participates in apply or restore. Only one unresolved run may own a target.
export function createDeployment({store,verify,artifacts,launch,checkpoint,dataRoot}){
  const pending=new Map()
  const key=({root,modId})=>JSON.stringify([root,modId])
  async function load({root,modId}){
    const record=await store.get(root,modId)
    if(record==null)return null
    const {signature,...run}=structuredClone(record)
    if(signature!==hash(run)||run.root!==root||run.modId!==modId||!validId(modId)||
       !absolute(run.gameRoot)||!/^[-a-f0-9]{36}$/.test(run.runId)||
       (run.claimNonce!==undefined&&!/^[-a-f0-9]{36}$/.test(run.claimNonce))||
       run.target!==targetFor(run.gameRoot,modId)||run.backup!==backupFor(dataRoot,run.runId)||
       !Array.isArray(run.files)||run.files.some(f=>!extensions.some(ext=>f.name===modId+'.'+ext)))
      stale('测试部署记录与工程不符，已停止处理。')
    return run
  }
  async function save(run){
    await store.save(run.root,{...structuredClone(run),signature:hash(run)})
  }

  // Different projects share the same game directory. The project lock alone
  // cannot serialize an old owner's cleanup against another project's claim.
  const claims=path.join(dataRoot,'codex','test-targets')
  const claimPath=run=>path.join(claims,hash(canonical(run.target))+'.json')
  async function owner(run,locked=false){
    const file=claimPath(run),info=await statOf(file)
    if(!info)return null
    if(!info.isFile()||![1n,2n].includes(info.nlink)||info.size>65536n)occupied()
    const handle=await open(file,'r')
    try{
      if(fileKey(await handle.stat({bigint:true}))!==fileKey(info))occupied()
      let claim
      try{claim=JSON.parse(await handle.readFile('utf8'))}catch{occupied()}
      if(!absolute(claim?.root)||!validId(claim.modId)||claim.target!==canonical(run.target))occupied()
      const journal=await load(claim)
      if(!journal||hash(claimFor(journal))!==hash(claim))occupied()
      if(info.nlink===2n){
        // A crash may have left both names for a fully published claim.
        // Only detach this exact sibling while holding the target lock.
        const temp=file+'.'+(journal.claimNonce??journal.runId)+'.tmp'
        const other=await statOf(temp)
        if(!other?.isFile()||fileKey(other)!==fileKey(info))occupied()
        if(locked)await unlink(temp)
      }
      return {journal,key:fileKey(info)}
    }finally{await handle.close()}
  }
  const settled=run=>run.status==='restored'||run.status==='rolled-back'
  const sameOwner=(a,b)=>hash(claimFor(a))===hash(claimFor(b))
  async function stillOwned(identity,run){
    await verify(identity)
    if(!await directory(claims))occupied()
    const current=await owner(run)
    if(!current||!sameOwner(current.journal,run)||!active(current.journal))occupied()
  }
  async function drop(run,prior){
    if(!settled(prior.journal))occupied()
    const file=claimPath(run)
    if(fileKey(await lstat(file,{bigint:true}))!==prior.key)occupied()
    await unlink(file)
  }
  async function publishClaim(run){
    const file=claimPath(run),temp=file+'.'+run.claimNonce+'.tmp'
    const handle=await open(temp,'wx',0o600)
    let key
    try{
      try{
        key=fileKey(await handle.stat({bigint:true}))
        await handle.writeFile(JSON.stringify(claimFor(run)))
        await handle.sync()
      }finally{await handle.close()}
      const info=await statOf(temp)
      if(!info?.isFile()||info.nlink!==1n||fileKey(info)!==key)occupied()
      // Atomic create-if-absent. A rename could overwrite a competing claim.
      await link(temp,file)
    }finally{
      const info=await statOf(temp)
      if(info?.isFile()&&fileKey(info)===key)await unlink(temp)
    }
  }
  async function targetClaim(run,mode){
    await directory(path.dirname(claims))
    if(!await directory(claims)){
      if(mode==='preview')return
      await mkdir(claims).catch(e=>{if(e.code!=='EEXIST')throw e})
      if(!await directory(claims))occupied()
    }
    if(mode==='preview'){
      const current=await owner(run)
      if(current&&!settled(current.journal))occupied()
      return
    }
    return withWorkspaceLock(claims,async()=>{
      const current=await owner(run,true)
      // The prepared journal is saved before publication. Until claimed is
      // durable no target mutation can start. Another project may already
      // have installed and restored the same bytes with new file identities.
      const unstarted=mode==='restore'&&run.claimNonce&&!run.claimed&&!run.startedAt&&
        !run.createdMods&&!run.createdFolder&&!run.removingMods&&!run.removingFolder&&
        run.files.every(f=>!f.stage&&!f.deployed&&!f.published&&!f.restored&&!f.removing)
      if(unstarted){
        run.status='restored'
        run.blocked=[]
        if(!current||!sameOwner(current.journal,run)){
          await save(run)
          return
        }
      }
      if(mode==='release'||unstarted){
        if(!current||!sameOwner(current.journal,run))occupied()
        await save(run)
        const done=await owner(run)
        if(!done||current.key!==done.key||!sameOwner(done.journal,run))occupied()
        await drop(run,done)
        return
      }
      if(mode==='restore'){
        if(!current||!sameOwner(current.journal,run)||!active(current.journal))occupied()
        return
      }else{
        // Don't strand an earlier completed claim when changing game paths.
        const last=await load(run)
        if(last&&!settled(last))occupied()
        if(current)await drop(run,current)
        if(last&&canonical(last.target)!==canonical(run.target)){
          const old=await owner(last,true)
          if(old&&sameOwner(old.journal,last))await drop(last,old)
        }
      }
      // Each attempt has a unique temporary name, so an incomplete,
      // unpublished file cannot block the canonical target claim.
      run.claimNonce=randomUUID()
      await save(run)
      await publishClaim(run)
      run.claimed=true
      await save(run)
    })
  }
  async function read(identity){
    await verify(identity)
    return receipt(await load(identity))
  }
  async function preview(identity){
    pending.delete(key(identity))
    await verify(identity)
    try{
      if(active(await load(identity)))stale('请先恢复上一次测试部署。')
      const run=await inspect(identity,await artifacts(identity),dataRoot,randomUUID())
      await targetClaim(run,'preview')
      const token=randomUUID()
      pending.set(key(identity),{token,run,expires:Date.now()+10*60*1000})
      return {state:'preview',token,target:run.target,backup:run.backup,files:run.files.map(output),
        version:run.version,revision:run.revision}
    }catch(e){
      const reason=e?.code==='studio-codex/review-stale'?e.message:'无法核对工程和部署目录，请检查路径和读取权限。'
      return {state:'manual',reason,target:'',backup:'',files:[],version:'',revision:''}
    }
  }

  async function recover(identity,run,failure){
    const verifyProject=()=>stillOwned(identity,run)
    const blocked=[],todo=[],expected=new Map()
    run.status='recovery-required'
    let keptEmpty=false
    const stop=async(reason='检测到文件变化或占用，已停止恢复。请核对目标与备份后重试。')=>{
      run.blocked=blocked.length?blocked:run.files.map(f=>f.name)
      await save(run)
      return receipt(run,(run.reason??'')+reason)
    }
    // Preflight all files before restoring any, including interrupted writes.
    try{
      await verifyProject()
      if(run.backupKey!==await directory(run.backup))changed()
      // The previous process may have exited between rmdir and the receipt.
      if(run.removingFolder&&!await statOf(run.target)){
        run.createdFolder=false
        run.dirs.folder=null
      }
      if(run.removingMods&&!await statOf(path.dirname(run.target))){
        run.createdMods=false
        run.dirs.mods=null
      }
      // A crash between mkdir and its journal entry leaves the directory's
      // ownership unknown. Never remove it, even if it is currently empty.
      if(!run.dirs.folder&&!run.removingFolder&&!run.removingMods&&
         run.files.every(f=>!f.prior&&!f.deployed&&!f.stage)){
        const dirs=await inspectPaths(run)
        if(run.dirs.game!==dirs.game||(run.dirs.mods&&run.dirs.mods!==dirs.mods))changed()
        const unknown=!run.dirs.mods&&dirs.mods?path.dirname(run.target):dirs.folder?run.target:null
        if(unknown){
          if((await readdir(unknown)).length)changed()
          run.dirs=dirs
          run.createdMods=false
          run.createdFolder=false
          keptEmpty=true
        }
      }
      await checkPaths(run)
      for(const f of run.files){
        const temp=stagedPath(run,f)
        if(!await statOf(temp))continue
        try{await clearStage(run,f)}
        catch{blocked.push(path.basename(temp))}
      }
      if(blocked.length)return stop('无法确认或清理暂存文件，请核对目标目录，将列出的暂存文件移出后重试。')
      await checkContents(run)
    }catch{return stop()}
    for(const f of run.files){
      const file=path.join(run.target,f.name)
      try{
        if(!f.deployed){
          await checkFile(file,f.prior)
          expected.set(f,f.prior)
          continue
        }
        const current=await snapshot(file)
        expected.set(f,current)
        if(f.restored&&current?.key===f.restored.key&&current.hash===f.restored.hash)continue
        if(!f.published&&current?.key===f.prior?.key&&current?.hash===f.prior?.hash)continue
        if(!current&&f.removing)continue
        if(current?.key!==f.deployed.key||current.hash!==f.deployed.hash)changed()
        await checkBackup(run,f)
        todo.push(f)
      }catch{blocked.push(f.name)}
    }
    if(blocked.length)return stop()
    await save(run)
    for(const [i,f] of todo.reverse().entries()){
      try{
        await verifyProject()
        await checkContents(run)
        if(i>0){
          for(const [other,state] of expected){
            if(other===f)continue
            try{await checkFile(path.join(run.target,other.name),state)}
            catch{blocked.push(other.name);return stop()}
          }
        }
        if(f.prior){
          await checkBackup(run,f)
          await publish(run,f,true,save,verifyProject)
        }else{
          f.removing=true
          await save(run)
          await checkPaths(run)
          const target=path.join(run.target,f.name)
          await checkFile(target,f.deployed)
          await unlink(target)
        }
        expected.set(f,f.restored??null)
        await save(run)
        await checkpoint?.(i,f.name,'restore')
      }catch{
        blocked.push(f.name)
        return stop()
      }
    }
    try{
      await verifyProject()
      await checkContents(run)
      for(const [f,state] of expected)await checkFile(path.join(run.target,f.name),state)
      if(run.createdFolder){
        run.removingFolder=true
        await save(run)
        await checkPaths(run)
        await rmdir(run.target)
        run.dirs.folder=null
        run.createdFolder=false
        await save(run)
      }
      if(run.createdMods){
        run.removingMods=true
        await save(run)
        await checkPaths(run)
        const mods=path.dirname(run.target)
        if(!(await readdir(mods)).length)await rmdir(mods)
      }
    }catch{return stop()}
    run.status=failure?'rolled-back':'restored'
    run.blocked=[]
    await targetClaim(run,'release')
    return receipt(run,keptEmpty?'未写入测试文件，已解除占用并保留归属不明的空目录。':
      failure?run.reason+'已回退本次写入。':'已恢复测试前的文件。')
  }

  async function apply(identity,approval){
    const id=key(identity),ticket=pending.get(id)
    if(!ticket||approval?.confirm!==true||approval.token!==ticket.token)stale('请核对部署预览后确认。')
    pending.delete(id)
    await verify(identity)
    if(ticket.expires<=Date.now()||active(await load(identity)))changed()
    const run=await inspect(identity,await artifacts(identity),dataRoot,ticket.run.runId)
    if(hash(run)!==hash(ticket.run))changed()
    await backupFiles(run,dataRoot)
    run.status='recovery-required'
    run.blocked=[]
    await targetClaim(run,'apply')
    const verifyProject=()=>stillOwned(identity,run)
    let result,phase='apply'
    try{
      await verifyProject()
      await checkContents(run)
      if(!run.dirs.mods){
        await mkdir(path.dirname(run.target))
        run.dirs.mods=await directory(path.dirname(run.target))
        run.createdMods=true
        await save(run)
      }
      if(!run.dirs.folder){
        await checkPaths(run)
        await mkdir(run.target)
        run.dirs.folder=await directory(run.target)
        run.createdFolder=true
        await save(run)
      }
      for(const [i,f] of run.files.entries()){
        await verifyProject()
        await checkContents(run)
        for(const other of run.files){
          if(other!==f)await checkFile(path.join(run.target,other.name),other.deployed??other.prior)
        }
        await checkBackup(run,f)
        if(f.action==='keep')continue
        await publish(run,f,false,save,verifyProject)
        f.published=true
        await save(run)
        await checkpoint?.(i,f.name,'apply')
      }
      phase='verify'
      await verifyProject()
      const fresh=await artifacts(identity)
      if(fresh.passed!==true||fresh.artifactCurrent!==true||fresh.revision!==run.revision||fresh.launchKey!==run.launchKey||
         fresh.gameRoot!==run.gameRoot||fresh.version!==run.version||fresh.files.length!==run.files.length)changed()
      await checkContents(run)
      for(const [i,f] of run.files.entries()){
        const current=fresh.files[i]
        if(current.name!==f.name||current.path!==f.source||current.hash!==f.hash)changed()
        await checkFile(f.source,{key:f.sourceKey,hash:f.hash})
        await checkBackup(run,f)
        await checkFile(path.join(run.target,f.name),f.deployed??f.prior)
      }
      await verifyProject()
      run.startedAt=Date.now()
      phase='launch'
      result=await launch({root:run.root,modId:run.modId,gameRoot:run.gameRoot,runId:run.runId,
        ...(run.launchKey===undefined?{}:{launchKey:run.launchKey})})
    }catch(error){
      run.reason=failureReason(phase,error)
      return recover(identity,run,true)
    }
    // A failed journal write after spawn must never replace loaded game files.
    if(result?.log)run.log=result.log
    run.status='running'
    await save(run)
    return receipt(run)
  }
  async function restore(identity,approval){
    await verify(identity)
    const run=await load(identity)
    if(!active(run)||approval?.confirm!==true||approval.runId!==run.runId)
      stale('恢复确认与本次测试部署不符。')
    await targetClaim(run,'restore')
    if(run.status==='restored')return receipt(run,'本次未写入测试文件，已结束部署记录。')
    return recover(identity,run,false)
  }
  return {preview,apply,restore,read,reset:()=>pending.clear()}
}
