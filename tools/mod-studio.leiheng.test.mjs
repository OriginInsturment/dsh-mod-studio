import path from 'node:path'
import os from 'node:os'
import fs from 'node:fs/promises'
import { pathToFileURL } from 'node:url'

const workspace = path.resolve('.')
const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'mod-studio-leiheng-'))
process.env.DSH_HOME = path.join(tempRoot, 'dsh-home')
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
    console.log(`FAIL ${name}${detail === undefined ? '' : ' :: ' + JSON.stringify(detail).slice(0, 800)}`)
  }
}

const routes = []
const scoped = {
  effect: (fn) => { fn(); return () => {} },
  connection: { fetch: { register: (route) => { routes.push(route); return () => {} } } },
}
apply({
  effect: (fn) => { fn(); return () => {} },
  inject: (_deps, callback) => callback(scoped),
})
const call = async (body) => {
  const response = await routes[0].fetch(new Request('http://localhost/api/mod-studio', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  }))
  return await response.json()
}

const root = 'E:\\杀戮尖塔2Mod项目\\项目\\LeiHeng'
const opened = await call({ action: 'set-project', root })
check('opens LeiHeng', opened.ok === true, opened)
check('detects BaseLib', opened.project?.library === 'base', opened.project?.library)
check('detects card base', opened.project?.cardBase === 'LeiHengCardBase', opened.project?.cardBase)
check('detects card pool', opened.project?.cardPool === 'LeiHengCardPool', opened.project?.cardPool)
check('detects relic pool', opened.project?.relicPool === 'LeiHengRelicPool', opened.project?.relicPool)
check('detects potion pool', opened.project?.potionPool === 'LeiHengPotionPool', opened.project?.potionPool)
check('detects character', opened.project?.characterClass === 'LeiHeng', opened.project?.characterClass)
check('detects event manager', (opened.scan?.items ?? []).some((item) => item.kind === 'eventManager' && item.className === 'HarmonyHookAction'), opened.scan?.counts)
check('counts localization files', (opened.project?.localizationFiles ?? []).length >= 5, opened.project?.localizationFiles)
check('collects mod keywords from code and localization', opened.project?.keywordLibrary?.keywords?.some((keyword) => keyword.field === 'Trick' && keyword.label === '技巧' && keyword.position === 'before') && opened.project?.keywordLibrary?.keywords?.some((keyword) => keyword.field === 'Reload' && keyword.position === 'after'), opened.project?.keywordLibrary?.keywords)
check('matches compact custom keyword localization keys', opened.project?.keywordLibrary?.keywords?.some((keyword) => keyword.field === 'FightBack' && keyword.label === '回击') && !opened.project?.keywordLibrary?.keywords?.some((keyword) => keyword.code === 'FIGHTBACK' && keyword.label !== '回击'), opened.project?.keywordLibrary?.keywords)
check('collects mod dynamic variables', opened.project?.keywordLibrary?.variables?.some((variable) => variable.key === 'Blunt-Fire' && variable.className === 'BluntFireVar'), opened.project?.keywordLibrary?.variables)
check('resolves custom keyword on a project card', opened.project?.cards?.find((card) => card.className === 'BluntInLeiHeng')?.keywordsResolved?.some((keyword) => keyword.label === '重新装填' && keyword.position === 'after'), opened.project?.cards?.find((card) => card.className === 'BluntInLeiHeng')?.keywordsResolved)
const mang = opened.project?.enchantments?.find((entry) => entry.className === 'MangEnchantment')
check('resolves enchantment dynamic damage', mang?.descriptionRich?.includes('2') && !mang?.descriptionRich?.includes('{Damage}'), mang?.descriptionRich)
check('resolves enchantment extra card text', mang?.extraTextRich?.includes('望-') && mang?.extraTextRich?.includes('1') && !mang?.extraTextRich?.includes('{Amount}'), mang?.extraTextRich)
check('lists implemented cards', (opened.project?.cards ?? []).length > 80, opened.project?.cards?.length)
check('reads localized card title', (opened.project?.cards ?? []).some((card) => card.className === 'StrikeLeiHeng' && card.title === '打击'), (opened.project?.cards ?? []).find((card) => card.className === 'StrikeLeiHeng'))
check('reads character background', (opened.project?.characters ?? []).some((character) => /char_select_bg/i.test(character.backgroundImage || '')), opened.project?.characters)
check('keeps inline image markers in rich text', (opened.project?.cards ?? []).some((card) => String(card.descriptionRich || '').includes('⟦IMG:')), (opened.project?.cards ?? []).find((card) => String(card.descriptionRich || '').includes('⟦IMG:')))

