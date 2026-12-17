import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import {pathToFileURL} from 'node:url'
import {layoutDefaults,transformScaffold,validateLayout} from '../src/project-layout.mjs'
import {transformServer} from '../src/transform-server.mjs'

async function fixture(t){
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'studio-layout-'))
 const previous=process.env.DSH_HOME
 t.after(async()=>{
  if(previous===undefined)delete process.env.DSH_HOME;else process.env.DSH_HOME=previous
  await fs.rm(dir,{recursive:true,force:true})
 })
 process.env.DSH_HOME=dir
 const upstream=f=>new URL('../../../'+f,import.meta.url)
 const source=path.join(dir,'source')
 const data=path.join(dir,'game','data_sts2_windows_x86_64')
 await fs.mkdir(data,{recursive:true})
 await fs.writeFile(path.join(data,'sts2.dll'),'')
 await fs.mkdir(source)
 await fs.writeFile(path.join(source,'project.godot'),'config_version=5')
 await fs.writeFile(path.join(dir,'source-area.json'),JSON.stringify({version:1,sourcePath:source}))
 await fs.writeFile(path.join(dir,'package.json'),'{"type":"module"}')
 for(const f of ['semantic.js','design.js','docx.js'])await fs.copyFile(upstream(f),path.join(dir,f))
 for(const [file,transform] of [['index.js',transformServer],['scaffold.js',transformScaffold]])
  await fs.writeFile(path.join(dir,file),transform(await fs.readFile(upstream(file),'utf8')))
 const {createStore}=await import(pathToFileURL(path.join(dir,'index.js')))
 return {store:createStore(),dir,gameInstall:path.join(dir,'game')}
}
test('new project layout precreates only requested folders and survives scans and regeneration',async t=>{
 const {dir,store,gameInstall}=await fixture(t)
 for(const type of ['minimal','standard','classified','complex']){
  const layout=layoutDefaults(type)
  layout.modules.powers.mode='off'
  const modId='Demo'+type
  if(type==='classified')Object.assign(layout.modules.cards,{dir:'Scripts/Deck',ns:'Game.Deck'})
  const {root}=await store.createProject({parentDir:dir,modId,library:'none',gameInstall,layout})
  const expected={standard:'Scripts/Cards',classified:'Scripts/Deck/Rare',complex:'Scripts/Core/Cards',minimal:'Scripts/Cards'}[type]
  if(type!=='minimal')assert.deepEqual(await fs.readdir(path.join(root,expected)),[])
  else await assert.rejects(fs.stat(path.join(root,'Scripts')), {code:'ENOENT'})
  await store.setProjectSettings({library:'base'})
  assert.throws(()=>store.preview({powers:[{uid:'spark',className:'Spark',title:'Spark'}]}), /停用/)
  const drafts={cards:[{uid:'mist',className:'Mist',title:'Mist',rarity:'Rare'}]}
  const file=expected+'/Mist.cs'
  assert.equal(store.preview(drafts).files[0].path,file)
  await store.sync(drafts)
  if(type==='classified')assert.match(await fs.readFile(path.join(root,file),'utf8'),/^namespace Game.Deck;/m)
  await store.rescan()
  if(type==='classified')drafts.cards[0].rarity='Common'
  assert.equal(store.preview(drafts).files[0].path,file)
  await store.sync(drafts)
  assert.equal(Object.keys(JSON.parse(await fs.readFile(path.join(root,'.modstudio/manifest.json'),'utf8')).files).length,1)
 }
})
test('layout rejects unsafe paths and invalid declarations',()=>{
 for(const dir of ['../Oops','Scripts/../Outside','Scripts/NUL','C:/temp','Scripts/Unsafe.']){
  const layout=layoutDefaults()
  layout.modules.cards.dir=dir
  assert.throws(()=>validateLayout(layout))
 }
 const layout=layoutDefaults()
 layout.modules.images.mode='off'
 assert.throws(()=>validateLayout(layout))
 layout.modules.images.mode='pre'
 layout.modules.cards.ns='Unsafe;'
 assert.throws(()=>validateLayout(layout))
})
