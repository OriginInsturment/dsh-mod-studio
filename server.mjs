import {createServer} from 'node:http'
import {randomBytes} from 'node:crypto'
import {mkdir,readFile,writeFile,rename,unlink} from 'node:fs/promises'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {createServer as lockServer} from 'node:net'
import {realpath} from 'node:fs/promises'
import {broker} from './broker.mjs'
import {routes} from './routes.mjs'
import {home} from './client.mjs'

const nonce=()=>randomBytes(32).toString('hex')
async function body(req){
  if(req.method!=='POST'||req.headers['content-type']?.split(';')[0]!=='application/json') throw Error('仅接受 JSON POST')
  const parts=[]
  let bytes=0
  for await(const part of req){
    bytes+=part.length
    if(bytes>500000)throw Error('请求过长')
    parts.push(part)
  }
  return JSON.parse(Buffer.concat(parts).toString('utf8'))
}

export async function start(ctx,{root=home(),overrides}={}){
  await mkdir(root,{recursive:true,mode:0o700})
  root=await realpath(root)
  // An OS-held lock disappears on process exit, including abrupt termination.
  const key=createHash('sha256').update(process.platform==='win32'?root.toLowerCase():root).digest('hex').slice(0,32)
  const lock=lockServer(socket=>socket.destroy())
  const path=process.platform==='win32'?'\\\\.\\pipe\\ai-bridge-'+key:join(root,'bridge.sock')
  await new Promise((resolve,reject)=>lock.once('error',reject).listen({path,exclusive:true},resolve))
  try {
    const service=await serve(ctx,root,overrides)
    return {...service,async close(){
      try{await service.close()}finally{lock.close()}
    }}
  }catch(e){lock.close();throw e}
}

async function serve(ctx,root,overrides){
  const read=async name=>JSON.parse(await readFile(join(root,name),'utf8'))
  const config=await read('config.json').catch(e=>{if(e.code!=='ENOENT')throw e;return {}})
  const html=await readFile(new URL('panel.html',import.meta.url),'utf8')
  const adapters=routes(ctx,config,overrides)
  const inspect=adapters.inspect
  let expires=0,cache
  adapters.inspect=()=>{
    if(Date.now()>=expires){
      expires=Date.now()+30000
      cache=inspect().catch(e=>{expires=0;throw e})
    }
    return cache
  }
  const queue=broker(adapters,join(root,'tasks.json'))
  const client=nonce(),panel=nonce()
  let address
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
      if(req.url==='/rpc'&&req.headers['x-bridge-client']===client){
        const {caller,input}=await body(req)
        if(typeof caller!=='string'||!caller||caller.length>256)throw Error('缺少调用来源')
        return json(await queue.rpc('codex',input,caller))
      }
      if(req.headers['x-bridge-panel']!==panel)return json({error:'请从本机 panel.html 文件重新打开管理页'},403)
      if(req.url==='/api/state'&&req.method==='GET')return json(await queue.state())
      if(req.url==='/api/action'&&req.headers['x-bridge']==='panel')return json(await queue.action(await body(req)))
      json({error:'未知请求'},404)
    }catch(e){json({error:e.message},400)}
  })
  await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve))
  const {port}=server.address()
  address='127.0.0.1:'+port
  const url='http://'+address+'/#'+panel
  async function publish(name,value){
    const temp=join(root,nonce())
    await writeFile(temp,value,{flag:'wx',mode:0o600})
    await rename(temp,join(root,name))
  }
  try {
    await publish('endpoint.json',JSON.stringify({port,client}))
    await publish('panel.html','<!doctype html><meta charset="utf-8"><meta name="referrer" content="no-referrer"><title>AI Bridge</title><a href="'+url+'">打开本机管理面板</a><script>location.replace(document.querySelector("a").href)</script>')
  }catch(e){server.close();throw e}
  return {queue,port,async close(){
    server.close()
    server.closeAllConnections()
    queue.close()
    const current=await read('endpoint.json').catch(()=>null)
    if(current?.client===client){
      await unlink(join(root,'endpoint.json')).catch(()=>{})
      await unlink(join(root,'panel.html')).catch(()=>{})
    }
  }}
}
