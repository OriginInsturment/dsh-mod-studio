import {createServer} from 'node:http'
import {createHash,randomBytes} from 'node:crypto'
import {mkdir,readFile,realpath,writeFile,rename,unlink} from 'node:fs/promises'
import {join} from 'node:path'
import {createServer as lockServer,createConnection} from 'node:net'
import {broker} from './broker.mjs'
import {routes} from './routes.mjs'
import {home} from './client.mjs'
import {createPlatform} from './platform.mjs'
import {workerHub,receipts} from './worker.mjs'
import {openChatStore} from './chat-store.mjs'

const nonce=()=>randomBytes(32).toString('hex')
async function body(req){
  if(req.method!=='POST'||req.headers['content-type']?.split(';')[0]!=='application/json') throw Error('仅接受 JSON POST')
  const parts=[]
  let bytes=0
  for await(const part of req){
    bytes+=part.length
    if(bytes>2*1024*1024)throw Error('请求过长')
    parts.push(part)
  }
  return JSON.parse(Buffer.concat(parts).toString('utf8'))
}

async function previousEndpoint(root){
  try{return JSON.parse(await readFile(join(root,'endpoint.json'),'utf8'))}
  catch(error){if(error.code!=='ENOENT')throw error}
}
async function stillListening({port}){
  if(!Number.isInteger(port)||port<1||port>65535)return false
  return new Promise(resolve=>{
    const socket=createConnection(port,'127.0.0.1')
    const done=active=>{socket.destroy();resolve(active)}
    socket.setTimeout(1000,()=>done(true))
    socket.once('connect',()=>done(true)).once('error',err=>done(err.code!=='ECONNREFUSED'))
  })
}
const occupied=previous=>Error(previous&&previous.version!==2
  ?'旧版 DSH 桥接服务仍在运行，请先停用旧版插件。':'本机 AI Bridge 独立服务已运行。')

export async function start(ctx,{root=home(),overrides,independent=false,store}={}){
  await mkdir(root,{recursive:true,mode:0o700})
  root=await realpath(root)
  // An OS-held lock disappears on process exit, including abrupt termination.
  const key=createHash('sha256').update(process.platform==='win32'?root.toLowerCase():root).digest('hex').slice(0,32)
  const lock=lockServer(socket=>socket.destroy())
  const path=process.platform==='win32'?'\\\\.\\pipe\\ai-bridge-'+key:join(root,'bridge.sock')
  try{
    await new Promise((resolve,reject)=>lock.once('error',reject).listen({path,exclusive:true},resolve))
  }catch(error){
    if(error.code==='EADDRINUSE')throw occupied(await previousEndpoint(root))
    throw error
  }
  const unlock=()=>new Promise(resolve=>lock.close(resolve))
  try {
    const previous=await previousEndpoint(root)
    if(previous&&await stillListening(previous))throw occupied(previous)
    const service=await serve(ctx,root,overrides,independent,store)
    let closing
    return {...service,close:()=>closing??=service.close().finally(unlock)}
  }catch(e){await unlock();throw e}
}

async function serve(ctx,root,overrides,independent,store){
  const read=async name=>JSON.parse(await readFile(join(root,name),'utf8'))
  const config=await read('config.json').catch(e=>{if(e.code!=='ENOENT')throw e;return {}})
  const html=await readFile(new URL('panel.html',import.meta.url),'utf8')
  let platform
  const hub=independent?workerHub({acceptReceipt:data=>platform.receipt(data)}):undefined
  const adapters=routes(ctx,config,overrides,hub)
  const queue=broker(adapters,join(root,'tasks.json'),independent?openChatStore(root):undefined)
  try{platform=createPlatform({root,adapters,queue,store})}
  catch(error){await queue.close();throw error}
  const sweep=()=>receipts(root).catch(()=>console.error('[AI Bridge] 无法清理到期执行回执。'))
  const timer=hub&&setInterval(sweep,3600000).unref()
  if(hub)await sweep()
  const client=nonce(),panel=nonce(),worker=nonce(),studio=nonce(),dsh=nonce()
  let address
  const state=async()=>({...await queue.state(),projects:await platform.summary()})
  const server=createServer(async(req,res)=>{
    const json=(data,status=200)=>{
      res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'})
      res.end(JSON.stringify(data))
    }
    res.setHeader('Cache-Control','no-store')
    res.setHeader('Referrer-Policy','no-referrer')
    res.setHeader('Content-Security-Policy',"default-src 'none'; connect-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'")
    try{
      if(req.headers.host!==address || (req.headers.origin && req.headers.origin!=='http://'+address))
        return json({error:'仅限本机面板'},403)
      if(req.url==='/'&&req.method==='GET'){
        res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'})
        return res.end(html)
      }
      if(req.url==='/studio'&&req.headers['x-bridge-studio']===studio){
        const input=await body(req)
        if(input.studioRevision!==3)throw Error('请更新两端创作台后再进行协作。')
        return json(await platform.rpc(input))
      }
      if(req.url==='/worker'&&hub&&req.headers['x-bridge-worker']===worker)
        return json(await hub.rpc(await body(req)))
      if((req.url==='/rpc'&&req.headers['x-bridge-client']===client)||
         (req.url==='/dsh'&&req.headers['x-bridge-dsh']===dsh)){
        const {caller,input}=await body(req)
        if(typeof caller!=='string'||!caller||caller.length>256)throw Error('缺少调用来源')
        return json(await queue.rpc(req.url==='/rpc'?'codex':'dsh',input,caller))
      }
      if(req.headers['x-bridge-panel']!==panel)return json({error:'请从本机 panel.html 文件重新打开管理页'},403)
      if(req.url==='/api/state'&&req.method==='GET')return json(await state())
      if(req.url==='/api/action'&&req.headers['x-bridge']==='panel')return json(await queue.action(await body(req)))
      json({error:'未知请求'},404)
    }catch(e){json({error:e.message},Number.isInteger(e.status)&&e.status>=400&&e.status<600?e.status:400)}
  })
  async function publish(name,value){
    const temp=join(root,nonce())
    await writeFile(temp,value,{flag:'wx',mode:0o600})
    await rename(temp,join(root,name))
  }
  try {
    await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve))
    const {port}=server.address()
    address='127.0.0.1:'+port
    const url='http://'+address+'/#'+panel
    await publish('panel.html','<!doctype html><meta charset="utf-8"><meta name="referrer" content="no-referrer"><title>AI Bridge</title><a href="'+url+'">打开本机管理面板</a><script>location.replace(document.querySelector("a").href)</script>')
    await publish('endpoint.json',JSON.stringify({version:2,port,client,dsh,worker,studio,studioRevision:3}))
    return {queue,adapters,state,port,close}
  }catch(e){await close();throw e}
  async function close(){
    server.close()
    server.closeAllConnections()
    clearInterval(timer)
    hub?.close()
    try{await platform.close()}finally{await queue.close()}
    const current=await read('endpoint.json').catch(()=>null)
    if(current?.client===client){
      await unlink(join(root,'endpoint.json')).catch(()=>{})
      await unlink(join(root,'panel.html')).catch(()=>{})
    }
  }
}
