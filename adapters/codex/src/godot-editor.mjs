import {spawn} from 'node:child_process'
import {createHash,randomUUID} from 'node:crypto'
import {lstat,open,readdir,realpath} from 'node:fs/promises'
import path from 'node:path'
import {GODOT_VERSION} from '../../../scaffold.js'

const editorName=/^Godot_v(4\.\d+(?:\.\d+)?)-stable_mono_win(?:32|64|arm64)\.exe$/i
// Pin the unpacked 4.5.1 .NET win64 executable, not its ZIP. Cross-check:
// https://forum.godotengine.org/t/windows-defender-warning-after-first-start-of/127492
const knownEditor='549e782967be7c59c32717d2da3c1a719be2ec465c381d3b105e2914a3634f43f25b4208ba750b1a1ffb0e1b8a9a09cc2a19958b0b0312b0ebba18bb0d6c1729'
const missing='未找到可信的 Godot 4 .NET 编辑器。自动查找盘符根目录下 Godot 开头的文件夹，核对 4.5.1 win64 版。其他安装请将 STUDIO_GODOT_DIR 设为可信目录，保留官方文件名和 GodotSharp 文件夹后重启宿主。'
const changed='工程或编辑器已变化，请重新核对路径。'
function inside(base,file){
 const relative=path.relative(base,file)
 return !path.isAbsolute(relative)&&relative!=='..'&&!relative.startsWith('..'+path.sep)
}
async function regular(file){
 const info=await lstat(file,{bigint:true})
 if(!info.isFile()||info.nlink!==1n||path.relative(file,await realpath(file)))throw Error(changed)
 return [info.dev,info.ino,info.size,info.mtimeNs].join('/')
}

async function projectKey(root){
 try{
  const marker=path.join(root,'project.godot')
  const key=await regular(marker)
  const file=await open(marker,'r')
  try{
   const bytes=Buffer.alloc(16384)
   const {bytesRead}=await file.read(bytes)
   if(!/^\s*config_version\s*=\s*5\s*(?:;.*)?$/m.test(bytes.subarray(0,bytesRead).toString('utf8')))throw Error(changed)
   return key
  }finally{await file.close()}
 }catch{throw Error('当前工程根目录缺少可读取的 Godot 4 配置文件 project.godot。请选择完整的 Godot 4 工程。')}
}

// Inspect the portable editor in place. Never run a candidate to probe --version.
async function editorKey(executable,version){
 const dir=path.dirname(executable)
 const files=await Promise.all([executable,path.join(dir,'GodotSharp/Api/Debug/GodotSharpEditor.dll'),
  path.join(dir,'GodotSharp/Tools/GodotTools.dll')].map(regular))
 const file=await open(executable,'r')
 try{
  const {size}=await file.stat()
  const header=Buffer.alloc(4096)
  await file.read(header,0,header.length,0)
  if(header.toString('ascii',0,2)!=='MZ'||header.readUInt32LE(0x3c)>4092||
   header.readUInt32LE(header.readUInt32LE(0x3c))!==0x4550)throw Error(changed)
  const tail=Buffer.alloc(Math.min(4*1024*1024,size))
  await file.read(tail,0,tail.length,size-tail.length)
  if(!tail.includes(Buffer.from('ProductVersion\0'+version+'.stable.mono.official\0','utf16le')))throw Error(changed)
  const hash=createHash('sha512')
  for await(const chunk of file.createReadStream({start:0,autoClose:false}))hash.update(chunk)
  return files.join('|')+'|'+hash.digest('hex')
 }finally{await file.close()}
}

// The installation directory is a host setting. Neither project files nor
// request payloads supply search paths, filenames or command arguments.
async function folders(){
 if(process.platform!=='win32')throw Error('当前仅支持在 Windows 上打开 Godot 4 .NET 编辑器。')
 const configured=process.env.STUDIO_GODOT_DIR
 if(configured){
  if(!/^[a-z]:[\\/]/i.test(configured))throw Error('STUDIO_GODOT_DIR 应为本机 Godot 安装目录的绝对路径。')
  return {dirs:[path.resolve(configured)],trustedDirectory:true}
 }
 const dirs=(await Promise.all([...'CDEFGHIJKLMNOPQRSTUVWXYZ'].map(async letter=>{
  const drive=letter+':\\'
  const list=await readdir(drive,{withFileTypes:true}).catch(()=>[])
  return list.filter(item=>item.isDirectory()&&/^Godot/i.test(item.name)).map(item=>path.join(drive,item.name))
 }))).flat()
 return {dirs}
}

