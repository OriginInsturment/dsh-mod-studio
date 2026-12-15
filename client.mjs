import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {homedir} from 'node:os'
import {randomUUID} from 'node:crypto'

export const home=()=>join(homedir(),'.ai-bridge')
const caller=process.env.CODEX_THREAD_ID || randomUUID()
export async function endpoint(root,role){
  let target
  try { target=JSON.parse(await readFile(join(root,'endpoint.json'),'utf8')) }
  catch { throw Error('请先启动本机 AI Bridge 独立服务') }
  const port=target?.port,key=target?.[role]
  if(target?.version!==2||!Number.isInteger(port)||port<1||port>65535||typeof key!=='string'||!/^[a-f0-9]{64}$/.test(key))
    throw Error('请停用旧版 DSH 桥接服务并启动 AI Bridge 独立服务')
  return {port,key,role}
}
export async function post({port,key,role},payload,signal=AbortSignal.timeout(22000)){
  const path={client:'/rpc',worker:'/worker',dsh:'/dsh'}[role]
  const reply=await fetch('http://127.0.0.1:'+port+path,{
    method:'POST',redirect:'error',signal,
    headers:{'Content-Type':'application/json',['X-Bridge-'+role]:key},
    body:JSON.stringify(payload)
  }).catch(error=>{
    if(error?.name==='TimeoutError') throw Error('本机桥接响应超时。请按原任务编号核对状态，不要重复提交。')
    throw Error('无法连接本机 AI Bridge 独立服务。已有任务请按原编号核对，不要重复提交。')
  })
  const value=await reply.json()
  if(!reply.ok)throw Error(value.error||'本机桥接请求失败')
  return value
}
export async function callBridge(input,root=home()){
  if(process.env.AI_BRIDGE_DEPTH)throw Error('不允许递归委派')
  return post(await endpoint(root,'client'),{caller,input})
}
export async function callDsh(input,caller,root=home(),signal){
  if(process.env.AI_BRIDGE_DEPTH)throw Error('不允许递归委派')
  return post(await endpoint(root,'dsh'),{caller,input},signal&&AbortSignal.any([signal,AbortSignal.timeout(22000)]))
}