const assets = await call({ action: 'assets' })
check('lists project images', assets.ok === true && (assets.images ?? []).some((image) => image.includes('images/card_portraits')), assets.images?.slice(0, 5))

const assetResponse = await routes[1].fetch(new Request(`http://localhost/api/mod-studio/asset?path=${encodeURIComponent('LeiHeng/images/charui/big_energy.png')}`))
check('serves an image asset', assetResponse.status === 200 && (assetResponse.headers.get('content-type') || '').startsWith('image/'), assetResponse.status)

// BaseLib project generation and quick actions.
const baseRoot = path.join(tempRoot, 'BaseMod')
await fs.mkdir(path.join(baseRoot, 'Scripts'), { recursive: true })
await fs.mkdir(path.join(baseRoot, 'BaseMod', 'localization', 'zhs'), { recursive: true })
await fs.writeFile(path.join(baseRoot, 'project.godot'), 'config_version=5\n')
await fs.writeFile(path.join(baseRoot, 'BaseMod.csproj'), '<Project Sdk="Godot.NET.Sdk/4.5.1"><PropertyGroup><TargetFramework>net9.0</TargetFramework><RootNamespace>BaseMod</RootNamespace></PropertyGroup><ItemGroup><PackageReference Include="Alchyr.Sts2.BaseLib" Version="3.4.0" /></ItemGroup></Project>')
await fs.writeFile(path.join(baseRoot, 'BaseMod.json'), JSON.stringify({ id: 'BaseMod', name: 'Base Mod', version: '0.1.0', dependencies: [{ id: 'BaseLib' }] }))
await fs.writeFile(path.join(baseRoot, 'README.md'), '# Base Mod\nDesign notes.')
await fs.writeFile(path.join(baseRoot, 'Scripts', 'Entry.cs'), '[ModInitializer(nameof(Init))] public class Entry { public static void Init() {} }')
await fs.writeFile(path.join(baseRoot, 'Scripts', 'BaseModCardBase.cs'), 'using BaseLib.Abstracts;\nnamespace BaseMod;\n\npublic abstract class BaseModCardBase : CustomCardModel\n{\n}\n')
await fs.writeFile(path.join(baseRoot, 'Scripts', 'BaseModCardPool.cs'), 'using BaseLib.Abstracts;\nnamespace BaseMod;\n\npublic class BaseModCardPool : CustomCardPoolModel\n{\n}\n')
await fs.writeFile(path.join(baseRoot, 'Scripts', 'BaseModRelicPool.cs'), 'using BaseLib.Abstracts;\nnamespace BaseMod;\n\npublic class BaseModRelicPool : CustomRelicPoolModel\n{\n}\n')
await fs.writeFile(path.join(baseRoot, 'Scripts', 'BaseModPotionPool.cs'), 'using BaseLib.Abstracts;\nnamespace BaseMod;\n\npublic class BaseModPotionPool : CustomPotionPoolModel\n{\n}\n')
await fs.writeFile(path.join(baseRoot, 'BaseMod', 'localization', 'zhs', 'cards.json'), '{ "KEEP.title": "keep" }')

const baseOpened = await call({ action: 'set-project', root: baseRoot })
check('detects BaseLib project profile', baseOpened.project?.library === 'base' && baseOpened.project?.cardBase === 'BaseModCardBase' && baseOpened.project?.cardPool === 'BaseModCardPool', baseOpened.project)
check('BaseLib project exposes card and relic pools', (baseOpened.project?.cardPools || []).some((pool) => pool.className === 'BaseModCardPool') && (baseOpened.project?.relicPools || []).some((pool) => pool.className === 'BaseModRelicPool'), { cardPools: baseOpened.project?.cardPools, relicPools: baseOpened.project?.relicPools })
check('detects BaseLib docs', (baseOpened.project?.docs ?? []).some((doc) => doc.name === 'README.md'), baseOpened.project?.docs)

