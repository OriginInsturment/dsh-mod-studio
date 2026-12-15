import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {homedir} from 'node:os'
import {randomUUID} from 'node:crypto'

export const home=()=>join(homedir(),'.ai-bridge')
const caller=process.env.CODEX_THREAD_ID || randomUUID()
export async function callBridge(input,root=home()){
  if(process.env.AI_BRIDGE_DEPTH)throw Error('不允许递归委派')
  let target
  try { target=JSON.parse(await readFile(join(root,'endpoint.json'),'utf8')) }
  catch { throw Error('请先启动启用了 AI Bridge 的 DSH 桌面端') }
  const {port,client}=target
  if(!Number.isInteger(port)||port<1||port>65535||!/^[a-f0-9]{64}$/.test(client))
    throw Error('请重新加载 DSH 插件')
  const reply=await fetch('http://127.0.0.1:'+port+'/rpc',{
    method:'POST',redirect:'error',signal:AbortSignal.timeout(22000),
    headers:{'Content-Type':'application/json','X-Bridge-Client':client},
    body:JSON.stringify({caller,input})
  }).catch(error=>{
    if(error?.name==='TimeoutError') throw Error('本机桥接响应超时。请按原任务编号核对状态，不要重复提交。')
    throw Error('无法连接本机 AI Bridge。请先打开普通版 DeepSeek Harness 并确认插件已启用。已有任务请按原编号核对，不要重复提交。')
  })
  const value=await reply.json()
  if(!reply.ok)throw Error(value.error||'本机桥接请求失败')
  return value
}
