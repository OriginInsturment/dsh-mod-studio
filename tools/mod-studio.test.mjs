import path from 'node:path'
import os from 'node:os'
import fs from 'node:fs/promises'
import { pathToFileURL } from 'node:url'

const workspace = path.resolve('.')
const fixture = path.join(workspace, '.fixtures', 'mod-project')
const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'mod-studio-test-'))
process.env.DSH_HOME = path.join(tempRoot, 'dsh-home')
const projectRoot = path.join(tempRoot, 'TestMod')
await fs.cp(fixture, projectRoot, { recursive: true })
const sourceRoot = path.join(tempRoot, 'GameSource')
await fs.mkdir(sourceRoot, { recursive: true })
await fs.writeFile(path.join(sourceRoot, 'project.godot'), 'config_version=5\n')
await fs.mkdir(process.env.DSH_HOME, { recursive: true })
await fs.writeFile(path.join(process.env.DSH_HOME, 'source-area.json'), JSON.stringify({ version: 1, sourcePath: sourceRoot }))

const { apply } = await import(pathToFileURL(path.resolve('index.js')).href)

let failed = 0
const check = (name, condition, detail) => {
  if (condition) console.log(`PASS ${name}`)
  else {
    failed += 1
    console.log(`FAIL ${name}${detail === undefined ? '' : ' :: ' + JSON.stringify(detail).slice(0, 600)}`)
  }
}

const routes = []
const fakeScoped = {
  effect: (fn) => { fn(); return () => {} },
  connection: {
    fetch: {
      register: (route) => { routes.push(route); return () => {} },
    },
  },
}
apply({
  effect: (fn) => { fn(); return () => {} },
  inject: (deps, callback) => {
    if (deps.includes('connection')) callback(fakeScoped)
  },
})
check('registers api, asset and frame routes', routes.length === 3 && routes[0].path === '/api/mod-studio' && routes[1].path === '/api/mod-studio/asset' && routes[2].path === '/api/mod-studio/frame', routes.map((route) => route.path))

const call = async (body) => {
  const response = await routes[0].fetch(new Request('http://localhost/api/mod-studio', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }))
  return await response.json()
}

const initial = await call({ action: 'state' })
check('state starts clean', initial.ok === true && initial.project === null, initial)

const opened = await call({ action: 'set-project', root: projectRoot })
check('opens the mod project', opened.ok === true && opened.project?.modId === 'TestMod', opened.project)
check('detects namespace', opened.project?.namespace === 'TestMod.Scripts', opened.project?.namespace)
check('scans card/singleton/manager', opened.scan?.counts?.card >= 1 && opened.scan?.counts?.singleton >= 1 && opened.scan?.counts?.manager >= 1, opened.scan?.counts)
check('finds ModInitializer', (opened.scan?.items ?? []).some((item) => item.attributes.some((attr) => attr.includes('ModInitializer'))), opened.scan?.items)

const drafts = {
  character: {
    uid: 'char-1', enabled: true, className: 'TestCharacter', title: '测试角色',
    maxHp: 80, startingGold: 99, gender: 'Neutral', color: '#8080ff',
    cardPool: '', relicPool: 'SharedRelicPool', potionPool: 'SharedPotionPool',
  },
  cards: [{
    uid: 'card-1', enabled: true, className: 'TestCard', title: '测试卡牌', description: '造成{Damage:diff()}点伤害。',
    cost: 1, type: 'Attack', rarity: 'Common', target: 'AnyEnemy', pool: '', damage: 6, block: 0, upgradeDamage: 3, starter: true,
  }],
  relics: [{
    uid: 'relic-1', enabled: true, className: 'TestRelic', title: '测试遗物', description: '抽{Cards}张牌。',
    flavor: '测试', rarity: 'Common', pool: 'SharedRelicPool', cards: 1, starter: true,
  }],
  potions: [{
    uid: 'potion-1', enabled: true, className: 'TestPotion', title: '测试药水', description: '测试。', rarity: 'Common', target: 'Self',
  }],
  events: [{
    uid: 'event-1', enabled: true, className: 'TestEvent', title: '测试事件', description: '', act: 'Glory',
  }],
  enchantments: [{
    uid: 'ench-1', enabled: true, className: 'TestEnchantment', title: '测试附魔', description: '测试。', extraText: '',
  }],
  design: [{
    uid: 'doc-1', title: '设计总览', kind: 'overview', version: '0.1.0', status: 'draft',
    content: '# 设计目标\n测试基线', acceptance: '', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
  }],
}

