import test from 'node:test'
import assert from 'node:assert/strict'
import {workflowFixture} from './fixtures.mjs'
import {mkdir,writeFile} from 'node:fs/promises'
import path from 'node:path'
test('locale-coverage: missing source, file-specific keys, blank translations and stale identity',async()=>{
 const {host,project}=await workflowFixture()
 const run=async root=>(await host.dispatch('locale-coverage',{projectRoot:root})).body
 const add=async(lang,f,o)=>{const d=path.join(project,'ExampleMod/localization',lang);await mkdir(d,{recursive:true});await writeFile(path.join(d,f),JSON.stringify(o))}
 await add('en','cards.json',{A:'A',B:'extra'})
 assert.equal((await run(project)).languages[0].total,null)
 await add('zhs','cards.json',{A:'甲'})
 await add('zhs','relics.json',{A:'乙'})
 await add('en','relics.json',{A:'  '})
 const en=(await run(project)).languages.find(x=>x.code==='en')
 assert.equal(en.total,2);assert.equal(en.covered,1)
 assert.ok(en.keys.includes('cards.json#A'))
 assert.equal((await runPending()).missingLocalization.en,1)
 async function runPending(){return (await host.dispatch('pending-summary',{projectRoot:project})).body}
 assert.equal((await run('other')).ok,false)
})

test('removing stale buffer reports failure and preserves newer record',async()=>{
 const {host,project}=await workflowFixture()
 const send=(action,params)=>host.dispatch('edit-buffer-'+action,{projectRoot:project,...params})
 const id=JSON.stringify(['cards','card'])
 const record={id,kind:'cards',title:'a',rev:2,value:{uid:'card',className:'A'}}
 assert.equal((await send('put',{record})).body.ok,true)
 assert.equal((await send('remove',{id,rev:1})).body.ok,false)
 assert.equal((await send('read')).body.records[0].rev,2)
})

test('Chinese completion: detect absent primary directory, bind to project, reject stale or arbitrary keys and preserve text',async()=>{
 const {host,project}=await workflowFixture()
 await host.agent({action:'import',text:'## 卡牌\n### TestOne\n类名：TestOne\n类型：攻击\n费用：1\n效果：造成 6 点伤害。',write:true})
 const call=async(action,p={})=>(await host.dispatch(action,{projectRoot:project,...p})).body
 const owned=await call('locale-coverage')
 assert.equal(owned.presetGaps.length,2)
 const target=owned.presetGaps[0]
 assert.equal((await call('locale-fill',{...target,fillRevision:owned.fillRevision,value:'不能抢先写入',confirm:true})).ok,false)
 await call('save-drafts',{drafts:{...(await call('state')).drafts,cards:[]}})
 await writeFile(path.join(project,'Scripts','Manual.cs'),'public class Manual : CustomCardModel {}')
 await call('scan')
 const pending=await call('pending-summary')
 assert.equal(pending.missingLocalization.zhs,2)
 assert.equal(pending.noPrimary,true)
 const coverage=await call('locale-coverage')
 const row=coverage.primaryGaps.find(x=>x.key.endsWith('.title'))
 const args={file:row.file,key:row.key,value:'守护',fillRevision:coverage.fillRevision}
 assert.equal((await call('locale-fill',args)).ok,false)
 args.confirm=true
 for(const bad of [{projectRoot:'elsewhere'},{file:'../x.json'},{key:'bogus'},{value:'  '},{fillRevision:'stale'}])assert.equal((await call('locale-fill',{...args,...bad})).ok,false)
 assert.equal((await call('locale-fill',args)).ok,true)
 assert.equal((await call('pending-summary')).missingLocalization.zhs,1)
 assert.equal((await call('pending-summary')).missingLocalization.en,1)
 assert.deepEqual((await call('pending-summary')).conflicts,[])
 assert.equal((await call('locale-fill',{...args,value:'覆盖'})).ok,false)
 const latest=await call('locale-coverage')
 assert.equal((await call('locale-fill',{...args,value:'覆盖',fillRevision:latest.fillRevision})).ok,false)
 const {readFile}=await import('node:fs/promises')
 assert.equal(JSON.parse(await readFile(path.join(project,'ExampleMod/localization/zhs/cards.json'),'utf8'))[row.key],'守护')
})
