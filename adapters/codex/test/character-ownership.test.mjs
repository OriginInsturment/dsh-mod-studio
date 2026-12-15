import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'
import { transformServer } from '../src/transform-server.mjs'

// Load the actual adapted engine, not the unmodified upstream createStore.
async function fixture(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'studio-ownership-'))
  t.after(() => fs.rm(dir, { recursive: true, force: true }))
  const upstream = file => new URL('../../../' + file, import.meta.url)
  const project = path.join(dir, 'TestMod')
  const file = name => path.join(project, name)
  const read = name => fs.readFile(file(name), 'utf8')
  const source = path.join(dir, 'GameSource')
  await fs.mkdir(source)
  await fs.writeFile(path.join(source, 'project.godot'), 'config_version=5\n')
  await fs.writeFile(path.join(dir, 'source-area.json'), JSON.stringify({version:1,sourcePath:source}))
  await fs.cp(upstream('.fixtures/mod-project'), project, {recursive:true})
  await fs.writeFile(path.join(dir, 'package.json'), '{"type":"module"}')
  for (const name of ['design.js', 'semantic.js', 'scaffold.js', 'docx.js']) {
    await fs.copyFile(upstream(name), path.join(dir, name))
  }
  const engine = path.join(dir, 'engine.mjs')
  await fs.writeFile(engine, transformServer(await fs.readFile(upstream('index.js'), 'utf8')))
  const previous = process.env.DSH_HOME
  process.env.DSH_HOME = dir
  t.after(() => {
    if (previous === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previous
  })
  const {createStore} = await import(pathToFileURL(engine).href)
  const store = createStore()
  await store.setProject(project)
  return {store, createStore, file, read, manifest: async () => JSON.parse(await read('.modstudio/manifest.json'))}
}

const hero = (className, uid='u') => ({uid, className, title:className, enabled:true})
const draft = (character, cards=[]) => ({version:2, character, characters:[character], cards})
const card = (className, pool='ColorlessCardPool') => ({uid:className, className, title:className, pool})
const loc = kind => 'TestMod/localization/zhs/' + kind + '.json'
const code = (name, kind='Characters') => 'Scripts/' + kind + '/' + name + '.cs'

for(const legacy of [false,true])test('另一端空预设同步保留原端生成的代码和本地化，原端仍可更新 legacy='+legacy,async t=>{
  const {store,read,file,manifest}=await fixture(t)
  await store.sync(draft(hero('Light'),[card('Mist')]))
  if(legacy){
    const old=await manifest()
    delete old.presetOrigins
    for(const rows of Object.values(old.localization))for(const value of Object.values(rows))delete value.owner
    await fs.writeFile(file('.modstudio/manifest.json'),JSON.stringify(old))
  }
  const source=code('Mist','Cards'),strings=loc('cards')
  const before=[await read(source),await read(strings)]
  const folder=path.dirname(file(''))
  const engine=path.join(folder,'engine.mjs')
  const alternate=path.join(folder,'alternate')
  await fs.mkdir(alternate)
  await fs.copyFile(path.join(folder,'source-area.json'),path.join(alternate,'source-area.json'))
  const prior=process.env.DSH_HOME
  process.env.DSH_HOME=alternate
  const other=(await import(pathToFileURL(engine).href+'?other')).createStore()
  process.env.DSH_HOME=prior
  await other.setProject(file(''))
  const result=await other.sync({version:2,cards:[]})
  assert.ok(result.conflicts.some(row=>row.reason===(legacy?'unverified-profile':'other-profile')))
  assert.deepEqual([await read(source),await read(strings)],before)
  const next=await store.sync(draft(hero('Light'),[{...card('Mist'),cost:2}]))
  assert.equal(next.conflicts.length,0)
})