const synced = await call({ action: 'sync', drafts })
check('sync succeeds', synced.ok === true && synced.report, synced.report)
check('sync writes character/pool/card', synced.report?.written?.some((file) => file.includes('Characters/TestCharacter.cs')) && synced.report?.written?.some((file) => file.includes('Characters/TestCharacterCardPool.cs')) && synced.report?.written?.some((file) => file.includes('Cards/TestCard.cs')), synced.report?.written)
check('design docs survive sync', synced.drafts?.design?.length === 1 && synced.drafts.design[0].content.includes('测试基线'), synced.drafts?.design)

const saved = await call({ action: 'save-drafts', drafts: { ...drafts, cards: [] } })
check('save-drafts returns design docs', saved.drafts?.design?.length === 1, saved.drafts?.design)
const reloaded = await call({ action: 'state' })
check('state returns design docs', reloaded.drafts?.design?.length === 1, reloaded.drafts?.design)

const read = (relative) => fs.readFile(path.join(projectRoot, relative), 'utf8')
const cardFile = await read('Scripts/Cards/TestCard.cs')
check('card template omits the legacy starter attribute', !cardFile.includes('RegisterCharacterStarterCard'), cardFile.slice(0, 400))
check('card template has damage command', cardFile.includes('DamageCmd.Attack'), cardFile.slice(0, 800))
const charFile = await read('Scripts/Characters/TestCharacter.cs')
check('character uses generated pools', charFile.includes('ModCharacterTemplate<TestCharacterCardPool, TestCharacterRelicPool, TestCharacterPotionPool>'), charFile.slice(0, 800))
check('character declares the starting deck', /LocalStartingDeck\s*=>\s*\[/.test(charFile) && (charFile.match(/ModelDb\.Card<TestCard>\(\)/g) || []).length === 1, charFile.slice(0, 1200))
const loc = JSON.parse(await read('TestMod/localization/zhs/cards.json'))
check('localization keeps existing user keys', loc['USER_CARD_KEEP.title'] === '保留我', loc)
check('localization adds card keys', typeof loc['TESTMOD_CARD_TEST_CARD.title'] === 'string', Object.keys(loc))

const editedDrafts = JSON.parse(JSON.stringify(drafts))
editedDrafts.cards[0].description = '造成{Damage:diff()}点伤害，抽1张牌。'
 editedDrafts.cards[0].descriptionManual = true
const second = await call({ action: 'sync', drafts: editedDrafts })
check('second sync updates localization', second.ok === true, second.report)
const loc2 = JSON.parse(await read('TestMod/localization/zhs/cards.json'))
check('updated description is written', loc2['TESTMOD_CARD_TEST_CARD.description'] === '造成{Damage:diff()}点伤害，抽1张牌。', loc2['TESTMOD_CARD_TEST_CARD.description'])

// User edits a generated file; the next sync must not overwrite it.
await fs.appendFile(path.join(projectRoot, 'Scripts/Cards/TestCard.cs'), '\n// user edit\n')
const thirdDrafts = JSON.parse(JSON.stringify(editedDrafts))
thirdDrafts.cards[0].damage = 99
const third = await call({ action: 'sync', drafts: thirdDrafts })
const cardAfter = await read('Scripts/Cards/TestCard.cs')
check('user-edited generated file is preserved', cardAfter.includes('// user edit') && !cardAfter.includes('DamageVar(99'), cardAfter.slice(-300))
check('sync reports the conflict', third.report?.conflicts?.some((entry) => entry.path.includes('TestCard.cs')), third.report?.conflicts)

const knowledge = await call({ action: 'knowledge', topic: 'ritsulib' })
check('knowledge returns RitsuLib notes', knowledge.ok === true && knowledge.text.includes('RitsuLib'), knowledge.text?.slice(0, 120))

const rescan = await call({ action: 'scan' })
check('rescan includes generated files', rescan.ok === true && rescan.scan.items.some((item) => item.isGenerated), rescan.scan?.items?.length)

await fs.rm(tempRoot, { recursive: true, force: true })
console.log(failed === 0 ? 'ALL PASS' : `${failed} FAILED`)
process.exit(failed === 0 ? 0 : 1)

