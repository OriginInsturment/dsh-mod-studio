import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import vm from 'node:vm'
import { pathToFileURL } from 'node:url'

const workspace = path.resolve('.')
const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'mod-studio-starters-'))
process.env.DSH_HOME = path.join(temp, 'home')
const root = path.join(temp, 'TestMod')
const source = path.join(temp, 'GameSource')
await fs.cp(path.join(workspace, '.fixtures', 'mod-project'), root, { recursive: true })
await fs.mkdir(source)
await fs.writeFile(path.join(source, 'project.godot'), 'config_version=5\n')
await fs.mkdir(process.env.DSH_HOME)
await fs.writeFile(path.join(process.env.DSH_HOME, 'source-area.json'), JSON.stringify({ version: 1, sourcePath: source }))

let failed = 0
const check = (name, condition, detail) => {
  if (condition) console.log(`PASS ${name}`)
  else {
    failed += 1
    console.log(`FAIL ${name}${detail === undefined ? '' : ' :: ' + JSON.stringify(detail).slice(0, 800)}`)
  }
}

// The client helper is exposed the same way other panel internals are tested.
const clientSource = await fs.readFile(path.join(workspace, 'client.js'), 'utf8')
let spec
vm.runInNewContext(
  clientSource.replace("      inject: ['slots', 'locale'],", "      defaultStarterCards,\n      inject: ['slots', 'locale'],"),
  { window: { __ModuleLoader__: { load: (value) => { spec = value } } } },
)
const plugin = spec.factory(() => ({}))
const character = { className: 'MyCharacter' }
const plain = plugin.defaultStarterCards(character, [])
const [strike, defend] = plain

check('creates exactly two starter cards', plain.length === 2, plain.length)
check('strike mirrors the vanilla baseline', strike.className === 'Strike' && strike.title === '打击' && strike.type === 'Attack' && strike.rarity === 'Basic' && strike.target === 'AnyEnemy' && strike.cost === 1 && strike.damage === 6 && strike.upgradeDamage === 3 && strike.hits === 1, strike)
check('defend mirrors the vanilla baseline', defend.className === 'Defend' && defend.title === '防御' && defend.type === 'Skill' && defend.rarity === 'Basic' && defend.target === 'Self' && defend.cost === 1 && defend.hasBlock === true && defend.block === 5 && defend.upgradeBlock === 3, defend)
check('both mark four starting copies', strike.starter === true && strike.starterCount === 4 && defend.starter === true && defend.starterCount === 4, [strike.starterCount, defend.starterCount])
check('both stay in the character pool', strike.pool === '' && defend.pool === '', [strike.pool, defend.pool])
check('cards are distinct drafts', strike.uid !== defend.uid, [strike.uid, defend.uid])

const collided = plugin.defaultStarterCards(character, [{ className: 'Strike' }])
check('draft collisions are prefixed with the character', collided[0].className === 'MyCharacterStrike' && collided[1].className === 'Defend', collided.map((card) => card.className))
const doubly = plugin.defaultStarterCards(character, [{ className: 'Strike' }, { className: 'MyCharacterStrike' }], ['Defend'])
check('code collisions also get a unique class name', doubly[0].className === 'MyCharacterStrike2' && doubly[1].className === 'MyCharacterDefend', doubly.map((card) => card.className))

// A project that already defines Strike must still get a real pool card.
const starters = plugin.defaultStarterCards(character, [], ['Strike'])

const { apply } = await import(pathToFileURL(path.join(workspace, 'index.js')).href)
const routes = []
const scoped = { effect: (fn) => { fn(); return () => {} }, connection: { fetch: { register: (route) => { routes.push(route); return () => {} } } } }
apply({ effect: (fn) => { fn() }, inject: (deps, callback) => { if (deps.includes('connection')) callback(scoped) } })
const call = async (body) => {
  const response = await routes[0].fetch(new Request('http://localhost/api/mod-studio', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  }))
  return await response.json()
}

