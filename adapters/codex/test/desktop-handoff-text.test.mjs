import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {Client} from '@modelcontextprotocol/sdk/client/index.js'
import {InMemoryTransport} from '@modelcontextprotocol/sdk/inMemory.js'
import {createServer} from '../src/server.mjs'

test('desktop client reading MCP text alone can verify handoff, wait, advance and read the receipt',async t=>{
  const message={threadId:randomUUID(),hostId:'local',model:'example',thinking:'high',prompt:'only the worker instruction'}
  const nextRead={operation:'read',id:randomUUID(),token:randomUUID()}
  const queued={status:'waiting',instructions:'wait'}
  const input={kind:'recognition',stage:'audit',instructions:'review',prompt:'public fixture',schema:{type:'object'}}
  const done={status:'accepted',links:['[sample](sample.txt)'],finalReply:'[sample](sample.txt)'}
  let released=false,issued=false
  const desktopTasks={
    handoff:async()=>{if(issued)throw Error('already assigned');issued=true;return {...message,nextRead}},
    read:async()=>released?input:queued,
    complete:async(id,key,output,stage)=>stage==='audit'?done:{status:'continue',instructions:'read again'}
  }
  const server=createServer({studio:{parameters:{type:'object',properties:{}}},html:'',desktopTasks})
  const client=new Client({name:'text-client',version:'1.0.0'})
  const [back,front]=InMemoryTransport.createLinkedPair()
  await server.connect(back)
  await client.connect(front)
  t.after(async()=>{await client.close();await server.close()})
  const id=randomUUID(),token=randomUUID()
  const call=(operation,args={})=>client.callTool({name:'creation_studio_ai_task',arguments:{operation,id,token,...args}})
  const asText=async(...args)=>{
    const r=await call(...args)
    assert.ok(!r.isError)
    assert.equal(r.content.length,1)
    const data=JSON.parse(r.content[0].text)
    assert.deepEqual(data,r.structuredContent)
    return data
  }
  assert.deepEqual(await asText('handoff'),{message,nextRead})
  const duplicate=await call('handoff')
  assert.equal(duplicate.isError,true)
  assert.doesNotMatch(JSON.stringify(duplicate),/worker instruction|public fixture/)
  assert.deepEqual(await asText('read'),queued)
  released=true
  assert.deepEqual(await asText('read'),input)
  assert.equal((await asText('complete',{stage:'extract'})).status,'continue')
  assert.deepEqual(await asText('complete',{stage:'audit'}),done)
})