for (const saved of [false, true]) test('release renamed preset after generation, save=' + saved, async t => {
  const {store, createStore, read, manifest} = await fixture(t)
  await store.sync(draft(hero('Old')))
  const files = ['', 'CardPool', 'RelicPool', 'PotionPool'].map(s => code('Old' + s))
  const originals = await Promise.all([...files, loc('characters')].map(read))
  await store.saveDrafts({...draft(hero('New')), characters:[hero(saved ? 'New' : 'Old'), hero('Other', 'v')]})
  const reloaded = createStore()
  await reloaded.load()
  const {removed, drafts} = await reloaded.deleteCharacterPreset({className:'New', uid:'u'})
  assert.deepEqual(drafts.characters.map(x=>x.uid), ['v'])
  assert.equal(drafts.character, null)
  assert.deepEqual(removed.files.sort(), [...files].sort())
  assert.equal(removed.localization.length, 2)
  assert.equal((await manifest()).localization[loc('characters')], undefined)
  await reloaded.sync()
  assert.deepEqual(await Promise.all([...files, loc('characters')].map(read)), originals)
})

test('renaming to another saved UID does not release that UID’s output', async t => {
  const {store, manifest} = await fixture(t)
  await store.sync(draft(hero('Other', 'v')))
  const before = await manifest()
  const drafts = {...draft(hero('Other')), characters:[hero('Original'), hero('Other', 'v')]}
  await store.deleteCharacterPreset({className:'Other', uid:'u', drafts})
  assert.deepEqual(await manifest(), before)
})

for (const kind of ['character', 'card']) test('delete-' + kind + ' does not apply unrelated creates, edits or removals', async t => {
  const {store, read, manifest} = await fixture(t)
  const target = card('Target', 'AlphaCardPool')
  await store.sync(draft(hero('Alpha'), [target, card('Edited'), card('Stale')]))
  const before = await manifest()
  const unchanged = await read(code('Edited', 'Cards'))
  const drafts = draft(hero('Alpha'), [target, {...card('Edited'), title:'changed', cost:3}, card('Added')])
  const result = kind === 'character' ? await store.deleteCharacter({className:'Alpha', drafts})
    : await store.deleteCard({className:'Target', drafts})
  await assert.rejects(read(code('Target','Cards')), {code:'ENOENT'})
  await assert.rejects(read(code('Added','Cards')), {code:'ENOENT'})
  const after = await manifest()
  for (const name of ['Edited', 'Stale']) {
    const file = code(name, 'Cards')
    assert.equal(after.files[file], before.files[file])
    assert.ok(await read(file))
  }
  const strings = JSON.parse(await read(loc('cards')))
  assert.equal(await read(code('Edited', 'Cards')), unchanged)
  assert.equal(strings['TESTMOD_CARD_TARGET.title'], undefined)
  assert.equal(strings['TESTMOD_CARD_EDITED.title'], 'Edited')
  assert.equal(strings['TESTMOD_CARD_STALE.title'], 'Stale')
  assert.equal(strings['TESTMOD_CARD_ADDED.title'], undefined)
  if (kind === 'character') {
    assert.ok(await read(result.removed.backup + '/' + code('Alpha')))
    assert.deepEqual(JSON.parse(await read(loc('characters'))), {})
  } else assert.equal(after.files[code('Alpha')], before.files[code('Alpha')])
})

test('known modified character hashes beat banners; a released class is backed up, not its namesake card', async t => {
  const {store, file, read} = await fixture(t)
  await store.sync(draft(hero('Alpha')))
  await fs.appendFile(file(code('Alpha')), '// user change\n')
  const result = await store.deleteCharacter({className:'Alpha'})
  assert.ok(result.removed.kept.includes(code('Alpha')))
  assert.match(await read(code('Alpha')), /user change/)
  await store.sync(draft(hero('Beta')))
  await store.deleteCharacterPreset({className:'Beta', uid:'u'})
  const cardPath = code('Beta','Cards')
  await fs.writeFile(file(cardPath), '// <auto-generated by Mod Studio.\npublic class Beta : ModCardTemplate {}\n')
  await store.rescan()
  const released = await store.deleteCharacter({className:'Beta'})
  await assert.rejects(read(code('Beta')), {code:'ENOENT'})
  assert.ok(await read(released.removed.backup + '/' + code('Beta')))
  assert.match(await read(cardPath), /ModCardTemplate/)
})

