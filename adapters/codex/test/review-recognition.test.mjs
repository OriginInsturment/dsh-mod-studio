import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile,readdir,writeFile} from 'node:fs/promises'
import path from 'node:path'
import {workflowFixture} from './fixtures.mjs'
import {createHost} from '../src/host.mjs'
import {readRecord,recordFile,writeRecord} from '../src/project-data.mjs'
import {assertCurrent,designDigest} from '../src/shell/design-model.mjs'
import {withWorkspaceLock} from '../src/review-store.mjs'

const excerpt='晨光与夜幕'
const first={id:'one',name:'晨光',docId:'a',kind:'mechanism',line:1,excerpt,status:'人工实现'}
const second={...first,id:'two',name:'夜幕'}
async function fixture(){
  const f=await workflowFixture()
  const call=(action,args={})=>f.host.dispatch(action,{projectRoot:f.project,...args})
  const ok=async(...args)=>{
    const {body}=await call(...args)
    assert.equal(body.ok,true,body.error?.message)
    return body
  }
  const read=requestId=>ok('review-recognition',requestId===undefined?{}:{requestId})
  const request=()=>ok('review-request',{docIds:['a']})
  const send=(batch,extra)=>f.host.agent({action:'ai-result',projectRoot:f.project,batch,...extra})
  const write=async batch=>{
    const {data:{token}}=await send(batch)
    await send(batch,{token,write:true})
  }
  const value={version:1,items:[],docs:['a','b'].map(id=>({id,title:'稿件',category:'设计',content:excerpt}))}
  await ok('project-design-save',{kind:'design',name:'workspace',value})
  return {f,read,call,ok,request,send,write,value}
}
const batch=({requestId,designDigest},id,items=[first])=>({requestId,designDigest,id,items})

test('a new AI request must match the digest shown when the author selected the documents',async()=>{
  const {value,call,ok}=await fixture()
  const digest=await designDigest(value,['a'])
  const create=designDigest=>call('review-request',{docIds:['a'],designDigest})
  assert.equal((await create('0'.repeat(64))).status,409)
  assert.equal((await create(digest)).body.seq,1)
  const {revision}=await ok('project-record-read',{kind:'design',name:'workspace'})
  value.docs[0].content='新版'
  await ok('project-design-save',{kind:'design',name:'workspace',value,revision})
  assert.equal((await create(digest)).status,409)
})

test('recognition exposes only a request-bound saved projection, then reflects partial review after reopening',async()=>{
  const {f,request,read,send,ok,value}=await fixture()
  const r=await request()
  const {requestId,seq,docIds,designDigest,createdAt}=r
  const data=batch(r,'saved',[{...first,details:{note:'private'},aliases:['Morning'],files:['test.cs']},second])
  const {data:{token}}=await send(data)
  assert.deepEqual(await read(requestId),{ok:true,status:'waiting',requestId})
  assert.deepEqual(await read(),{ok:true,status:'empty'})
  await send(data,{token,write:true})
  const items=[{...first,aliases:['Morning'],processed:false},{...second,processed:false}]
  const expected={ok:true,status:'ready',requestId,
    batch:{id:'saved',requestId,seq,docIds,scope:'selected',designDigest,createdAt,items,remaining:2}}
  assert.deepEqual(await read(requestId),expected)
  assert.deepEqual(await read(),expected)
  assert.deepEqual(await readRecord(f.project,'design','workspace'),value)
  const view=await ok('review-inspect',{batchId:'saved'})
  await ok('review-apply',{token:view.token,confirm:true,decisions:[{id:'two'}]})
  f.host=await createHost(f.config,f.load)
  expected.batch.remaining=1
  items[1].processed=true
  assert.deepEqual(await read(),expected)
})