export async function discoverGodot(root,{dirs,trustedDirectory=false},checkExcluded){
 const options=[]
 for(const dir of dirs){
  try{
   if(!path.isAbsolute(dir)||inside(root,dir)||inside(dir,root))continue
   checkExcluded(dir,true)
   if(path.relative(dir,await realpath(dir)))continue
   for(const entry of await readdir(dir,{withFileTypes:true})){
    const match=editorName.exec(entry.name)
    if(match&&entry.isFile())options.push({executable:path.join(dir,entry.name),version:match[1]})
   }
  }catch{continue}
 }
 options.sort((a,b)=>Number(b.version===GODOT_VERSION)-Number(a.version===GODOT_VERSION)||
  b.version.localeCompare(a.version,'en',{numeric:true}))
 for(const option of options){
  try{
   const key=await editorKey(option.executable,option.version)
   if(trustedDirectory||key.endsWith('|'+knownEditor))return {...option,key}
  }catch{continue}
 }
 throw Error(missing)
}

// The editor can execute project tools. Keep host credentials out of its environment.
function editorEnvironment(){
 const allowed=/^(?:SystemRoot|windir|SystemDrive|ComSpec|Path|PATHEXT|TEMP|TMP|USERPROFILE|USERNAME|USERDOMAIN|HOMEDRIVE|HOMEPATH|HOME|APPDATA|LOCALAPPDATA|ProgramData|ProgramFiles(?:\(x86\))?|ProgramW6432|CommonProgramFiles(?:\(x86\))?|CommonProgramW6432|PROCESSOR_ARCHITECTURE|NUMBER_OF_PROCESSORS|PUBLIC|ALLUSERSPROFILE|DOTNET_ROOT(?:_X64|_ARM64|_X86|\(x86\))?|DOTNET_CLI_HOME|NUGET_PACKAGES|MSBuildSDKsPath|LANG|LC_ALL)$/i
 return Object.fromEntries(Object.entries(process.env).filter(([name])=>allowed.test(name)))
}

export function createGodotEditor({checkExcluded,findFolders=folders,spawnEditor=spawn}){
 let pending,launching=false
 return async({root,modId,args,guard})=>{
  const preview=args.action==='b2-godot-preview'
  if(!preview&&args.action!=='b2-godot-open')throw Error('不支持此 Godot 操作。')
  const allowed=preview?['action','projectRoot','modId']:['action','projectRoot','modId','token','confirmed']
  if(Object.keys(args).some(key=>!allowed.includes(key)))throw Error('不接受自定义程序、路径或启动参数。')
  if(!root||!modId||root!==args.projectRoot||modId!==args.modId)throw Error(changed)
  if(launching)throw Error('Godot 正在启动，请稍候。')
  if(preview){
   pending=null
   const marker=await projectKey(root)
   const editor=await discoverGodot(root,await findFolders(),checkExcluded)
   await guard()
   const token=randomUUID()
   pending={root,modId,marker,editor,token,expires:Date.now()+120000}
   return {token,executable:editor.executable,version:editor.version,projectRoot:root,modId}
  }
  const request=pending
  if(!request||args.confirmed!==true||args.token!==request.token||request.expires<=Date.now()||
   request.root!==root||request.modId!==modId)throw Error('请先核对路径并确认信任工程和编辑器。确认两分钟内有效。')
  pending=null
  launching=true
  try{
   const {executable,version,key}=request.editor
   const cwd=path.dirname(executable)
   checkExcluded(cwd,true)
   if(await editorKey(executable,version).catch(()=>null)!==key||await projectKey(root)!==request.marker)throw Error(changed)
   await guard()
   await new Promise((resolve,reject)=>{
    const child=spawnEditor(executable,['--editor','--path',root],{cwd,env:editorEnvironment(),shell:false,stdio:'ignore',detached:true,windowsHide:false})
    child.once('error',reject)
    child.once('spawn',()=>{child.unref();resolve()})
   }).catch(()=>{throw Error('无法启动 Godot，请检查编辑器文件和执行权限。')})
   return {started:true}
  }finally{launching=false}
 }
}
