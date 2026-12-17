import test from 'node:test'
import assert from 'node:assert/strict'
import {workflowFixture} from './fixtures.mjs'
import {createArtBrief} from '../src/art-brief.mjs'
const content='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
const form={title:'夜暗',prompt:'月夜，长剑',negative:'文字',category:'cards',refs:[{title:'参考.png',content,purpose:'构图'}]}
const config={base:'https://images.example.invalid/v1',model:'example-image',size:'1024x1024'}
test('art notes saved locally with revisions and no provider credentials',async()=>{
 const {project,host}=await workflowFixture()
 const call=async(op,data={})=>(await host.dispatch('b2-art-'+op,{projectRoot:project,...data})).body
 const state=await call('read')
 const data={revision:state.revision,form,config,secret:'not-for-storage'}
 const saved=await call('save',data)
 assert.ok(saved.ok,JSON.stringify(saved.error))
 assert.equal((await call('save',data)).ok,false)
 const next=await call('read')
 assert.equal(next.notes[0].prompt,form.prompt)
 assert.equal(next.notes[0].refs[0].content,content)
 assert.ok(!JSON.stringify(next).includes('not-for-storage'))
 assert.equal((await call('save',{...data,revision:next.revision,form:{...form,refs:[{content:'bad'}]}})).ok,false)
})
test('exact approval required, reference use explicit and no token in responses',async()=>{
 const calls=[]
 const op=createArtBrief(async(url,options)=>{
  calls.push({url,options})
  return Response.json({data:[{b64_json:content}]})
 })
 const context={root:'C:/Demo',modId:'Demo',guard:async()=>{}}
 const call=args=>op({...context,args})
 const args={action:'b2-art-plan',form,config,secret:'test-credential',useRefs:false}
 const plan=await call(args)
 assert.equal(calls.length,0)
 assert.equal(plan.sent,0)
 assert.ok(!JSON.stringify(plan).includes(args.secret))
 await assert.rejects(call({...args,action:'b2-art-start',token:plan.token,confirm:false}))
 const job=await call({...args,action:'b2-art-start',token:plan.token,confirm:true})
 await assert.rejects(call({...args,action:'b2-art-start',token:plan.token,confirm:true}))
 await new Promise(r=>setTimeout(r,40))
 const status=await call({action:'b2-art-poll',id:job.id})
 assert.equal(status.content,content)
 assert.equal(calls.length,1)
 assert.equal(calls[0].url,config.base+'/images/generations')
 assert.equal(calls[0].options.redirect,'error')
 assert.ok(!calls[0].options.body.includes(content))
 const ref=await call({...args,useRefs:true})
 assert.equal(ref.sent,1)
 await call({action:'b2-art-start',token:ref.token,confirm:true,secret:args.secret})
 assert.equal(calls.at(-1).url,config.base+'/images/edits')
 assert.equal(calls.at(-1).options.body.getAll('image[]').length,1)
 for(const base of ['http://example.org','https://u:p@host','https://host/v1?token=abc','https://host/#fragment']){
  await assert.rejects(call({...args,config:{...config,base}}))
 }
})

test('discard and cross-project operation deny dispatch, result link is never followed',async()=>{
 let hits=0
 const op=createArtBrief(async()=>{hits++;return Response.json({data:[{url:'https://example.invalid/blocked.png'}]})})
 const call=(args,root='A')=>op({root,modId:'ID',guard:async()=>{},args})
 const plan=()=>call({action:'b2-art-plan',form,config})
 const start=token=>({action:'b2-art-start',token,secret:'temporary',confirm:true})
 const a=await plan()
 await call({action:'b2-art-discard',token:a.token})
 await assert.rejects(call(start(a.token)))
 const b=await plan()
 await assert.rejects(call(start(b.token),'B'))
 assert.equal(hits,0)
 const {id}=await call(start(b.token))
 await new Promise(r=>setTimeout(r,20))
 const status=await call({action:'b2-art-poll',id})
 assert.equal(hits,1)
 assert.equal(status.status,'failed')
 assert.match(status.error,/b64_json/)
})
test('cancellation aborts transport, rejects stale polling and suppresses late results',async()=>{
 let signal
 const op=createArtBrief(async(_,options)=>{
  signal=options.signal
  return new Promise(resolve=>signal.addEventListener('abort',()=>resolve(Response.json({data:[{b64_json:content}]}))))
 })
 const call=args=>op({root:'A',modId:'ID',guard:async()=>{},args})
 const {token}=await call({action:'b2-art-plan',form,config})
 const {id}=await call({action:'b2-art-start',token,confirm:true,secret:'tmp'})
 await call({action:'b2-art-cancel',id})
 assert.ok(signal.aborted)
 await assert.rejects(call({action:'b2-art-poll',id}))
})