test('only a character’s own pool files and localizations retire', async t => {
  const {store, read, file} = await fixture(t)
  const drafts = draft(hero('Alpha'), [{...card('Starter'), starter:true, starterFor:'Alpha'}])
  drafts.relics = [{...card('AlphaRelic', 'AlphaRelicPool'), flavor:'text'}, card('Elsewhere', 'SharedRelicPool')]
  drafts.potions = [card('AlphaPotion', 'AlphaPotionPool')]
  await store.sync(drafts)
  const hand = code('AlphaPotionPool')
  await fs.writeFile(file(hand), 'public class AlphaPotionPool {}\n')
  const result = await store.deleteCharacter({className:'Alpha'})
  assert.ok(result.removed.kept.includes(hand))
  assert.equal(await read(hand), 'public class AlphaPotionPool {}\n')
  for (const [name, kind] of [['Starter','Cards'], ['AlphaRelic','Relics'], ['AlphaPotion','Potions']]) {
    await assert.rejects(read(code(name, kind)), {code:'ENOENT'})
    const entries = JSON.parse(await read(loc(kind.toLowerCase())))
    assert.ok(!Object.values(entries).includes(name))
  }
  assert.ok(await read(code('Elsewhere','Relics')))
  assert.equal(JSON.parse(await read(loc('relics')))['TESTMOD_RELIC_ELSEWHERE.title'], 'Elsewhere')
})

test('pending journals block deletion before changing drafts or ownership', async t => {
  const {store, read, file, manifest} = await fixture(t)
  await store.sync(draft(hero('Alpha'), [card('MyCard')]))
  const before = await manifest()
  await fs.writeFile(file('.modstudio/sync-journal.json'), '{}')
  for (const call of [() => store.deleteCharacterPreset({className:'Alpha', uid:'u'}),
    () => store.replaceCharacter({className:'Alpha', confirm:true}),
    () => store.deleteCharacter({className:'Alpha'}), () => store.deleteCard({className:'MyCard'})]) {
    await assert.rejects(call, {code:'mod-studio/pending-journal'})
  }
  assert.deepEqual(await manifest(), before)
  assert.ok(await read(code('Alpha')))
  assert.equal(store.snapshot().drafts.character.uid, 'u')
  assert.equal(store.snapshot().drafts.cards.length, 1)
})

test('code-only card removal never bypasses a known hash mismatch', async t => {
  const {store, read, file} = await fixture(t)
  await store.sync(draft(hero('Alpha'), [card('MyCard')]))
  const name = code('MyCard', 'Cards')
  await fs.appendFile(file(name), '// user change\n')
  await assert.rejects(store.deleteCard({className:'MyCard', preset:false}), {code:'mod-studio/user-edited'})
  assert.match(await read(name), /user change/)
})

test('pre-upgrade owners survive repeated saves of a rename without touching the project', async t => {
  const {store, createStore, file, read, manifest} = await fixture(t)
  await store.sync(draft(hero('Old')))
  const legacy = await manifest()
  delete legacy.characterOwners
  await fs.writeFile(file('.modstudio/manifest.json'), JSON.stringify(legacy))
  const upgraded = createStore()
  await upgraded.load()
  await upgraded.saveDrafts(draft(hero('Renamed')))
  await upgraded.saveDrafts(draft(hero('New')))
  assert.deepEqual(await manifest(), legacy)
  const reloaded = createStore()
  await reloaded.load()
  const {removed} = await reloaded.deleteCharacterPreset({className:'New', uid:'u'})
  assert.equal(removed.files.length, 4)
  assert.equal(removed.localization.length, 2)
  await reloaded.sync()
  assert.ok(await read(code('Old')))
  assert.ok(await read(code('OldCardPool')))
  assert.equal(JSON.parse(await read(loc('characters')))['TESTMOD_CHARACTER_OLD.title'], 'Old')
})

for (const kind of ['cards','relics','potions']) test('block implicit ' + kind + ' pool deletion before changing files', async t => {
  const {store, read, manifest} = await fixture(t)
  await store.sync({...draft(hero('Alpha')), [kind]:[card('Implicit', '')]})
  const before = await manifest()
  await assert.rejects(store.deleteCharacter({className:'Alpha'}), {code:'mod-studio/character-in-use'})
  assert.deepEqual(await manifest(), before)
  assert.ok(await read(code('Alpha')))
  assert.equal(store.snapshot().drafts.character.className, 'Alpha')
})

