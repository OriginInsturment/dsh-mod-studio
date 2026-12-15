// Read-only. Compile does not run the scaffold's PostBuild or export a Godot PCK.
// All paths used for reads come from this project's tree, never a build record.
import path from 'node:path'
import {createHash} from 'node:crypto'
import {lstat, open, readdir, realpath} from 'node:fs/promises'

const excluded=/^(?:\.git|\.gitignore|\.gitattributes|\.modstudio|\.godot|\.vs|\.idea|\.vscode|\.codex|bin|obj|test-export)$/i
const unavailable=()=>{throw Error('工程文件不是独立的普通文件，或读取时已变化。')}
const optional=async file=>lstat(file).catch(error=>{if(error.code!=='ENOENT')throw error})
const message=error=>error.code?'无法核对工程或测试文件，请检查路径和读取权限。':error.message

async function checkDirectory(dir,stat){
  if(!stat?.isDirectory()||stat.isSymbolicLink()||path.relative(dir,await realpath(dir))!=='')unavailable()
}

// Stream large assets. Check identity before reading and reject mutations while
// hashing. Only retain the bytes needed to parse metadata or binary headers.
async function fingerprint(file,stat,keep=0){
  if(!stat.isFile()||stat.nlink!==1||path.relative(file,await realpath(file))!=='')unavailable()
  const handle=await open(file,'r')
  const same=s=>s.isFile()&&s.nlink===1&&s.dev===stat.dev&&s.ino===stat.ino&&
    s.size===stat.size&&s.mtimeMs===stat.mtimeMs&&s.ctimeMs===stat.ctimeMs
  try{
    if(!same(await handle.stat()))unavailable()
    const hash=createHash('sha256')
    let bytes=0
    const head=Buffer.alloc(Math.min(keep,stat.size))
    for await(const chunk of handle.createReadStream({autoClose:false})){
      if(bytes<head.length)chunk.copy(head,bytes)
      bytes+=chunk.length
      if(bytes>stat.size)unavailable()
      hash.update(chunk)
    }
    if(bytes!==stat.size||!same(await handle.stat())||!same(await lstat(file)))unavailable()
    return {hash:hash.digest('hex'),head}
  }finally{await handle.close()}
}

async function sources({root,modId},metadata=[]){
  if(typeof root!=='string'||!path.isAbsolute(root)||!modId||typeof modId!=='string')unavailable()
  const digest=createHash('sha256').update(JSON.stringify(['test-revision-v1',modId]))
  const texts=new Map()
  async function walk(folder,prefix,stat){
    await checkDirectory(folder,stat)
    for(const name of (await readdir(folder)).sort()){
      if((!prefix&&excluded.test(name))||/\.modstudio\.tmp$/i.test(name)||
        /\.cs\.[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}\.tmp$/i.test(name))continue
      const file=path.join(folder,name), relative=prefix+name
      const info=await lstat(file)
      if(info.isDirectory()){
        await walk(file,relative+'/',info)
        continue
      }
      const capture=metadata.includes(relative)
      if(capture&&info.size>2*1024*1024)throw Error('工程配置或清单过大，无法核对。')
      const result=await fingerprint(file,info,capture?info.size:0)
      digest.update(JSON.stringify([relative,result.hash]))
      if(capture)texts.set(relative,{hash:result.hash,text:result.head.toString('utf8').replace(/^\uFEFF/,'')})
    }
  }
  await walk(root,'',await lstat(root))
  return {revision:digest.digest('hex'),texts}
}

export async function testRevision({root,modId}){
  return (await sources({root,modId})).revision
}

async function readOutput(root,relative){
  const parts=relative.split('/')
  let file=root
  for(const [i,name] of parts.entries()){
    file=path.join(file,name)
    const info=await optional(file)
    if(!info)return null
    if(i===parts.length-1)return fingerprint(file,info,65536)
    await checkDirectory(file,info)
  }
}

