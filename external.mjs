import {spawn} from 'node:child_process'
import {isAbsolute,basename} from 'node:path'
import {createInterface} from 'node:readline'

export function parseArguments(request) {
  const data = JSON.parse(request)
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw Error('工具要求 JSON 对象')
  return data
}

// Only fixed tools configured by the local operator. One stdio process per approval.
export async function invokeTool({command,args=[],tool},request,signal) {
  const input = parseArguments(request)
  if (!isAbsolute(command) || !Array.isArray(args) || !args.every(x=>typeof x==='string') ||
      !tool || /^bridge_to_/.test(tool) || /^(cmd|powershell|pwsh|sh|bash)(\.exe)?$/i.test(basename(command)))
    throw Error('无效工具配置')
  const stop = AbortSignal.any([signal,AbortSignal.timeout(45000)])
  stop.throwIfAborted()
  const env = {AI_BRIDGE_DEPTH:'1'}
  for (const k of ['PATH','SystemRoot','HOME','USERPROFILE','TEMP','TMP','APPDATA','LOCALAPPDATA'])
    if (process.env[k]) env[k]=process.env[k]
  return new Promise((resolve,reject)=>{
    const child=spawn(command,args,{stdio:['pipe','pipe','ignore'],env,windowsHide:true,shell:false})
    const rl=createInterface({input:child.stdout,crlfDelay:Infinity})
    let ended=false, phase=1, bytes=0, matches=0, calling=false
    const cursors=new Set()
    const finish=(err,text)=>{
      if (ended) return
      ended=true
      stop.removeEventListener('abort',abort)
      rl.close()
      child.stdin.end()
      child.kill()
      if (err) reject(err)
      else resolve(text)
    }
    const abort=()=>finish(Error('工具已请求停止，请核对实际执行状态'))
    const fail=()=>finish(Error('工具未返回匹配的 MCP 结果'))
    stop.addEventListener('abort',abort,{once:true})
    child.on('error',fail).on('close',fail)
    child.stdin.on('error',fail)
    child.stdout.on('error',fail).on('data',data=>{if ((bytes+=data.length)>2_000_000) fail()})
    rl.on('error',fail)
    const send=(id,method,params)=>child.stdin.write(JSON.stringify({jsonrpc:'2.0',id,method,params})+'\n')
    rl.on('line',line=>{
      if (ended) return
      try {
        const msg=JSON.parse(line)
        if (msg.jsonrpc!=='2.0') return fail()
        if (msg.id===undefined && msg.method) return
        if (msg.id!==phase || msg.error || !msg.result) return fail()
        if (phase===1) {
          if (!msg.result.capabilities?.tools) return fail()
          phase=2
          send(undefined,'notifications/initialized',{})
          send(2,'tools/list',{})
        } else if (!calling) {
          matches+=msg.result.tools.filter(t=>t.name===tool).length
          const cursor=msg.result.nextCursor
          if(matches>1)return fail()
          if(cursor!=null){
            if(typeof cursor!=='string'||!cursor||cursors.has(cursor)||cursors.size>=49)return fail()
            cursors.add(cursor)
            return send(++phase,'tools/list',{cursor})
          }
          if(matches!==1)return fail()
          calling=true
          send(++phase,'tools/call',{name:tool,arguments:input})
        } else {
          if (msg.result.isError) return fail()
          const text=msg.result.structuredContent ? JSON.stringify(msg.result.structuredContent)
            : msg.result.content.filter(c=>c.type==='text').map(c=>c.text).join('\n')
          if (!text.trim()) return fail()
          finish(null,text)
        }
      } catch {fail()}
    })
    send(1,'initialize',{protocolVersion:'2025-06-18',capabilities:{},clientInfo:{name:'ai-bridge',version:'0.2.0'}})
  })
}