test('an unsynced reassignment cannot delete code registered to a different pool', async t => {
  const {store, read, manifest} = await fixture(t)
  await store.sync(draft(hero('Alpha'), [card('Moved')]))
  const before = await manifest()
  const drafts = draft(hero('Alpha'), [card('Moved', 'AlphaCardPool')])
  await assert.rejects(store.deleteCharacter({className:'Alpha', drafts}), {code:'mod-studio/character-in-use'})
  assert.deepEqual(await manifest(), before)
  assert.match(await read(code('Moved','Cards')), /ColorlessCardPool/)
})

test('无头生成、重扫、修改保护、撤回原字节及独立骨架归属',async t=>{
  const {store,file,read,manifest}=await fixture(t)
  const draftA=draft(hero('Alpha'),[card('Starter')])
  await store.sync(draftA)
  const path=code('Starter','Cards'),body=await read(path)
  assert.doesNotMatch(body,/^\s*\/\/|\/\*|TODO/m)
  assert.equal((await manifest()).generator.source,'preset')
  const generated=()=>store.snapshot().scan.items.find(i=>i.className==='Starter').isGenerated
  await store.rescan()
  assert.equal(generated(),true)
  await fs.appendFile(file(path),'// 手写\n')
  await store.rescan()
  assert.equal(generated(),false)
  await store.sync(draftA)
  assert.match(await read(path),/手写/)
  await fs.writeFile(file(path),body)
  await store.rescan()
  assert.equal(generated(),true)
  const target=await store.writeMechanism({confirm:true,mechanism:{name:'法力'},className:'Mana',namespace:'TestMod.UI',directory:'Scripts/UI'})
  assert.equal((await manifest()).standalone[target.path].source,'mechanism')
  await store.sync(draftA)
  assert.equal((await manifest()).standalone[target.path].source,'mechanism')
  assert.match(await read(target.path),/class Mana/)
})

test('旧模板文件重扫与更新保留来源头、注释和原文换行，不接管同名手写文件',async t=>{
  const {store,file,read,manifest}=await fixture(t)
  const data=draft(hero('Hero'),[{...card('Echo'),cost:1}])
  await store.sync(data)
  const target=code('Echo','Cards'),baseline=await read(target)
  const old=('// <auto-generated by StS2 Creation Studio (RitsuLib).>\n'+baseline.replace('    private const int energyCost','    // preserved\n    private const int energyCost')).replaceAll('\n','\r\n')
  const metadata=await manifest()
  const {createHash}=await import('node:crypto')
  metadata.files[target]=createHash('sha256').update(old).digest('hex')
  await fs.writeFile(file(target),old)
  await fs.writeFile(file('.modstudio/manifest.json'),JSON.stringify(metadata))
  await store.rescan()
  await store.sync(data)
  assert.equal(await read(target),old)
  data.cards[0].cost=2
  await store.sync(data)
  assert.equal(await read(target),old.replace('energyCost = 1','energyCost = 2'))
})

test('删除池不接受同名卡牌、未确认的记录版本、其他池类型或手改文件',async t=>{
  const {store,file,read,manifest}=await fixture(t)
  await store.sync(draft(hero('Hero'),[card('Echo')]))
  const cardPath=code('Echo','Cards'),before=await read(cardPath)
  await assert.rejects(store.deletePool({kind:'card',className:'Echo'}))
  assert.equal(await read(cardPath),before)
  for(const kind of ['card','potion','relic']){
    const className='Standalone'+kind,request={kind,className}
    const {file:relative}=await store.createPool(request)
    const body=await read(relative),metadata=await manifest()
    await assert.rejects(store.deletePool({...request,kind:kind==='card'?'relic':'card'}))
    metadata.standalone[relative].version=999
    await fs.writeFile(file('.modstudio/manifest.json'),JSON.stringify(metadata))
    await assert.rejects(store.deletePool(request))
    assert.equal(await read(relative),body)
    metadata.standalone[relative].version=1
    await fs.writeFile(file('.modstudio/manifest.json'),JSON.stringify(metadata))
    await fs.appendFile(file(relative),'// 手写')
    await assert.rejects(store.deletePool(request))
    await fs.writeFile(file(relative),body)
    await store.deletePool(request)
    await assert.rejects(read(relative),{code:'ENOENT'})
  }
})