test('a verified empty extraction completes the request; legacy, graph and issue replies cannot complete it',async()=>{
  const {request,read,write,send,ok,value}=await fixture()
  const r=await request()
  const {requestId}=r
  await write({id:'old-empty',items:[]})
  await write({id:'graph',designDigest:await designDigest(value),dataflow:{nodes:[{id:'n',label:'A'}]}})
  await write({id:'issue',issueId:'bug',analysis:'检查结果'})
  const rules=await ok('review-inspect',{docIds:['a']})
  assert.deepEqual(await read(),{ok:true,status:'empty'})
  assert.deepEqual(await read(requestId),{ok:true,status:'waiting',requestId})
  assert.equal((await read(rules.batch.requestId)).status,'stale')
  await write(batch(r,'empty',[]))
  const result=await read(requestId)
  assert.equal(result.status,'ready')
  assert.deepEqual(result.batch.items,[])
  assert.equal(result.batch.remaining,0)
  assert.equal((await read()).batch.id,'empty')
  assert.deepEqual((await ok('review-inspect',{batchId:'empty'})).rows,[])
  await assert.rejects(send(batch(r,'duplicate',[])),/已收到/)
})

test('empty results check scope, digest and write token before they can consume a request',async()=>{
  const {f,request,send,value}=await fixture()
  const r=await request()
  const data=batch(r,'empty',[])
  await assert.rejects(send({...data,requestId:'unknown'}),/请求/)
  await assert.rejects(send({...data,designDigest:'0'.repeat(64)}),/请求|摘要/)
  const {data:{token}}=await send(data)
  await assert.rejects(send(data,{write:true,token:'wrong'}),/预览/)
  value.docs[0].content='其他正文'
  await writeRecord(f.project,'design','workspace',value)
  await assert.rejects(send(data,{token,write:true}),/摘要|修改/)
  assert.equal(await readRecord(f.project,'design','ai-history'),null)
})

test('same-name results never satisfy a different request, including replies arriving out of order',async()=>{
  const {request,read,write,call}=await fixture()
  const older=await request(),newer=await request()
  await write(batch(newer,'newer'))
  assert.equal((await read(older.requestId)).status,'waiting')
  await write(batch(older,'older'))
  const waiting=await request()
  assert.equal((await read()).batch.id,'newer')
  assert.equal((await read(older.requestId)).batch.id,'older')
  assert.equal((await read(waiting.requestId)).status,'waiting')
  assert.deepEqual(await read('unknown'),{ok:true,status:'stale',requestId:'unknown'})
  assert.equal((await call('review-recognition',{projectRoot:'another project'})).status,409)
  assert.equal((await call('review-recognition',{requestId:''})).status,400)
})

test('a changed document, excluded selection or altered history invalidates the result without falling back',async()=>{
  const {f,request,read,write,value}=await fixture()
  await write(batch(await request(),'old'))
  const {requestId,designDigest}=await request()
  await write({requestId,designDigest,id:'active',items:[first]})
  const stale={ok:true,status:'stale',requestId}
  value.docs[0].content='变更'
  await writeRecord(f.project,'design','workspace',value)
  assert.deepEqual(await read(requestId),stale)
  value.docs[0].content=excerpt
  value.docs[0].referenceOnly=true
  await writeRecord(f.project,'design','workspace',value)
  assert.deepEqual(await read(),stale)
  delete value.docs[0].referenceOnly
  await writeRecord(f.project,'design','workspace',value)
  const history=await readRecord(f.project,'design','ai-history')
  history.batches[0].items[0].name='夜幕'
  await writeRecord(f.project,'design','ai-history',history)
  assert.deepEqual(await read(requestId),stale)
  assert.deepEqual(await read(),stale)
})

test('non-extraction handbacks cannot claim a request even when they copy its id and items',async()=>{
  const {request,read,send}=await fixture()
  const r=await request()
  const others=[{purpose:'association'},{issueId:'bug',analysis:'检查结果'},
    {dataflow:{nodes:[{id:'n',label:'A'}]}}]
  for(const other of others){
    await assert.rejects(send({...batch(r,'other'),...other}),/提取请求/)
  }
  assert.equal((await read(r.requestId)).status,'waiting')
})

test('unrelated AI responses respect the same history writer lock as extraction',async()=>{
  const {f,send,request,read,write}=await fixture()
  const r=await request()
  await write(batch(r,'fresh'))
  const other={id:'issue',issueId:'bug',analysis:'分析结果'}
  const {data:{token}}=await send(other)
  await withWorkspaceLock(f.project,async()=>{
    await assert.rejects(send(other,{write:true,token}),/正在保存/)
  })
  await send(other,{write:true,token})
  assert.equal((await read(r.requestId)).batch.id,'fresh')
})

