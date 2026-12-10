import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {transformServer} from '../src/transform-server.mjs'
import {resolvedFor} from '../src/release-host.mjs'
import {workflowFixture} from './fixtures.mjs'
test('resolved issue summaries never break a release on multiline titles',()=>{
 const row={id:'old',version:'1',title:'长标题\n'+'文'.repeat(1200),status:'已解决'}
 const [item]=resolvedFor([row],'1')
 assert.ok(item.title.length<=1000&&!item.title.includes('\n'))
})
test('online translation cannot overwrite or run on stale consent', async()=>{
 const {project,host}=await workflowFixture()
 const current=await host.dispatch('locale-coverage',{projectRoot:project})
 for(const overwrite of [true,false]){
  const r=await host.dispatch('translate-localization',{projectRoot:project,confirmOnline:true,overwrite,localeRevision:overwrite?current.body.localeRevision:'old'})
  assert.match(r.body.error.message,overwrite?/覆盖/:/变化/)
 }
})
test('translation only processes declared json group',async()=>{
 const source=transformServer(await readFile(new URL('../../../index.js',import.meta.url),'utf8'))
 assert.ok(source.includes("names.filter(name=>name.endsWith('.json'))"))
})