const baseDrafts = {
  character: { uid: 'bch1', enabled: true, className: 'BaseHero', title: '基础角色', description: '', maxHp: 75, startingGold: 99, gender: 'Neutral', color: '#8d7bff', cardPool: 'BaseModCardPool', relicPool: 'BaseModRelicPool', potionPool: 'BaseModPotionPool' },
  cards: [{ uid: 'bc1', enabled: true, className: 'TestStrike', title: '测试打击', description: '造成{Damage:diff()}点伤害。', cost: 1, type: 'Attack', rarity: 'Common', target: 'AnyEnemy', pool: '', hasAttack: true, damage: 6, hits: 2, upgradeDamage: 2, hasBlock: false, block: 0, upgradeBlock: 0, effect: 'none', effectValue: 0, upgradeEffect: 0, portrait: '', frame: '', starter: false, hoverTips: ['static:Forge', 'custom:BASEMOD-CUSTOM_TIP'] }],
  relics: [{ uid: 'br1', enabled: true, className: 'TestRelic', title: '测试遗物', description: '', flavor: '', rarity: 'Common', pool: '', cards: 1, starter: false }],
  tips: [{ uid: 'bt1', enabled: true, key: 'BASEMOD-CUSTOM_TIP', label: '测试提示', description: '测试提示描述。' }],
  potions: [], events: [{
    uid: 'be1', enabled: true, className: 'BaseEvent', title: '基础事件', description: '一段故事。', act: 'Glory',
    backgroundMode: 'image', backgroundImage: 'BaseMod/images/events/base.png', backgroundScene: '', layoutScene: '',
    stages: [ { id: 'INITIAL', title: '开场', description: '开场文本。', options: [{ id: 'LEAVE', title: '离开', description: '结束文本。', target: 'END' }] }, { id: 'END', title: '结束阶段', description: '事件结束。', terminal: true, options: [] } ],
  }], enchantments: [], design: [], settings: { cardFrame: 'BaseMod/images/card_frames/frame.png' },
}
const baseSynced = await call({ action: 'sync', drafts: baseDrafts })
check('BaseLib sync succeeds', baseSynced.ok === true, baseSynced.report)
const baseCard = await fs.readFile(path.join(baseRoot, 'Scripts/Cards/TestStrike.cs'), 'utf8')
check('BaseLib card uses Pool attribute', baseCard.includes('[Pool(typeof(BaseModCardPool))]'), baseCard.slice(0, 300))
check('BaseLib card extends project base', baseCard.includes('class TestStrike : BaseModCardBase'), baseCard.slice(0, 500))
check('BaseLib card uses hit count', baseCard.includes('.WithHitCount(2)'), baseCard)
check('BaseLib card uses ExtraHoverTips', baseCard.includes('ExtraHoverTips') && baseCard.includes('StaticHoverTip.Forge'), baseCard)
check('BaseLib cards and character share the chosen pool', baseCard.includes('[Pool(typeof(BaseModCardPool))]'), baseCard)
const baseHero = await fs.readFile(path.join(baseRoot, 'Scripts/Characters/BaseHero.cs'), 'utf8')
check('BaseLib character uses character pool fields', baseHero.includes('CardPool<BaseModCardPool>') && baseHero.includes('RelicPool<BaseModRelicPool>') && baseHero.includes('PotionPool<BaseModPotionPool>'), baseHero)
const baseEvent = await fs.readFile(path.join(baseRoot, 'Scripts/Events/BaseEvent.cs'), 'utf8')
check('BaseLib event uses CustomEventModel and Option', baseEvent.includes('class BaseEvent : CustomEventModel') && baseEvent.includes('Option(Option_INITIAL_LEAVE') && baseEvent.includes('SetEventFinished(PageDescription("END"))') && !baseEvent.includes('OpenEND()'), baseEvent)
check('BaseLib event writes act and portrait', baseEvent.includes('ModelDb.Act<Glory>()') && baseEvent.includes('CustomInitialPortraitPath'), baseEvent)
const baseEventLoc = JSON.parse(await fs.readFile(path.join(baseRoot, 'BaseMod/localization/zhs/events.json'), 'utf8'))
check('BaseLib event localization uses page and option keys', baseEventLoc['BASEMOD-BASE_EVENT.pages.INITIAL.description'] === '开场文本。' && baseEventLoc['BASEMOD-BASE_EVENT.pages.INITIAL.options.LEAVE'] === '离开' && baseEventLoc['BASEMOD-BASE_EVENT.pages.END.description'] === '事件结束。', baseEventLoc)
check('BaseLib custom hover tip uses factory', baseCard.includes('HoverTipFactory.Static(ModHoverTips.CustomTip)') && !baseCard.includes('new HoverTip'), baseCard)
const baseHoverTips = await fs.readFile(path.join(baseRoot, 'Scripts/HoverTips/ModHoverTips.cs'), 'utf8')
check('BaseLib custom hover tip holder uses CustomEnum', baseHoverTips.includes('[CustomEnum("CUSTOM_TIP")]') && baseHoverTips.includes('public static StaticHoverTip CustomTip') && !baseHoverTips.includes('new HoverTip'), baseHoverTips)
const baseRelic = await fs.readFile(path.join(baseRoot, 'Scripts/Relics/TestRelic.cs'), 'utf8')
check('BaseLib relic uses CustomRelicModel', baseRelic.includes('class TestRelic : CustomRelicModel') && baseRelic.includes('[Pool(typeof(BaseModRelicPool))]'), baseRelic.slice(0, 400))
const baseLoc = JSON.parse(await fs.readFile(path.join(baseRoot, 'BaseMod/localization/zhs/cards.json'), 'utf8'))
check('BaseLib localization key format', typeof baseLoc['BASEMOD-TEST_STRIKE.title'] === 'string' && baseLoc['KEEP.title'] === 'keep', baseLoc)
check('BaseLib card and relic auto descriptions are localized', baseLoc['BASEMOD-TEST_STRIKE.description'].includes('{Damage:diff()}') && JSON.parse(await fs.readFile(path.join(baseRoot, 'BaseMod/localization/zhs/relics.json'), 'utf8'))['BASEMOD-TEST_RELIC.description'].includes('{Cards}'), baseLoc)

