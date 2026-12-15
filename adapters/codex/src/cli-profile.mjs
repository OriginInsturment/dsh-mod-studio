import {statSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {homedir} from 'node:os'
import path from 'node:path'

export class CliProfileError extends Error {}

// Only Codex reads config.toml. A metadata change (even an unrelated edit)
// invalidates new cache hits and suspended work, never historical reviews.
export function cliProfile(){
  const home=process.env.CODEX_HOME||path.join(homedir(),'.codex')
  const unreadable=new CliProfileError('无法核对本机 Codex CLI 配置，请检查配置目录。')
  if(!path.isAbsolute(home))throw unreadable
  const file=path.join(home,'config.toml')
  const hash=createHash('sha256').update(file)
  try{
    const st=statSync(file,{bigint:true})
    if(!st.isFile())throw unreadable
    hash.update([st.dev,st.ino,st.ctimeNs,st.mtimeNs,st.size].join(':'))
  }catch(error){
    if(error.code!=='ENOENT')throw unreadable
    hash.update('absent')
  }
  return hash.digest('hex')
}

// A proposal is valid only under the configuration approved for its plan.
// A deleted, unreadable or switched profile cannot authorize a later write.
export function matchesCliProfile(plan,runner){
  if(plan.executor==='dsh'&&runner.nativeSelection){
    try{return JSON.stringify(plan.nativeSelection??null)===JSON.stringify(runner.nativeSelection()??null)}
    catch{return false}
  }
  if(plan.executor!=='cli')return true
  try{return !!plan.profile&&plan.profile===runner.cliProfile()}
  catch{return false}
}

export function checkProfile(expected){
  if(!expected||expected!==cliProfile())
    throw new CliProfileError('本机 Codex CLI 配置已变化，请重新核对发送范围。')
}

const failure=()=>new CliProfileError('无法确认本机 Codex CLI 已禁用所有 MCP 服务，未发送材料。')
const empty='No MCP servers configured yet. Try `codex mcp add my-tool -- my-command`.'

// Do not ask for JSON (which may contain environment values). Accept the
// known plain-text tables only. Never return command lines, URLs or errors.
function parse(text){
  if(text.trim()===empty)return []
  const rows=new Map()
  let width=0,expectRow=false
  for(const line of text.split(/\r?\n/)){
    if(!line.trim())continue
    const head=/^(Name +)(?:Command +Args +Env +Cwd|Url +Bearer Token Env Var) +Status +Auth *$/.exec(line)
    if(head){
      if(expectRow)throw failure()
      width=head[1].length
      expectRow=true
      continue
    }
    const name=line.slice(0,width).trimEnd()
    const status=/ {2,}(enabled|disabled) {2,}[a-zA-Z]+(?: [a-zA-Z]+)* *$/.exec(line.slice(width))
    if(!/^[a-zA-Z0-9_-]+$/.test(name)||!status||rows.has(name))throw failure()
    rows.set(name,status[1])
    expectRow=false
  }
  if(!rows.size||expectRow)throw failure()
  return [...rows].sort(([a],[b])=>a<b?-1:a>b?1:0)
}

export async function mcpOverrides({launch,binary,cwd,env,signal,profile}){
  function list(overrides){
    checkProfile(profile)
    if(signal?.aborted)throw new CliProfileError('已取消 CLI 任务。')
    return new Promise((resolve,reject)=>{
      let child,output='',finished=false
      try{
        child=launch(binary,['--disable','plugins',...overrides,'mcp','list'],
          {cwd,env,windowsHide:true,shell:false,stdio:['ignore','pipe','ignore']})
      }catch{return reject(failure())}
      const done=(error,rows)=>{
        if(finished)return
        finished=true
        clearTimeout(timer)
        signal?.removeEventListener('abort',abort)
        if(error){
          child.kill('SIGKILL')
          reject(error)
        }else resolve(rows)
      }
      const abort=()=>done(new CliProfileError('已取消 CLI 任务。'))
      const fail=()=>done(failure())
      const timer=setTimeout(fail,10000)
      child.once('error',fail)
      child.stdout.once('error',fail)
      child.stdout.setEncoding('utf8')
      child.stdout.on('data',chunk=>{
        if(finished)return
        output+=chunk
        if(output.length>512*1024)fail()
      })
      child.once('close',code=>{
        if(finished)return
        if(code!==0)return fail()
        try{done(null,parse(output))}catch{fail()}
      })
      signal?.addEventListener('abort',abort,{once:true})
      if(signal?.aborted)abort()
    })
  }
  const before=await list([])
  const flags=['-c','notify=[]','-c','otel.log_user_prompt=false','-c','mcp_servers={}',
    ...before.flatMap(([name])=>['-c','mcp_servers.'+name+'.enabled=false'])]
  const after=await list(flags)
  if(after.length!==before.length||after.some(([name,status],i)=>name!==before[i][0]||status!=='disabled'))
    throw failure()
  checkProfile(profile)
  return flags
}