// Basic format checks only. Do not load assemblies or start Godot to probe files.
function managedDll(head){
  if(head.length<64||head.readUInt16LE(0)!==0x5a4d)return false
  const pe=head.readUInt32LE(60), opt=pe+24
  if(pe<64||opt+2>head.length||head.readUInt32LE(pe)!==0x4550||!(head.readUInt16LE(pe+22)&0x2000))return false
  const magic=head.readUInt16LE(opt)
  const table=magic===0x20b?112:magic===0x10b?96:0
  const cli=opt+table+14*8
  return table!==0&&cli+8<=head.length&&head.readUInt16LE(pe+20)>=table+15*8&&
    head.readUInt32LE(opt+table-4)>=15&&head.readUInt32LE(cli)>0&&head.readUInt32LE(cli+4)>=72
}
function gameInstall(xml){
  const tags=xml.match(/<Sts2Dir\b/gi)
  if(tags?.length!==1)return null
  const value=/<Sts2Dir>\s*([^<]+?)\s*<\/Sts2Dir>/i.exec(xml)?.[1]
    ?.replaceAll('&amp;','&').replaceAll('&apos;',"'")
  if(!value||!path.isAbsolute(value)||/[\x00-\x1f]|[$@%]\(|%[^%]+%|^[/\\]{2}|&#|&\w+;/.test(value))return null
  if(process.platform==='win32'&&!/^[a-z]:[\\/]/i.test(value))return null
  return path.normalize(value)
}

async function snapshot({root,project}){
  const modId=project?.modId
  if(typeof modId!=='string'||!/^[a-z_][a-z0-9_]{0,63}$/i.test(modId)||/^(?:con|prn|aux|nul|com\d|lpt\d)$/i.test(modId))
    throw Error('此 Mod ID 无法用于辅助测试。')
  const csproj=project.csproj||modId+'.csproj'
  const manifest=modId+'.json'
  if(!/^[^\\/:]+\.csproj$/i.test(csproj)||project.modJsonFile&&project.modJsonFile!==manifest)
    throw Error('请核对工程配置和同名 Mod 清单。')
  const {revision,texts}=await sources({root,modId},[csproj,manifest])
  const xml=texts.get(csproj)?.text.replace(/<!--[\s\S]*?-->/g,'')
  const json=texts.get(manifest)
  if(!xml||!json)throw Error('缺少工程配置或同名 Mod 清单。')
  const assembly=/<AssemblyName>\s*([^<]+?)\s*<\/AssemblyName>/i.exec(xml)?.[1]??path.parse(csproj).name
  if(assembly!==modId)throw Error('程序集名称与 Mod ID 不一致。')
  let data
  try{data=JSON.parse(json.text)}catch{throw Error('无法解析 Mod 清单。')}
  if(data?.id!==modId||data.has_dll!==true||typeof data.has_pck!=='boolean'||typeof data.version!=='string'||
      !data.version.trim()||data.version.length>64||/[\x00-\x1f]/.test(data.version))
    throw Error('请核对清单中的 Mod ID、版本、has_dll 和 has_pck。')
  const framework=/<TargetFramework>\s*(net\d+\.\d+)\s*<\/TargetFramework>/i.exec(xml)?.[1]||'net9.0'
  const outputs={}
  // Compile writes the intermediate assembly. Never take ref/, refint/, a
  // previous release, or an arbitrary DLL found by recursive search.
  for(const base of ['.godot/mono/temp/obj/Debug/','obj/Debug/']){
    for(const dir of [base,base+framework+'/']){
      const relative=dir+modId+'.dll'
      const file=await readOutput(root,relative)
      outputs[relative]=file?{hash:file.hash,managed:managedDll(file.head)}:null
    }
  }
  return {root,modId,csproj,revision,version:data.version,gameRoot:gameInstall(xml),manifestHash:json.hash,pck:data.has_pck,outputs}
}

export async function observeBuild(current){
  try{return await snapshot(current)}
  catch(error){return {revision:'',reason:message(error)}}
}

async function inspect(current,compile,exported){
  const now=await observeBuild(current)
  const {root,modId,revision,version='',gameRoot=null}=now
  const passed=compile?.passed===true&&compile.projectRoot===current.root&&(compile.exitCode??0)===0&&!compile.errors?.length
  const result={passed,artifactCurrent:false,gameRoot,revision,version,files:[]}
  const block=reason=>({...result,reason})
  if(now.reason)return block(now.reason)
  if(!passed)return block('请在当前工程完成一次成功编译。')
  const {beforeBuild:before,afterBuild:after}=compile
  for(const stage of [before,after]){
    if(!stage?.outputs||stage.root!==root||stage.modId!==modId||stage.revision!==revision||
        stage.csproj!==now.csproj||stage.manifestHash!==now.manifestHash||stage.version!==version||
        stage.pck!==now.pck||stage.gameRoot!==gameRoot)
      return block('编译前后的工程内容与当前版本不一致，或缺少编译快照，请重新编译。')
  }
  const changed=[]
  for(const [relative,file] of Object.entries(now.outputs)){
    const prior=before.outputs[relative], observed=after.outputs[relative]
    if(!Object.hasOwn(before.outputs,relative)||!Object.hasOwn(after.outputs,relative)||
        (prior!==null&&!/^[a-f0-9]{64}$/.test(prior?.hash))||
        (file===null?observed!==null:observed?.hash!==file.hash||observed.managed!==file.managed))
      return block('编译后的 DLL 已变化或编译记录不完整，请重新编译。')
    if(file&&file.hash!==prior?.hash)changed.push(relative)
  }
  if(changed.length!==1)return block('无法确定本次新生成或内容变化的唯一 DLL，请清理编译输出后重新编译。')
  const target=changed[0], dll=now.outputs[target]
  if(!dll.managed)return block('DLL 未通过托管程序集文件头检查。')
  if(now.pck&&!exported)return block('清单要求 PCK，请使用独立导出目录 test-export/'+modId+'/ 核对测试包。')
  const files=[
    {name:modId+'.dll',path:path.join(root,target),hash:dll.hash},
    {name:modId+'.json',path:path.join(root,modId+'.json'),hash:now.manifestHash},
  ]
  if(exported){
    // Author must confirm the provenance of the PCK separately. Never trust a
    // receipt supplied by the project, or mix an exported DLL with another build.
    const folder='test-export/'+modId+'/'
    if(now.pck)files.push({name:modId+'.pck'})
    try{
      for(const file of files){
        const entry=await readOutput(root,folder+file.name)
        if(!entry)return block('独立导出目录缺少 '+file.name+'。')
        if(file.hash&&entry.hash!==file.hash)return block('独立导出文件与本次工程或编译结果不一致，'+file.name+'。')
        if(!file.hash&&(entry.head.length<100||entry.head.toString('latin1',0,4)!=='GDPC'||
            ![2,3].includes(entry.head.readUInt32LE(4))||entry.head.readUInt32LE(8)!==4))
          return block('PCK 未通过 Godot 4 文件头检查。')
        file.path=path.join(root,folder,file.name)
        file.hash=entry.hash
      }
    }catch(error){return block(message(error))}
  }
  return {...result,artifactCurrent:true,files}
}

export const inspectArtifacts=(current,compile)=>inspect(current,compile,false)
export const inspectExport=(current,compile)=>inspect(current,compile,true)