test('waiting polls read only the private request log, even during another editor’s save',async()=>{
  const {f,request,read}=await fixture()
  const {requestId}=await request()
  const design=await recordFile(f.project,'design','workspace')
  const history=await recordFile(f.project,'design','ai-history')
  await writeFile(design+'.lock','other editor',{flag:'wx'})
  await writeFile(design,'{')
  await writeFile(history,'{')
  assert.deepEqual(await read(requestId),{ok:true,status:'waiting',requestId})
  assert.equal(await readFile(design+'.lock','utf8'),'other editor')
})

test('switching projects cannot surface a result from another root even with identical design and history',async()=>{
  const {f,request,read,call,ok,write}=await fixture()
  const r=await request()
  await write(batch(r,'same'))
  const other=await fixture()
  await writeRecord(other.f.project,'design','ai-history',await readRecord(f.project,'design','ai-history'))
  await f.host.agent({action:'open',project:other.f.project})
  assert.equal((await call('review-recognition',{requestId:r.requestId})).status,409)
  const projectRoot=other.f.project
  assert.equal((await ok('review-recognition',{projectRoot,requestId:r.requestId})).status,'stale')
  assert.equal((await ok('review-recognition',{projectRoot})).status,'empty')
  await f.host.agent({action:'open',project:f.project})
  assert.equal((await read()).batch.id,'same')
})

test('a document query finds its newest completed request, but an explicit request always takes precedence',async()=>{
  const {request,ok,call,write}=await fixture()
  await write(batch(await request(),'old'))
  const a=await request()
  await write(batch(a,'current-a'))
  const b=await ok('review-request',{docIds:['b']})
  await write(batch(b,'current-b',[]))
  const pending=await request()
  const query=(docId,requestId)=>ok('review-recognition',{docId,requestId})
  assert.equal((await query('a')).batch.id,'current-a')
  assert.equal((await query('b')).batch.id,'current-b')
  assert.deepEqual(await query('missing'),{ok:true,status:'empty'})
  assert.equal((await query('a',b.requestId)).batch.id,'current-b')
  assert.equal((await query('b',pending.requestId)).status,'waiting')
  assert.equal((await call('review-recognition',{docId:''})).status,400)
})

test('new extractions keep the same selection from preview to apply as unrelated documents change',async()=>{
  const {request,send,value,f,read,ok}=await fixture()
  const r=await request()
  assert.equal(r.scope,'selected')
  const result=batch(r,'scoped')
  const {data:{token}}=await send(result)
  value.docs[1].content='未勾选稿已改'
  await writeRecord(f.project,'design','workspace',value)
  await send(result,{token,write:true})
  f.host=await createHost(f.config,f.load)
  const restored=await read(r.requestId)
  assert.equal(restored.status,'ready')
  await assertCurrent(value,restored.batch)
  const inspected=await ok('review-inspect',{batchId:result.id})
  assert.equal(inspected.batch.scope,'selected')
  value.docs[1].content='复核期间的其他改动'
  await writeRecord(f.project,'design','workspace',value)
  await assertCurrent(value,inspected.batch)
  const done=await ok('review-apply',{token:inspected.token,confirm:true,decisions:[{id:'one'}]})
  assert.equal(done.workspace.docs[1].content,'复核期间的其他改动')
  assert.deepEqual(done.workspace.items.map(i=>i.name),['晨光'])
})

test('selected digests require unique extractable documents and bind all selected drafts in request order',async()=>{
  const {value}=await fixture()
  const digest=await designDigest(value,['a'])
  assert.notEqual(digest,await designDigest(value))
  const ids=['b','a']
  const both=await designDigest(value,ids)
  value.docs.reverse()
  assert.equal(both,await designDigest(value,ids))
  value.docs[0].content='另一篇勾选稿'
  assert.notEqual(both,await designDigest(value,ids))
  assert.equal(digest,await designDigest(value,['a']))
  for(const invalid of [null,[],['a','a'],['missing'],['b','missing']])
    await assert.rejects(designDigest(value,invalid))
  value.docs[0].referenceOnly=true
  await assert.rejects(designDigest(value,ids))
  value.docs.push({...value.docs[1],category:'参考'})
  await assert.rejects(designDigest(value,['a']))
})

