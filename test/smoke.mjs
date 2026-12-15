import {spawn} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {mkdtemp,readFile,rm} from 'node:fs/promises'
import assert from 'node:assert/strict'
import {invokeTool} from '../external.mjs'
import {start} from '../server.mjs'
const request='{"payload":"离线工具回执"}'
const value=await invokeTool({command:process.execPath,args:[fileURLToPath(new URL('peer.fixture.mjs',import.meta.url))],tool:'echo'},request,AbortSignal.timeout(6000))
assert.equal(value,'离线工具回执')
await assert.rejects(invokeTool({command:process.execPath,args:[fileURLToPath(new URL('peer.fixture.mjs',import.meta.url)),'--duplicate'],tool:'echo'},request,AbortSignal.timeout(6000)))
const tmp=await mkdtemp(join(tmpdir(),'bridge-smoke-'))
try{
  const root=join(tmp,'.ai-bridge')
  const inspect=async()=>({codex:{available:false,models:[]},dsh:{available:true,models:['fixture']}})
  const service=await start({},{root,overrides:{inspect}})
  try{
    const child=spawn(process.execPath,[fileURLToPath(new URL('../mcp.mjs',import.meta.url))],{
      windowsHide:true,env:{...process.env,USERPROFILE:tmp,HOME:tmp},timeout:10000
    })
    let out=''
    child.stdout.on('data',data=>out+=data)
    const done=new Promise((resolve,reject)=>child.on('close',resolve).on('error',reject))
    child.stdin.end([
      {jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2025-06-18'}},
      {jsonrpc:'2.0',id:2,method:'tools/call',params:{name:'bridge_to_dsh',arguments:{action:'status'}}}
    ].map(x=>JSON.stringify(x)).join('\n')+'\n')
    assert.equal(await done,0)
    const message=JSON.parse(out.trim().split('\n').at(-1)).result
    assert.equal(JSON.parse(message.content[0].text).dsh.models[0],'fixture')
  }finally{await service.close()}
}finally{await rm(tmp,{recursive:true,force:true})}
console.log('stdio host and external tool roundtrips passed')
