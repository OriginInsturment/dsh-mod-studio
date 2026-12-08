import path from 'node:path'
import os from 'node:os'
import fs from 'node:fs/promises'
import { pathToFileURL } from 'node:url'

const workspace = path.resolve('.')
const fixture = path.join(workspace, '.fixtures', 'mod-project')
const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'mod-studio-v3-'))
process.env.DSH_HOME = path.join(tempRoot, 'dsh-home')
const projectRoot = path.join(tempRoot, 'TestMod')
await fs.cp(fixture, projectRoot, { recursive: true })
const sourceRoot = path.join(tempRoot, 'GameSource')
await fs.mkdir(sourceRoot, { recursive: true })
await fs.writeFile(path.join(sourceRoot, 'project.godot'), 'config_version=5\n')
await fs.mkdir(process.env.DSH_HOME, { recursive: true })
await fs.writeFile(path.join(process.env.DSH_HOME, 'source-area.json'), JSON.stringify({ version: 1, sourcePath: sourceRoot }))

await fs.mkdir(path.join(projectRoot, 'Scripts', 'Powers'), { recursive: true })
await fs.mkdir(path.join(projectRoot, 'Scripts', 'Relics'), { recursive: true })
await fs.mkdir(path.join(projectRoot, 'Scripts', 'DynamicVars'), { recursive: true })
await fs.mkdir(path.join(projectRoot, 'Scripts', 'Keywords'), { recursive: true })
await fs.mkdir(path.join(projectRoot, 'Scripts', 'Enchantments'), { recursive: true })
await fs.mkdir(path.join(projectRoot, 'TestMod', 'images', 'charui'), { recursive: true })
await fs.mkdir(path.join(projectRoot, 'TestMod', 'images', 'card_portraits'), { recursive: true })
await fs.mkdir(path.join(projectRoot, 'TestMod', 'images', 'powers'), { recursive: true })
await fs.writeFile(path.join(projectRoot, 'TestMod', 'images', 'card_portraits', 'Strike.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]))
await fs.writeFile(path.join(projectRoot, 'TestMod', 'images', 'powers', 'TestPower.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]))
await fs.writeFile(path.join(projectRoot, 'Scripts', 'Powers', 'TestPower.cs'), `using MegaCrit.Sts2.Core.Entities.Powers;
using MegaCrit.Sts2.Core.Models.Powers;
using STS2RitsuLib.Interop.AutoRegistration;
using STS2RitsuLib.Scaffolding.Content;

namespace TestMod.Scripts.Powers;

[RegisterPower]
public sealed class TestPower : ModPowerTemplate
{
    public override PowerType Type => PowerType.Buff;
    public override PowerStackType StackType => PowerStackType.Counter;

    public override PowerAssetProfile AssetProfile => new(
        IconPath: "res://TestMod/images/powers/TestPower.png",
        BigIconPath: "res://TestMod/images/powers/TestPower.png"
    );
}
`)
await fs.writeFile(path.join(projectRoot, 'Scripts', 'Relics', 'TestRelic.cs'), `using MegaCrit.Sts2.Core.Entities.Relics;
using MegaCrit.Sts2.Core.Localization.DynamicVars;
using STS2RitsuLib.Interop.AutoRegistration;
using STS2RitsuLib.Scaffolding.Content;

namespace TestMod.Scripts.Relics;

[RegisterRelic(typeof(SharedRelicPool))]
public sealed class TestRelic : ModRelicTemplate
{
    public override RelicRarity Rarity => RelicRarity.Common;
    protected override IEnumerable<DynamicVar> CanonicalVars => [new CardsVar(1)];
}
`)
await fs.writeFile(path.join(projectRoot, 'TestMod', 'localization', 'zhs', 'powers.json'), JSON.stringify({
  'TESTMOD_POWER_TEST_POWER.title': '测试能力',
  'TESTMOD_POWER_TEST_POWER.description': '测试能力描述。',
}))
await fs.writeFile(path.join(projectRoot, 'TestMod', 'localization', 'zhs', 'relics.json'), JSON.stringify({
  'TESTMOD_RELIC_TEST_RELIC.title': '测试遗物',
  'TESTMOD_RELIC_TEST_RELIC.description': '每回合开始时，抽[blue]{Cards}[/blue]张牌。',
  'TESTMOD_RELIC_TEST_RELIC.flavor': '测试风味。',
}))
await fs.writeFile(path.join(projectRoot, 'TestMod', 'localization', 'zhs', 'card_keywords.json'), JSON.stringify({
  'INNATE.title': '固有',
  'INNATE.description': '战斗开始时在手牌中。',
  'RETAIN.title': '保留',
  'RETAIN.description': '回合结束时不被弃掉。',
  'TESTMOD-TRICK.title': '技巧',
  'TESTMOD-TRICK.description': '测试自定义关键词。',
}))
await fs.writeFile(path.join(projectRoot, 'TestMod', 'localization', 'zhs', 'static_hover_tips.json'), JSON.stringify({
  'TEST-BOOST.title': '测试增幅',
  'TEST-BOOST.description': '获得[blue]{Amount}[/blue]点测试增幅。',
}))
await fs.writeFile(path.join(projectRoot, 'Scripts', 'DynamicVars', 'TestBoostVar.cs'), `using MegaCrit.Sts2.Core.Localization.DynamicVars;

namespace TestMod.Scripts.DynamicVars;

public class TestBoostVar : DynamicVar
{
    public const string Key = "Test-Boost";
    public TestBoostVar(decimal baseValue) : base(Key, baseValue) { }
}
`)
await fs.writeFile(path.join(projectRoot, 'TestMod', 'images', 'charui', 'text_energy.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]))
await fs.writeFile(path.join(projectRoot, 'Scripts', 'Enchantments', 'MangTest.cs'), `using MegaCrit.Sts2.Core.Entities.Enchantments;
using MegaCrit.Sts2.Core.Localization.DynamicVars;
using MegaCrit.Sts2.Core.ValueProps;
using STS2RitsuLib.Scaffolding.Content;

namespace TestMod.Scripts.Enchantments;

[RegisterEnchantment]
public sealed class MangTest : ModEnchantmentTemplate
{
    public override bool ShowAmount => true;
    protected override IEnumerable<DynamicVar> CanonicalVars => [new DamageVar(2, ValueProp.Unpowered), new DynamicVar("IsTemporary", 0)];
}
`)
await fs.writeFile(path.join(projectRoot, 'Scripts', 'Cards', 'EnergyStrike.cs'), `using MegaCrit.Sts2.Core.Entities.Cards;
using MegaCrit.Sts2.Core.Localization.DynamicVars;
using STS2RitsuLib.Interop.AutoRegistration;
using STS2RitsuLib.Scaffolding.Content;

namespace TestMod.Scripts.Cards;

[RegisterCard(typeof(TestCardPool))]
public sealed class EnergyStrike : ModCardTemplate(1, CardType.Skill, CardRarity.Common, TargetType.Self)
{
    protected override IEnumerable<DynamicVar> CanonicalVars => [new EnergyVar(3)];
}
`)
await fs.writeFile(path.join(projectRoot, 'TestMod', 'localization', 'zhs', 'enchantments.json'), JSON.stringify({
  'TESTMOD_ENCHANTMENT_MANG_TEST.title': '望',
  'TESTMOD_ENCHANTMENT_MANG_TEST.description': '这张牌上的伤害值增加[blue]{Damage}[/blue]点{IsTemporary:cond:>0?\\n本附魔将在战斗结束时移除|}',
  'TESTMOD_ENCHANTMENT_MANG_TEST.extraCardText': '望-{Amount}{IsTemporary:cond:>0?\\n本附魔将在战斗结束时移除|}',
}))
await fs.writeFile(path.join(projectRoot, 'TestMod', 'localization', 'zhs', 'cards.json'), JSON.stringify({
  'USER_CARD_KEEP.title': '保留我',
  'USER_CARD_KEEP.description': '不要删除',
  'TESTMOD_CARD_ENERGY_STRIKE.title': '能量打击',
  'TESTMOD_CARD_ENERGY_STRIKE.description': '获得{Energy:energyIcons()}。',
}))
await fs.writeFile(path.join(projectRoot, 'Scripts', 'Keywords', 'TestKeywords.cs'), `using BaseLib.Abstracts;
using BaseLib.Patches.Content;
using MegaCrit.Sts2.Core.Entities.Cards;

namespace TestMod.Scripts.Keywords;

public static class TestKeywords
{
    [CustomEnum("Trick")]
    [KeywordProperties(AutoKeywordPosition.Before)]
    public static CardKeyword Trick;
}
`)
await fs.writeFile(path.join(projectRoot, 'DESIGN.docx'), Buffer.from('fake-docx'))
await fs.writeFile(path.join(projectRoot, 'NOTES.md'), '# 设计\n\n- 一条设计说明\n')
await fs.writeFile(path.join(projectRoot, 'Scripts', 'Cards', 'Strike.cs'), `using MegaCrit.Sts2.Core.Entities.Cards;
using MegaCrit.Sts2.Core.Localization.DynamicVars;
using MegaCrit.Sts2.Core.ValueProps;
using STS2RitsuLib.Interop.AutoRegistration;
using STS2RitsuLib.Scaffolding.Content;

namespace TestMod.Scripts.Cards;

[RegisterCard(typeof(TestCardPool))]
public sealed class Strike : ModCardTemplate(1, CardType.Attack, CardRarity.Basic, TargetType.AnyEnemy)
{
    protected override IEnumerable<DynamicVar> CanonicalVars => [new DamageVar(6, ValueProp.Move)];

    protected override IEnumerable<CardKeyword> CanonicalKeywords => [CardKeyword.Innate];

    protected override void OnUpgrade()
    {
        DynamicVars.Damage.UpgradeValueBy(3);
        base.EnergyCost.UpgradeBy(-1);
        AddKeyword(CardKeyword.Retain);
    }
}
`)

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
apply({ effect: (fn) => { fn(); return () => {} }, inject: (_deps, callback) => callback(scoped) })
const call = async (body) => {
  const response = await routes[0].fetch(new Request('http://localhost/api/mod-studio', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  }))
  return await response.json()
}

const opened = await call({ action: 'set-project', root: projectRoot })
check('detects powers', opened.project?.powers?.some((power) => power.className === 'TestPower'), opened.project?.powers)
check('keyword library contains builtin and custom keywords', opened.project?.keywordLibrary?.keywords?.some((keyword) => keyword.code === 'Innate' && keyword.label === '固有') && opened.project?.keywordLibrary?.keywords?.some((keyword) => keyword.code === 'Trick' && keyword.position === 'before'), opened.project?.keywordLibrary?.keywords)
check('keyword library contains dynamic variables', opened.project?.keywordLibrary?.variables?.some((variable) => variable.key === 'Test-Boost' && variable.className === 'TestBoostVar'), opened.project?.keywordLibrary?.variables)
check('card exposes resolved keywords', opened.project?.cards?.find((card) => card.className === 'Strike')?.keywordsResolved?.some((keyword) => keyword.label === '固有' && keyword.position === 'before'), opened.project?.cards?.find((card) => card.className === 'Strike')?.keywordsResolved)
check('detects energy icon asset', opened.project?.energyIconPath === 'TestMod/images/charui/text_energy.png', opened.project?.energyIconPath)
check('renders three energy icons', opened.project?.cards?.find((card) => card.className === 'EnergyStrike')?.descriptionRich?.split('⟦IMG:').length - 1 === 3, opened.project?.cards?.find((card) => card.className === 'EnergyStrike')?.descriptionRich)
const mang = opened.project?.enchantments?.find((entry) => entry.className === 'MangTest')
check('enchantment dynamic var resolves damage', mang?.descriptionRich?.includes('[blue]2[/blue]') && !mang?.descriptionRich?.includes('{Damage}'), mang?.descriptionRich)
check('enchantment cond formatter resolves', mang?.descriptionRich?.includes('{IsTemporary') === false, mang?.descriptionRich)
check('enchantment extra card text is rich', mang?.extraTextRich?.includes('1') && !mang?.extraTextRich?.includes('{Amount}'), mang?.extraTextRich)
check('power localization', opened.project?.powers?.find((power) => power.className === 'TestPower')?.title === '测试能力', opened.project?.powers)
check('detects relics', opened.project?.relics?.some((relic) => relic.className === 'TestRelic'), opened.project?.relics)
check('relic image from code', opened.project?.relics?.find((relic) => relic.className === 'TestRelic')?.image === 'TestMod/images/relics/TestRelic.png', opened.project?.relics)
check('card image exists', opened.project?.cards?.find((card) => card.className === 'Strike')?.imageExists === true, opened.project?.cards)
check('lists docx and md', (opened.project?.docs ?? []).some((doc) => doc.name === 'DESIGN.docx') && (opened.project?.docs ?? []).some((doc) => doc.name === 'NOTES.md'), opened.project?.docs)

const readDocx = await call({ action: 'read-doc', path: 'DESIGN.docx' })
check('docx is reference-only', readDocx.ok === true && readDocx.unsupported === true && readDocx.format === 'docx', readDocx)
const readMd = await call({ action: 'read-doc', path: 'NOTES.md' })
check('markdown can be absorbed', readMd.ok === true && readMd.text.includes('一条设计说明'), readMd)

const drafts = {
  character: null,
  cards: [
    {
      uid: 'card-1', enabled: true, className: 'PowerStrike', title: '状态打击', description: '',
      cost: 1, type: 'Attack', rarity: 'Ancient', target: 'AnyEnemy', pool: '',
      hasAttack: true, damage: 8, hits: 2, upgradeDamage: 2, hasBlock: false, block: 0,
      draw: 1, upgradeDraw: 1, energy: 3, powers: [{ name: 'Vulnerable', amount: 2, upgrade: 1, target: 'enemy' }],
      keywords: ['Innate'], upgradeKeywordsAdded: ['TestKeywords.Trick'], upgradeKeywordsRemoved: [], costUpgrade: -1,
      dynamicVars: [{ className: 'DraftBoostVar', key: 'Draft-Boost', value: 3, upgrade: 2 }], hoverTips: ['static:Forge', 'custom:TESTMOD-CUSTOM_TIP'],
      portrait: 'TestMod/images/card_portraits/Strike.png', frame: '', starter: false,
    },
    {
      uid: 'card-allies', enabled: true, className: 'TeamBuff', title: '团队增幅', description: '',
      cost: 1, type: 'Skill', rarity: 'Uncommon', target: 'AllAllies', pool: '',
      hasAttack: false, damage: 0, hits: 1, upgradeDamage: 0, hasBlock: true, block: 4, upgradeBlock: 2,
      powers: [{ name: 'Strength', amount: 2, upgrade: 1, target: 'AllAllies' }],
      keywords: [], upgradeKeywordsAdded: [], upgradeKeywordsRemoved: [],
      dynamicVars: [], hoverTips: ['power:Strength'], portrait: '', frame: '', starter: false,
    },
  ],
  relics: [{
    uid: 'relic-1', enabled: true, className: 'HealRelic', title: '治疗遗物', description: '',
    flavor: '', rarity: 'Rare', pool: '', effect: 'heal', value: 6, timing: 'combat-victory', icon: '',
  }, {
    uid: 'relic-2', enabled: true, className: 'EnergyRelic', title: '能量遗物', description: '',
    flavor: '', rarity: 'Common', pool: '', effect: 'energy', value: 2, timing: 'turn-start', icon: '',
    dynamicVars: [{ className: 'DraftBoostVar', key: 'Draft-Boost', value: 2 }],
    hoverTips: ['custom:TESTMOD-CUSTOM_TIP'],
  }],
  powers: [{
    uid: 'power-1', enabled: true, className: 'DraftPower', title: '草稿状态', description: '每回合抽一张牌。',
    smartDescription: '', powerType: 'Buff', stackType: 'Counter', instanceType: 'None', icon: '', bigIcon: '',
  }],
  keywords: [{
    uid: 'keyword-1', enabled: true, className: 'DraftKeywords', fieldName: 'DraftTrick', key: 'Draft-Trick', label: '草稿技巧',
    description: '草稿关键词描述。', position: 'before', locKey: 'TESTMOD-DRAFT_TRICK',
  }, {
    uid: 'keyword-2', enabled: true, className: 'DraftKeywords', fieldName: 'DraftGuard', key: 'Draft-Guard', label: '草稿守护',
    description: '第二个草稿关键词。', position: 'after', locKey: 'TESTMOD-DRAFT_GUARD',
  }],
  variables: [{
    uid: 'var-1', enabled: true, className: 'DraftBoostVar', key: 'Draft-Boost', label: '草稿增幅',
    description: '获得草稿增幅。', value: 3,
  }],
  tips: [{
    uid: 'tip-1', enabled: true, key: 'TESTMOD-CUSTOM_TIP', label: '测试提示', description: '这是一条自定义悬浮提示。',
  }],
  potions: [], events: [], enchantments: [], design: [], settings: { cardFrame: '' },
}
const synced = await call({ action: 'sync', drafts })
check('sync succeeds', synced.ok === true, synced.report)
check('writes power skeleton', (synced.report?.written ?? []).some((file) => file.includes('Powers/DraftPower.cs')), synced.report?.written)
check('writes card and relic', (synced.report?.written ?? []).some((file) => file.includes('Cards/PowerStrike.cs')) && (synced.report?.written ?? []).some((file) => file.includes('Relics/HealRelic.cs')), synced.report?.written)

const card = await fs.readFile(path.join(projectRoot, 'Scripts/ModStudio/Generated/Cards/PowerStrike.cs'), 'utf8')
const hoverTipsCode = await fs.readFile(path.join(projectRoot, 'Scripts/ModStudio/Generated/HoverTips/ModHoverTips.cs'), 'utf8')
check('generates ritsu hover tip enum holder', hoverTipsCode.includes('DynamicEnumValueRegistry<StaticHoverTip>') && hoverTipsCode.includes('RegisterOwned("CUSTOM_TIP")') && !hoverTipsCode.includes('new HoverTip'), hoverTipsCode)
check('card has power var and apply', card.includes('new PowerVar<VulnerablePower>(2)') && card.includes('PowerCmd.Apply<VulnerablePower>'), card)
const teamCard = await fs.readFile(path.join(projectRoot, 'Scripts/ModStudio/Generated/Cards/TeamBuff.cs'), 'utf8')
check('card supports all-allies targeting', teamCard.includes('TargetType.AllAllies') && teamCard.includes('foreach (var ally in CombatState.Allies)'), teamCard)
check('all-allies power effect targets allies', teamCard.includes('PowerCmd.Apply<StrengthPower>(choiceContext, CombatState.Allies'), teamCard)
check('card has multi-hit', card.includes('.WithHitCount(2)'), card)
check('card has draw', card.includes('CardPileCmd.Draw'), card)
check('card has upgrade power', card.includes('DynamicVars["VulnerablePower"].UpgradeValueBy(1)'), card)
check('card has canonical keywords and upgrade keyword', card.includes('CanonicalKeywords => [CardKeyword.Innate]') && card.includes('AddKeyword(TestKeywords.Trick)'), card)
check('card rarity maps to game enum', card.includes('CardRarity.Ancient'), card)
check('card has cost upgrade', card.includes('EnergyCost.UpgradeBy(-1)'), card)
check('card has custom dynamic var and upgrade', card.includes('new DraftBoostVar(3)') && card.includes('DynamicVars["Draft-Boost"].UpgradeValueBy(2)'), card)
check('card generates ExtraHoverTips', card.includes('using MegaCrit.Sts2.Core.HoverTips;') && card.includes('HoverTipFactory.ForEnergy(this)') && card.includes('HoverTipFactory.FromPower<VulnerablePower>()') && card.includes('HoverTipFactory.Static(StaticHoverTip.Forge)'), card)
check('card generates custom hover tip', card.includes('AdditionalHoverTips') && card.includes('HoverTipFactory.Static(ModHoverTips.CustomTip)') && !card.includes('new HoverTip'), card)
check('card imports generated namespaces', card.includes('using TestMod.Scripts.Keywords;') && card.includes('using TestMod.Scripts.DynamicVars;') && card.includes('using TestMod.Scripts.ModStudio.Generated.HoverTips;'), card)
check('writes custom keyword and variable classes', (synced.report?.written ?? []).some((file) => file.includes('Keywords/DraftKeywords.cs')) && (synced.report?.written ?? []).some((file) => file.includes('DynamicVars/DraftBoostVar.cs')), synced.report?.written)
const keywordClass = await fs.readFile(path.join(projectRoot, 'Scripts/ModStudio/Generated/Keywords/DraftKeywords.cs'), 'utf8')
check('keyword class uses custom enum', keywordClass.includes('[CustomEnum("Draft-Trick")]') && keywordClass.includes('AutoKeywordPosition.Before') && keywordClass.includes('[CustomEnum("Draft-Guard")]') && keywordClass.includes('AutoKeywordPosition.After'), keywordClass)
const variableClass = await fs.readFile(path.join(projectRoot, 'Scripts/ModStudio/Generated/DynamicVars/DraftBoostVar.cs'), 'utf8')
check('variable class has key', variableClass.includes('Key = "Draft-Boost"') && variableClass.includes('class DraftBoostVar'), variableClass)
const keywordLoc = JSON.parse(await fs.readFile(path.join(projectRoot, 'TestMod/localization/zhs/card_keywords.json'), 'utf8'))
check('keyword localization written', keywordLoc['TESTMOD-DRAFT_TRICK.title'] === '草稿技巧', keywordLoc)
const tipsLoc = JSON.parse(await fs.readFile(path.join(projectRoot, 'TestMod/localization/zhs/static_hover_tips.json'), 'utf8'))
check('variable localization written', tipsLoc['DRAFT-BOOST.title'] === '草稿增幅', tipsLoc)
check('custom hover tip localization written', tipsLoc['TESTMOD-CUSTOM_TIP.title'] === '测试提示' && tipsLoc['TESTMOD-CUSTOM_TIP.description'] === '这是一条自定义悬浮提示。', tipsLoc)

const relic = await fs.readFile(path.join(projectRoot, 'Scripts/ModStudio/Generated/Relics/HealRelic.cs'), 'utf8')
check('relic has heal and combat hook', relic.includes('new HealVar(6)') && relic.includes('AfterCombatVictory') && relic.includes('CreatureCmd.Heal'), relic)
const energyRelic = await fs.readFile(path.join(projectRoot, 'Scripts/ModStudio/Generated/Relics/EnergyRelic.cs'), 'utf8')
check('relic generates ExtraHoverTips', energyRelic.includes('HoverTipFactory.ForEnergy(this)') && energyRelic.includes('using MegaCrit.Sts2.Core.HoverTips;'), energyRelic)
check('relic generates custom hover tip', energyRelic.includes('AdditionalHoverTips') && energyRelic.includes('HoverTipFactory.Static(ModHoverTips.CustomTip)') && !energyRelic.includes('new HoverTip'), energyRelic)
check('relic canonical vars include custom var', energyRelic.includes('new DraftBoostVar(2)') && energyRelic.includes('using TestMod.Scripts.DynamicVars;'), energyRelic)

const powersLoc = JSON.parse(await fs.readFile(path.join(projectRoot, 'TestMod/localization/zhs/powers.json'), 'utf8'))
check('power localization written', powersLoc['TESTMOD_POWER_DRAFT_POWER.title'] === '草稿状态', powersLoc)
const cardsLoc = JSON.parse(await fs.readFile(path.join(projectRoot, 'TestMod/localization/zhs/cards.json'), 'utf8'))
check('card localization written', cardsLoc['TESTMOD_CARD_POWER_STRIKE.title'] === '状态打击', cardsLoc)

check('manifest records generated files', (synced.manifest?.files ?? []).some((file) => file.includes('Cards/PowerStrike.cs')) && (synced.manifest?.files ?? []).some((file) => file.includes('Powers/DraftPower.cs')), synced.manifest)
const known = await call({ action: 'knowledge', topic: 'card-text' })
check('card text knowledge exists', known.ok === true && known.text.includes('卡牌描述'), known.text?.slice(0, 80))
const descriptionKnowledge = await call({ action: 'knowledge', topic: 'description-text' })
check('description knowledge exists', descriptionKnowledge.ok === true && descriptionKnowledge.text.includes('动态描述'), descriptionKnowledge.text?.slice(0, 80))

const frame = await routes[2].fetch(new Request('http://localhost/api/mod-studio/frame?type=attack'))
check('serves card frame', frame.status === 200 && (frame.headers.get('content-type') || '').startsWith('image/png'), frame.status)
const questFrame = await routes[2].fetch(new Request('http://localhost/api/mod-studio/frame?type=quest'))
check('serves quest card frame natively', questFrame.status === 200 && (questFrame.headers.get('x-frame-source') || '') === 'bundled', questFrame.status)
const defaultIcon = await routes[2].fetch(new Request('http://localhost/api/mod-studio/frame?type=power-default'))
check('serves native default power icon', defaultIcon.status === 200 && (defaultIcon.headers.get('content-type') || '').startsWith('image/png'), defaultIcon.status)
const defaultArt = await routes[2].fetch(new Request('http://localhost/api/mod-studio/frame?type=card-default'))
check('serves native default card art', defaultArt.status === 200 && (defaultArt.headers.get('content-type') || '').startsWith('image/png'), defaultArt.status)

const externalFile = path.join(tempRoot, 'external-design.md')
await fs.writeFile(externalFile, '# 外部设计\n\n这是一份外部设计文档。')
const external = await call({ action: 'read-external-doc', path: externalFile })
check('reads external markdown', external.ok === true && external.text.includes('外部设计'), external)
const externalDocx = path.join(tempRoot, 'external-design.docx')
await fs.writeFile(externalDocx, 'fake')
const externalRef = await call({ action: 'read-external-doc', path: externalDocx })
check('external docx is reference-only', externalRef.ok === true && externalRef.unsupported === true, externalRef)

const plainCard = opened.project?.cards?.find((card) => card.className === 'Strike')
check('card description is plain text', plainCard?.descriptionPlain === '固有。\n造成6点伤害。', plainCard)
check('card upgraded description is resolved', plainCard?.descriptionUpgraded === '固有。\n保留。\n造成9点伤害。', plainCard)
check('card keywords and cost upgrade parsed', plainCard?.keywords?.includes('Innate') && plainCard?.upgradeKeywordsAdded?.includes('Retain') && plainCard?.costUpgrade === -1, plainCard)
check('card rich text is coloured', plainCard?.descriptionRich?.includes('[blue]6[/blue]') && plainCard?.descriptionUpgradedRich?.includes('[gold]保留[/gold]'), plainCard)

globalThis.fetch = async (url) => {
  const request = new URL(url)
  const queries = request.searchParams.getAll('q')
  return { ok: true, json: async () => queries.map((query) => `EN:${query}`) }
}
const translated = await call({ action: 'translate-localization' })
check('translates zhs localization to en', translated.ok === true && translated.translated > 0 && translated.failed === 0, translated)
const enCards = JSON.parse(await fs.readFile(path.join(projectRoot, 'TestMod/localization/en/cards.json'), 'utf8'))
check('writes en localization', typeof enCards['USER_CARD_KEEP.title'] === 'string' && enCards['USER_CARD_KEEP.title'].startsWith('EN:'), enCards)
const translatedAgain = await call({ action: 'translate-localization' })
check('second translation skips existing en keys', translatedAgain.ok === true && translatedAgain.skipped > 0, translatedAgain)

const sourceState = await call({ action: 'source-state' })
check('source area state is configured', sourceState.ok === true && sourceState.state?.hasProject === true && sourceState.state?.root === sourceRoot, sourceState)
const sourceList = await call({ action: 'source-list', path: '' })
check('source area lists the project root', sourceList.ok === true && sourceList.entries?.some((entry) => entry.name === 'project.godot'), sourceList)
const sourceRead = await call({ action: 'source-read', path: 'project.godot' })
check('source area reads a file', sourceRead.ok === true && sourceRead.text?.includes('config_version'), sourceRead)
const sourceSearch = await call({ action: 'source-search', query: 'config_version', glob: 'project.godot' })
check('source area searches files', sourceSearch.ok === true && sourceSearch.results?.length > 0, sourceSearch)
await call({ action: 'source-clear' })
const frameWithoutSource = await routes[2].fetch(new Request('http://localhost/api/mod-studio/frame?type=attack'))
check('bundled frame works without source area', frameWithoutSource.status === 200 && (frameWithoutSource.headers.get('x-frame-source') || '') === 'bundled', frameWithoutSource.status)
const knowledgeWithoutSource = await call({ action: 'knowledge', topic: 'description-text' })
check('bundled knowledge works without source area', knowledgeWithoutSource.ok === true && knowledgeWithoutSource.text.includes('动态描述'), knowledgeWithoutSource.text?.slice(0, 60))
const blocked = await call({ action: 'set-project', root: projectRoot })
check('mod project requires the source area', blocked.ok === false && blocked.error?.code === 'mod-studio/source-required', blocked)
await call({ action: 'source-configure', path: sourceRoot })
const cleared = await call({ action: 'clear-project' })
check('clear-project detaches the project and empties drafts', cleared.ok === true && cleared.project === null && (cleared.drafts?.cards?.length || 0) === 0, cleared)
check('clear-project leaves the project files untouched', await fs.stat(path.join(projectRoot, 'project.godot')).then(() => true).catch(() => false))

await fs.rm(tempRoot, { recursive: true, force: true })
console.log(failed === 0 ? 'ALL PASS' : `${failed} FAILED`)
process.exit(failed === 0 ? 0 : 1)