try {
  check('opens the fixture project', (await call({ action: 'set-project', root })).ok === true)
  const drafts = {
    character: {
      uid: 'char-1', enabled: true, className: 'MyCharacter', title: '新角色', description: '',
      maxHp: 80, startingGold: 99, gender: 'Neutral', color: '#8d7bff',
      cardPool: '', relicPool: 'SharedRelicPool', potionPool: 'SharedPotionPool',
    },
    cards: starters,
  }
  const preview = await call({ action: 'preview-generation', drafts })
  check('generation succeeds', preview.ok === true, preview.error)
  const files = new Map((preview.files || []).map((file) => [file.path, file.content || '']))
  const strikeCode = files.get('Scripts/Cards/MyCharacterStrike.cs') || ''
  const defendCode = files.get('Scripts/Cards/Defend.cs') || ''
  check('generates the character card pool', files.has('Scripts/Characters/MyCharacterCardPool.cs'), [...files.keys()])
  check('generates the character relic pool', files.has('Scripts/Characters/MyCharacterRelicPool.cs'), [...files.keys()])
  check('generates the character potion pool', files.has('Scripts/Characters/MyCharacterPotionPool.cs'), [...files.keys()])
  check('strike registers into the character pool', strikeCode.includes('[RegisterCard(typeof(MyCharacterCardPool))]'), strikeCode.slice(0, 400))
  check('starter cards carry no starter attribute', !strikeCode.includes('RegisterCharacterStarterCard') && !defendCode.includes('RegisterCharacterStarterCard'), strikeCode.slice(0, 400))
  check('strike keeps vanilla numbers', strikeCode.includes('new DamageVar(6') && strikeCode.includes('UpgradeValueBy(3'), strikeCode)
  check('defend registers into the character pool', defendCode.includes('[RegisterCard(typeof(MyCharacterCardPool))]'), defendCode.slice(0, 400))
  check('defend keeps vanilla numbers', defendCode.includes('new BlockVar(5') && defendCode.includes('GainBlock'), defendCode)
  check('generates the character beside its pool', files.has('Scripts/Characters/MyCharacter.cs'), [...files.keys()])

  const characterCode = files.get('Scripts/Characters/MyCharacter.cs') || ''
  check('character mounts its derived pools', characterCode.includes('ModCharacterTemplate<MyCharacterCardPool, MyCharacterRelicPool, MyCharacterPotionPool>'), characterCode)
  check('character declares the starting deck', characterCode.includes('protected override IEnumerable<CardModel> LocalStartingDeck => ['), characterCode)
  check('starting deck has four strikes', (characterCode.match(/ModelDb\.Card<MyCharacterStrike>\(\)/g) || []).length === 4, characterCode)
  check('starting deck has four defends', (characterCode.match(/ModelDb\.Card<Defend>\(\)/g) || []).length === 4, characterCode)
  const relicPoolCode = files.get('Scripts/Characters/MyCharacterRelicPool.cs') || ''
  const potionPoolCode = files.get('Scripts/Characters/MyCharacterPotionPool.cs') || ''
  check('relic pool overrides only the required member', relicPoolCode.includes(': TypeListRelicPoolModel') && relicPoolCode.includes('override string EnergyColorName') && !relicPoolCode.includes('LabOutlineColor'), relicPoolCode)
  check('potion pool overrides only the required member', potionPoolCode.includes(': TypeListPotionPoolModel') && potionPoolCode.includes('override string EnergyColorName') && !potionPoolCode.includes('LabOutlineColor'), potionPoolCode)

  // Sync must publish the freshly generated character class into the project
  // snapshot, so the character page shows it without waiting for a reload.
  const synced = await call({ action: 'sync', drafts })
  check('sync succeeds for the character preset', synced.ok === true, synced.report)
  const projectCharacters = synced.project?.characters ?? []
  check('generated character is listed in the project', projectCharacters.some((entry) => entry.className === 'MyCharacter'), projectCharacters)
  check('generated character class is read from its standard folder', (synced.project?.characters ?? []).some((entry) => String(entry.file).replace(/\\/g, '/') === 'Scripts/Characters/MyCharacter.cs'), projectCharacters)
  const generatedItems = (synced.scan?.items ?? []).filter((item) => item.className === 'MyCharacter')
  check('generated character is flagged as generated', generatedItems.length > 0 && generatedItems.every((item) => item.isGenerated === true), generatedItems)
  check('generated cards are flagged as generated', (synced.scan?.items ?? []).filter((item) => item.className === 'Defend').every((item) => item.isGenerated === true), (synced.scan?.items ?? []).filter((item) => item.className === 'Defend'))

  // A rescan from a cold snapshot must reach the same conclusion.
  const rescanned = await call({ action: 'scan' })
  check('rescan also detects the generated character', rescanned.ok === true && (rescanned.project?.characters ?? []).some((entry) => entry.className === 'MyCharacter'), rescanned.project?.characters)
} finally {
  // temp is the exact mkdtemp root created by this test.
  await fs.rm(temp, { recursive: true, force: true })
}

console.log(failed === 0 ? 'ALL PASS' : `${failed} FAILED`)
process.exit(failed === 0 ? 0 : 1)