test('a later AI request in another window suppresses auto-navigation even while it is waiting',async()=>{
  const {request,read,write,f,ok}=await fixture()
  const r=await request()
  await ok('review-inspect',{docIds:['a']})
  assert.ok(!(await read(r.requestId)).superseded)
  const other=await createHost(f.config,f.load)
  const {body:next}=await other.dispatch('review-request',{projectRoot:f.project,docIds:['a']})
  assert.ok(next.ok)
  assert.equal((await read(r.requestId)).superseded,true)
  await write(batch(r,'late'))
  const late=await read(r.requestId)
  assert.equal(late.status,'ready')
  assert.equal(late.superseded,true)
  assert.ok(!(await read(next.requestId)).superseded)
})

test('another request between recognition and inspection blocks only automatic navigation',async()=>{
  const {request,read,write,call,f}=await fixture()
  const r=await request()
  await write(batch(r,'first'))
  assert.equal((await read(r.requestId)).status,'ready')
  const automatic={batchId:'first',autoRequestId:r.requestId}
  assert.equal((await call('review-inspect',automatic)).status,200)
  const other=await createHost(f.config,f.load)
  const newer=await other.dispatch('review-request',{projectRoot:f.project,docIds:['a']})
  assert.equal(newer.status,200)
  assert.equal((await call('review-inspect',automatic)).status,409)
  assert.equal((await call('review-inspect',{...automatic,autoRequestId:newer.body.requestId})).status,409)
  assert.equal((await call('review-inspect',{batchId:'first'})).status,200)
})

test('old AI requests, rules, graphs and file suggestions retain full-workspace validation despite injected scope',async()=>{
  const {f,value,request,send,ok,call}=await fixture()
  const r=await request()
  const dir=path.join(f.config.data,'codex','review')
  const file=path.join(dir,(await readdir(dir))[0])
  const ledger=JSON.parse(await readFile(file,'utf8'))
  const [old]=ledger.requests
  delete old.scope
  old.designDigest=await designDigest(value)
  await writeFile(file,JSON.stringify(ledger))
  const rules=await ok('review-inspect',{docIds:['a']})
  const injected={scope:'selected',docIds:['a']}
  const data={...batch(old,'old'),...injected}
  const {data:{token}}=await send(data)
  value.docs[1].content='其他稿变动'
  value.items=[first]
  await writeRecord(f.project,'design','workspace',value)
  await assert.rejects(send(data,{token,write:true}),/修改|摘要/)
  assert.equal((await call('review-inspect',{batchId:rules.batch.id})).status,409)
  const partial={...injected,designDigest:await designDigest(value,['a'])}
  await assert.rejects(send({...partial,id:'graph',requestId:r.requestId,
    dataflow:{nodes:[{id:'n',label:'A'}]}}),/修改|摘要/)
  await assert.rejects(send({...partial,id:'link',purpose:'association',
    items:[{...first,files:['A.cs']}]}),/修改|摘要/)
})

test('selected changes block handback and confirmation even if a client supplies a smaller scope',async()=>{
  const {ok,write,call,send,value,f}=await fixture()
  const create=()=>ok('review-request',{docIds:['a','b']})
  const r=await create()
  await write(batch(r,'saved'))
  const inspected=await ok('review-inspect',{batchId:'saved'})
  const later=await create()
  const result={...batch(later,'later'),scope:'selected',docIds:['a']}
  const {data:{token}}=await send(result)
  value.docs[1].content='本批第二份勾选稿已修改'
  await writeRecord(f.project,'design','workspace',value)
  await assert.rejects(send(result,{token,write:true}),/修改|摘要/)
  const reply=await call('review-apply',{token:inspected.token,confirm:true,decisions:[{id:'one'}]})
  assert.equal(reply.status,409)
  assert.deepEqual(await readRecord(f.project,'design','workspace'),value)
})
