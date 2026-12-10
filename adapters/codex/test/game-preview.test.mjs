import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {transformServer} from '../src/transform-server.mjs'
import {transformClient} from '../src/transform-client.mjs'
import {workflowFixture} from './fixtures.mjs'
const source=async name=>readFile(new URL('../../../'+name,import.meta.url),'utf8')
test('starter collections preserve repeats, ignore comments and later methods',async()=>{
 const code=transformServer(await source('index.js'))
 const parse=Function('firstNumber','readPathProperty',code.slice(code.indexOf('function countModelRefs'),code.indexOf('function humanizeClass'))+';return parseCharacterFields')(()=>0,()=>'')
 for(const [a,b] of [['[',']'],['new CardModel[2] {','}']]){
 const hero=parse('StartingDeck => '+a+'ModelDb.Card<A>(), // ModelDb.Card<B>()\n ModelDb.Card<A>()'+b+'; StartingRelics => [ModelDb.Relic<R>()]; Other => new[] { ModelDb.Card<C>() };',{}, {})
 assert.deepEqual(hero.startingCardCounts,[{name:'A',count:2}])
 assert.deepEqual(hero.startingRelicCounts,[{name:'R',count:1}])
 }
})
test('code previews render localized game text, portrait border and placeholder',async()=>{
 const panel=transformClient(await source('client.js'))
 for(const part of ['ms2-placeholder','ms2-portraitBorder','card.file && !card.uid','ms2-energyArt'])assert.ok(panel.includes(part),part)
})
test('editor preference is restricted to discovered software and current project',async()=>{
 const {project,host}=await workflowFixture('base')
 const call=(action,id,projectRoot=project)=>host.dispatch(action,{projectRoot,id})
 const result=await call('studio-editors')
 assert.equal(result.status,200)
 assert.equal((await call('studio-editor-select','C:/other.exe')).body.ok,false)
 assert.equal((await call('studio-editors',null,'invalid')).status,409)
 if(process.platform==='win32'){
 const id=result.body.editors.at(-1).id
 assert.equal((await call('studio-editor-select',id)).body.selected,id)
 assert.equal((await call('studio-editors')).body.selected,id)
 }
})
test('generic Power upgrades apply to the matching localized variable',async()=>{
 const code=transformServer(await source('index.js'))
 const parse=Function(code.slice(code.indexOf('function parseDynamicVars'),code.indexOf('function parseCardFields'))+';return parseDynamicVars')()
 assert.equal(parse('new PowerVar<InnerStrengthPower>(15); DynamicVars.Power<InnerStrengthPower>().UpgradeValueBy(5);').varUpgrades.InnerStrengthPower,5)
})