const enumResult = await call({ action: 'create-enum', name: 'TestEnum', values: ['A', 'B'] })
check('quick enum writes a file', enumResult.ok === true && (await fs.readFile(path.join(baseRoot, enumResult.file), 'utf8')).includes('enum TestEnum'), enumResult)
const valuedEnum = await call({ action: 'create-enum', name: 'ValuedEnum', fields: [{ name: 'First', value: '1' }, { name: 'Second', value: '0x10' }, { name: 'Third', value: '' }] })
const valuedEnumText = valuedEnum.ok === true ? await fs.readFile(path.join(baseRoot, valuedEnum.file), 'utf8') : ''
check('enum modal fields support explicit values', valuedEnumText.includes('First = 1,') && valuedEnumText.includes('Second = 0x10,') && valuedEnumText.includes('Third,'), { result: valuedEnum, text: valuedEnumText })
const localizeResult = await call({ action: 'localize', drafts: baseDrafts })
check('quick localization fills files', localizeResult.ok === true && (localizeResult.files ?? []).some((file) => file.endsWith('cards.json')), localizeResult)
const docResult = await call({ action: 'read-doc', path: 'README.md' })
check('reads a project doc', docResult.ok === true && docResult.text.includes('Design notes'), docResult)

const noneSettings = await call({ action: 'project-settings', library: 'none', externalDependencies: ['ExternalLib'] })
check('project settings switch to vanilla and persist external dependency', noneSettings.ok === true && noneSettings.project?.library === 'none' && noneSettings.project?.librarySource === 'manual' && noneSettings.project?.externalDependencies?.includes('ExternalLib'), noneSettings.project)
const baseManifest = JSON.parse(await fs.readFile(path.join(baseRoot, 'BaseMod.json'), 'utf8'))
check('external dependency is written to manifest', (baseManifest.dependencies || []).some((dep) => (dep.id || dep) === 'ExternalLib'), baseManifest.dependencies)
// Switching to vanilla must also drop the framework entry, otherwise the manifest lies about the project.
check('vanilla drops the framework dependency', !(baseManifest.dependencies || []).some((dep) => (dep.id || dep) === 'BaseLib'), baseManifest.dependencies)
const noneSync = await call({ action: 'sync', drafts: baseDrafts })
check('vanilla mode skips framework code generation', noneSync.ok === true && (noneSync.report?.conflicts || []).some((entry) => entry.reason === 'vanilla-manual'), noneSync.report)
const noneLoc = JSON.parse(await fs.readFile(path.join(baseRoot, 'BaseMod/localization/zhs/cards.json'), 'utf8'))
check('vanilla localization uses class-name keys', typeof noneLoc['TEST_STRIKE.title'] === 'string' && noneLoc['TEST_STRIKE.title'] === '测试打击', noneLoc)
const baseSettings = await call({ action: 'project-settings', library: 'base' })
check('project settings can switch back to BaseLib', baseSettings.ok === true && baseSettings.project?.library === 'base' && baseSettings.project?.externalDependencies?.includes('ExternalLib'), baseSettings.project)

await fs.rm(tempRoot, { recursive: true, force: true })
console.log(failed === 0 ? 'ALL PASS' : `${failed} FAILED`)
process.exit(failed === 0 ? 0 : 1)


