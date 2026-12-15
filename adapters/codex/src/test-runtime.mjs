import {spawn} from 'node:child_process'
import {createHash} from 'node:crypto'
import {open,lstat,realpath,mkdir} from 'node:fs/promises'
import path from 'node:path'
import {detectGameInstall} from '../../../scaffold.js'
import {stale} from './review-store.mjs'

const blocked=()=>stale('无法确认当前 Steam 游戏安装及启动程序，请改为手动测试。')
async function regular(file){
  const info=await lstat(file,{bigint:true})
  if(!info.isFile()||info.nlink!==1n||info.isSymbolicLink()||path.relative(file,await realpath(file)))blocked()
  return info
}

// Never spawn a path supplied by a panel, project file or model. The game's
// configured directory must also be the install independently found by Studio.
export async function checkGame(root){
  if(process.platform!=='win32'||!root||!path.isAbsolute(root))blocked()
  const detected=await detectGameInstall()
  if(!detected||path.relative(root,detected)||path.relative(root,await realpath(root)))blocked()
  const executable=path.join(root,'SlayTheSpire2.exe')
  const exe=await regular(executable)
  const data=await regular(path.join(root,'data_sts2_windows_x86_64','sts2.dll'))
  const manifest=path.join(root,'..','..','appmanifest_2868840.acf')
  const info=await regular(manifest)
  if(info.size>1048576n||path.basename(path.dirname(root)).toLowerCase()!=='common')blocked()
  const fd=await open(manifest,'r')
  try{
    const text=await fd.readFile('utf8')
    if(!/"appid"\s+"2868840"/i.test(text)||/"installdir"\s+"([^"]+)"/i.exec(text)?.[1]!==path.basename(root))blocked()
  }finally{await fd.close()}
  return createHash('sha256').update([exe.dev,exe.ino,exe.size,exe.mtimeNs,data.ino,data.mtimeNs,info.ino].join('/')).digest('hex')
}
const launch=({gameRoot,log})=>new Promise((resolve,reject)=>{
  const child=spawn(path.join(gameRoot,'SlayTheSpire2.exe'),['--log-file',log],{
    cwd:gameRoot,shell:false,stdio:'ignore',detached:true,windowsHide:false})
  child.once('error',reject)
  child.once('spawn',()=>{child.unref();resolve()})
})
const logPath=(dataRoot,id)=>{
  if(!/^[0-9a-f-]{36}$/.test(id))blocked()
  return path.join(dataRoot,'codex','test-logs',id+'.log')
}
export function testRuntime({dataRoot,guardData,checkExcluded,runtime}){
  const check=runtime?.checkGame??checkGame
  async function key(gameRoot){
    if(!gameRoot)blocked()
    checkExcluded(gameRoot,true)
    const result=await check(gameRoot)
    if(typeof result!=='string'||!result)blocked()
    return result
  }
  async function start(request){
    const {gameRoot,runId,launchKey}=request
    const log=await guardData(logPath(dataRoot,runId))
    await mkdir(path.dirname(log),{recursive:true})
    if(path.relative(path.dirname(log),await realpath(path.dirname(log))))blocked()
    const fd=await open(log,'wx',0o600)
    await fd.close()
    if(await key(gameRoot)!==launchKey)blocked()
    await (runtime?.launch??launch)({...request,log})
    return {log}
  }
  async function read(run){
    const file=await guardData(logPath(dataRoot,run.runId))
    if(run.log!==file)stale('缺少本次运行日志。')
    const info=await regular(file)
    if(!info.size)return {text:'',message:'当前运行没有可读输出。可粘贴游戏日志。'}
    const fd=await open(file,'r')
    try{
      const now=await fd.stat({bigint:true})
      if(now.ino!==info.ino||now.dev!==info.dev||now.nlink!==1n)blocked()
      const length=Number(now.size<131072n?now.size:131072n)
      const buf=Buffer.alloc(length)
      const {bytesRead}=await fd.read(buf,0,length,Number(now.size)-length)
      let text=buf.toString('utf8',0,bytesRead).replaceAll('\0','')
      if(now.size>BigInt(length))text=text.slice(text.indexOf('\n')+1)
      const truncated=now.size>BigInt(length)||text.length>32000
      return {text:text.slice(-32000),message:truncated?'仅载入本次日志末尾 32000 字以内。请逐行核对。':'已读取本次专用日志。请移除无关或敏感内容。'}
    }finally{await fd.close()}
  }
  return {key,start,read}
}
