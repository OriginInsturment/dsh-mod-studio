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

await fs.mkdir(path.join(projectRoot, 'Scripts', 'Characters'), { recursive: true })
await fs.writeFile(path.join(projectRoot, 'Scripts', 'Characters', 'TestCharacter.cs'), `using MegaCrit.Sts2.Core.Entities.Cards;
using MegaCrit.Sts2.Core.Entities.Relics;
using STS2RitsuLib.Interop.AutoRegistration;
using STS2RitsuLib.Scaffolding.Characters;

namespace TestMod.Scripts.Characters;

[RegisterCharacter]
public sealed class TestCharacter : ModCharacterTemplate<TestCharacterCardPool, SharedRelicPool, SharedPotionPool>
{
    public override IEnumerable<CardModel> StartingDeck => new CardModel[5]
    {
        ModelDb.Card<Strike>(),
        ModelDb.Card<Strike>(),
        ModelDb.Card<Defend>(),
        ModelDb.Card<Defend>(),
        ModelDb.Card<Bash>(),
    };

    public override IReadOnlyList<RelicModel> StartingRelics => new[]
    {
        ModelDb.Relic<TestRelic>(),
        ModelDb.Relic<TestRelic>(),
    };

    private void Unrelated()
    {
        _ = ModelDb.Card<Unrelated>();
    }
}
`)
await fs.writeFile(path.join(projectRoot, 'Scripts', 'Cards', 'ScannedStarter.cs'), `using MegaCrit.Sts2.Core.Entities.Cards;
using STS2RitsuLib.Interop.AutoRegistration;
using STS2RitsuLib.Scaffolding.Content;

namespace TestMod.Scripts.Cards;

[RegisterCharacterStarterCard(typeof(TestCharacter), 2)]
[RegisterCard(typeof(TestCharacterCardPool))]
public sealed class ScannedStarter : ModCardTemplate
{
    public ScannedStarter() : base(1, CardType.Attack, CardRarity.Basic, TargetType.AnyEnemy, true) { }
}
`)
await fs.mkdir(path.join(projectRoot, 'Scripts', 'Events'), { recursive: true })
await fs.writeFile(path.join(projectRoot, 'Scripts', 'Events', 'ScannedEvent.cs'), `using MegaCrit.Sts2.Core.Events;
using STS2RitsuLib.Interop.AutoRegistration;
using STS2RitsuLib.Scaffolding.Content;

namespace TestMod.Scripts.Events;

[RegisterActEvent(typeof(Glory))]
public sealed class ScannedEvent : ModEventTemplate
{
    public override EventAssetProfile AssetProfile => new(
        InitialPortraitPath: "res://TestMod/images/events/scanned.png",
        BackgroundScenePath: "res://TestMod/scenes/events/scanned.tscn"
    );

    protected override IReadOnlyList<EventOption> GenerateInitialOptions() => [
        new EventOption(this, Option_START_GO, InitialOptionKey("GO")),
    ];

    private Task Option_START_GO()
    {
        OpenSECOND();
        return Task.CompletedTask;
    }

    private void OpenSECOND() => SetEventState(
        L10NLookup($"{Id.Entry}.pages.SECOND.description"),
        [
            new EventOption(this, Option_SECOND_END, ModOptionKey("SECOND", "END")),
        ]);

    private Task Option_SECOND_END()
    {
        SetEventFinished(L10NLookup($"{Id.Entry}.pages.SECOND.options.END.description"));
        return Task.CompletedTask;
    }
}
`)

const opened = await call({ action: 'set-project', root: projectRoot })
check('detects powers', opened.project?.powers?.some((power) => power.className === 'TestPower'), opened.project?.powers)
check('cards are grouped by pool', (opened.project?.cards || []).some((card) => card.pool === 'TestCardPool') && (opened.project?.cardPools || []).some((pool) => pool.className === 'TestCardPool'), { cards: opened.project?.cards?.map((card) => [card.className, card.pool]), pools: opened.project?.cardPools })
check('relics are grouped by pool', (opened.project?.relics || []).some((relic) => relic.pool === 'SharedRelicPool') && (opened.project?.relicPools || []).some((pool) => pool.className === 'SharedRelicPool'), { relics: opened.project?.relics?.map((relic) => [relic.className, relic.pool]), pools: opened.project?.relicPools })
check('exposes fixed code categories', ['manager', 'singleton', 'eventManager', 'card', 'relic', 'power'].every((kind) => Object.hasOwn(opened.scan?.counts || {}, kind)) && opened.scan?.counts?.eventManager === 0, opened.scan?.counts)
const characterScan = opened.project?.characters?.[0]
check('scans starter deck counts and ignores unrelated card refs', characterScan?.startingCardCounts?.find((entry) => entry.name === 'Strike')?.count === 2 && characterScan?.startingCardCounts?.find((entry) => entry.name === 'Defend')?.count === 2 && !characterScan?.startingCardCounts?.some((entry) => entry.name === 'Unrelated'), characterScan?.startingCardCounts)
check('scans duplicate starter relics', characterScan?.startingRelicCounts?.find((entry) => entry.name === 'TestRelic')?.count === 2, characterScan?.startingRelicCounts)
const scannedStarter = opened.project?.cards?.find((card) => card.className === 'ScannedStarter')
check('scans starter card attribute and count', scannedStarter?.starter === true && scannedStarter?.starterCount === 2, scannedStarter)
const scannedEvent = opened.project?.events?.find((event) => event.className === 'ScannedEvent')
check('scans event background and stages', scannedEvent?.backgroundImage === 'TestMod/images/events/scanned.png' && scannedEvent?.backgroundScene === 'TestMod/scenes/events/scanned.tscn' && scannedEvent?.stages?.some((stage) => stage.id === 'INITIAL' && stage.options?.some((option) => option.id === 'GO' && option.target === 'SECOND')) && scannedEvent?.stages?.some((stage) => stage.id === 'SECOND' && stage.terminal === true && stage.options.length === 0), scannedEvent)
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
      powers: [{ name: 'Strength', amount: 2, upgrade: 1, target: 'AllAllies' }, { name: 'Strength', amount: 1, upgrade: 0, target: 'AllAllies' }],
      keywords: [], upgradeKeywordsAdded: [], upgradeKeywordsRemoved: [],
      dynamicVars: [], hoverTips: ['power:Strength'], portrait: '', frame: '', starter: false,
    },
    {
      uid: 'card-no-target', enabled: true, className: 'NoTargetStrike', title: '无目标打击', description: '',
      cost: 1, type: 'Attack', rarity: 'Common', target: 'None', pool: '',
      hasAttack: true, damage: 5, hits: 1, upgradeDamage: 0, hasBlock: false, block: 0,
      powers: [], keywords: [], upgradeKeywordsAdded: [], upgradeKeywordsRemoved: [],
      dynamicVars: [], hoverTips: [], portrait: '', frame: '', starter: false,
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
    smartDescription: '每回合抽{Amount}张牌。', remoteDescription: '联机时，每回合抽{Amount}张牌。',
    powerType: 'Buff', stackType: 'Counter', instanceType: 'None', icon: '', bigIcon: '',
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
  potions: [], events: [{
    uid: 'event-1', enabled: true, className: 'TestEvent', title: '测试事件', description: '你发现了一扇门。', act: 'Glory',
    backgroundMode: 'image', backgroundImage: 'TestMod/images/events/test.png', backgroundScene: '', layoutScene: '',
    stages: [
      { id: 'INITIAL', title: '开场', description: '门后传来声音。', backgroundImage: '', backgroundScene: '', options: [
        { id: 'ACCEPT', title: '推门', description: '门后是宝藏。', target: 'REWARD' },
        { id: 'LEAVE', title: '离开', description: '你转身离开。', target: 'END' },
      ] },
      { id: 'REWARD', title: '奖励', description: '你看到了宝藏。', backgroundImage: '', backgroundScene: '', options: [
        { id: 'DONE', title: '拿走', description: '你拿走了宝藏。', target: 'END' },
      ] },
      { id: 'END', title: '结束阶段', description: '事件结束。', backgroundImage: '', backgroundScene: '', terminal: true, options: [] },
    ],
  }], enchantments: [], design: [], settings: { cardFrame: '' },
}
const synced = await call({ action: 'sync', drafts })
check('sync succeeds', synced.ok === true, synced.report)
check('generated cards are included in the project card library', synced.project?.cards?.some((entry) => entry.className === 'PowerStrike' && entry.pool), synced.project?.cards?.find((entry) => entry.className === 'PowerStrike'))
check('writes power skeleton', (synced.report?.written ?? []).some((file) => file.includes('Powers/DraftPower.cs')), synced.report?.written)
check('writes card and relic', (synced.report?.written ?? []).some((file) => file.includes('Cards/PowerStrike.cs')) && (synced.report?.written ?? []).some((file) => file.includes('Relics/HealRelic.cs')), synced.report?.written)

const card = await fs.readFile(path.join(projectRoot, 'Scripts/Cards/PowerStrike.cs'), 'utf8')
const hoverTipsCode = await fs.readFile(path.join(projectRoot, 'Scripts/HoverTips/ModHoverTips.cs'), 'utf8')
check('generates ritsu hover tip enum holder', hoverTipsCode.includes('DynamicEnumValueRegistry<StaticHoverTip>') && hoverTipsCode.includes('RegisterOwned("CUSTOM_TIP")') && !hoverTipsCode.includes('new HoverTip'), hoverTipsCode)
check('card has power var and apply', card.includes('new PowerVar<VulnerablePower>(2)') && card.includes('PowerCmd.Apply<VulnerablePower>'), card)
const eventFile = await fs.readFile(path.join(projectRoot, 'Scripts/Events/TestEvent.cs'), 'utf8')
check('event generates stages and options', eventFile.includes('InitialOptionKey("ACCEPT")') && eventFile.includes('ModOptionKey("REWARD", "DONE")') && eventFile.includes('OpenREWARD();') && eventFile.includes('SetEventFinished(L10NLookup($"{Id.Entry}.pages.END.description"))') && !eventFile.includes('private void OpenEND()'), eventFile)
check('event generates background profile', eventFile.includes('InitialPortraitPath: "res://TestMod/images/events/test.png"') && eventFile.includes('ApplyPagePortrait') && eventFile.includes('_currentPage'), eventFile)
const eventLoc = JSON.parse(await fs.readFile(path.join(projectRoot, 'TestMod/localization/zhs/events.json'), 'utf8'))
check('event localization includes pages and option keys', eventLoc['TESTMOD_EVENT_TEST_EVENT.pages.INITIAL.description'] === '门后传来声音。' && eventLoc['TESTMOD_EVENT_TEST_EVENT.pages.INITIAL.options.ACCEPT'] === '推门' && eventLoc['TESTMOD_EVENT_TEST_EVENT.pages.INITIAL.options.ACCEPT.title'] === '推门' && eventLoc['TESTMOD_EVENT_TEST_EVENT.pages.REWARD.options.DONE.description'] === '你拿走了宝藏。' && eventLoc['TESTMOD_EVENT_TEST_EVENT.pages.END.description'] === '事件结束。' && !Object.keys(eventLoc).some((key) => key.includes('.pages.END.options.')), eventLoc)
const cardLoc = JSON.parse(await fs.readFile(path.join(projectRoot, 'TestMod/localization/zhs/cards.json'), 'utf8'))
check('card localization includes auto description and power keys', cardLoc['TESTMOD_CARD_POWER_STRIKE.title'] === '状态打击' && cardLoc['TESTMOD_CARD_POWER_STRIKE.description'].includes('{VulnerablePower:diff()}') && cardLoc['TESTMOD_CARD_TEAM_BUFF.description'].includes('所有友方单位'), cardLoc)
const relicLoc = JSON.parse(await fs.readFile(path.join(projectRoot, 'TestMod/localization/zhs/relics.json'), 'utf8'))
check('relic localization includes description and omits empty flavor', relicLoc['TESTMOD_RELIC_HEAL_RELIC.title'] === '治疗遗物' && relicLoc['TESTMOD_RELIC_HEAL_RELIC.description'].includes('{Heal}') && !('TESTMOD_RELIC_HEAL_RELIC.flavor' in relicLoc), relicLoc)
const powerLoc = JSON.parse(await fs.readFile(path.join(projectRoot, 'TestMod/localization/zhs/powers.json'), 'utf8'))
check('power localization includes description, smart and remote keys', powerLoc['TESTMOD_POWER_DRAFT_POWER.description'] === '每回合抽一张牌。' && powerLoc['TESTMOD_POWER_DRAFT_POWER.smartDescription'].includes('{Amount}') && powerLoc['TESTMOD_POWER_DRAFT_POWER.remoteDescription'].includes('{Amount}'), powerLoc)
const teamCard = await fs.readFile(path.join(projectRoot, 'Scripts/Cards/TeamBuff.cs'), 'utf8')
check('card supports all-allies targeting', teamCard.includes('TargetType.AllAllies') && teamCard.includes('foreach (var ally in CombatState.Allies)'), teamCard)
check('all-allies power effect targets allies', teamCard.includes('PowerCmd.Apply<StrengthPower>(choiceContext, CombatState.Allies'), teamCard)
check('duplicate status rows are consolidated', (teamCard.match(/new PowerVar<StrengthPower>/g) || []).length === 1 && teamCard.includes('new PowerVar<StrengthPower>(3)'), teamCard)
const noTargetCard = await fs.readFile(path.join(projectRoot, 'Scripts/Cards/NoTargetStrike.cs'), 'utf8')
check('no-target attack does not self-target', noTargetCard.includes('has no creature') && !noTargetCard.includes('Targeting(Owner.Creature)'), noTargetCard)

const withCharacter = {
  ...drafts,
  character: {
    uid: 'char-1', enabled: true, className: 'DraftHero', title: '草稿角色', description: '',
    maxHp: 80, startingGold: 99, gender: 'Neutral', color: '#8d7bff',
    cardPool: '', relicPool: 'SharedRelicPool', potionPool: 'SharedPotionPool',
  },
  cards: [...drafts.cards, {
    uid: 'starter-1', enabled: true, className: 'StarterStrike', title: '起始打击', description: '',
    cost: 1, type: 'Attack', rarity: 'Basic', target: 'AnyEnemy', pool: '',
    hasAttack: true, damage: 6, hits: 1, upgradeDamage: 0, hasBlock: false, block: 0,
    powers: [], keywords: [], upgradeKeywordsAdded: [], upgradeKeywordsRemoved: [],
    dynamicVars: [], hoverTips: [], portrait: '', frame: '', starter: true, starterCount: 2,
  }],
}
const heroSync = await call({ action: 'sync', drafts: withCharacter })
check('character sync generates its card pool', heroSync.ok === true && await fs.stat(path.join(projectRoot, 'Scripts/Characters/DraftHeroCardPool.cs')).then(() => true).catch(() => false), heroSync.report)
check('character sync generates its relic and potion pools', await fs.stat(path.join(projectRoot, 'Scripts/Characters/DraftHeroRelicPool.cs')).then(() => true).catch(() => false) && await fs.stat(path.join(projectRoot, 'Scripts/Characters/DraftHeroPotionPool.cs')).then(() => true).catch(() => false), heroSync.report?.written)
const starterCard = await fs.readFile(path.join(projectRoot, 'Scripts/Cards/StarterStrike.cs'), 'utf8')
check('starter card registers into the character pool', starterCard.includes('[RegisterCard(typeof(DraftHeroCardPool))]') && !starterCard.includes('RegisterCharacterStarterCard'), starterCard)
const heroClass = await fs.readFile(path.join(projectRoot, 'Scripts/Characters/DraftHero.cs'), 'utf8')
check('character carries two starting copies', (heroClass.match(/ModelDb\.Card<StarterStrike>\(\)/g) || []).length === 2, heroClass)
const autoPool = { ...withCharacter, character: { ...withCharacter.character, cardPool: 'DraftHeroCardPool' } }
await call({ action: 'sync', drafts: autoPool })
check('manually entered auto pool name keeps the generated pool', await fs.stat(path.join(projectRoot, 'Scripts/Characters/DraftHeroCardPool.cs')).then(() => true).catch(() => false))
const disabledHero = { ...autoPool, character: { ...autoPool.character, enabled: false } }
await call({ action: 'sync', drafts: disabledHero })
const disabledStarter = await fs.readFile(path.join(projectRoot, 'Scripts/Cards/StarterStrike.cs'), 'utf8')
check('disabled character removes starter references', !disabledStarter.includes('RegisterCharacterStarterCard') && !disabledStarter.includes('DraftHeroCardPool'), disabledStarter)
check('card has multi-hit', card.includes('.WithHitCount(2)'), card)
check('card has draw', card.includes('CardPileCmd.Draw'), card)
check('card has upgrade power', card.includes('DynamicVars["VulnerablePower"].UpgradeValueBy(1)'), card)
check('card has canonical keywords and upgrade keyword', card.includes('CanonicalKeywords => [CardKeyword.Innate]') && card.includes('AddKeyword(TestKeywords.Trick)'), card)
check('card rarity maps to game enum', card.includes('CardRarity.Ancient'), card)
check('card has cost upgrade', card.includes('EnergyCost.UpgradeBy(-1)'), card)
check('card has custom dynamic var and upgrade', card.includes('new DraftBoostVar(3)') && card.includes('DynamicVars["Draft-Boost"].UpgradeValueBy(2)'), card)
check('card generates ExtraHoverTips', card.includes('using MegaCrit.Sts2.Core.HoverTips;') && card.includes('HoverTipFactory.ForEnergy(this)') && card.includes('HoverTipFactory.FromPower<VulnerablePower>()') && card.includes('HoverTipFactory.Static(StaticHoverTip.Forge)'), card)
check('card generates custom hover tip', card.includes('AdditionalHoverTips') && card.includes('HoverTipFactory.Static(ModHoverTips.CustomTip)') && !card.includes('new HoverTip'), card)
check('card imports generated namespaces', card.includes('using TestMod.Scripts.Keywords;') && card.includes('using TestMod.Scripts.DynamicVars;') && card.includes('using TestMod.Scripts.HoverTips;'), card)
check('writes custom keyword and variable classes', (synced.report?.written ?? []).some((file) => file.includes('Keywords/DraftKeywords.cs')) && (synced.report?.written ?? []).some((file) => file.includes('DynamicVars/DraftBoostVar.cs')), synced.report?.written)
const keywordClass = await fs.readFile(path.join(projectRoot, 'Scripts/Keywords/DraftKeywords.cs'), 'utf8')
check('keyword class registers owned keywords', keywordClass.includes('ModKeywordRegistry.For("TestMod")') && keywordClass.includes('RegisterCardKeywordOwnedByLocNamespace(') && keywordClass.includes('"Draft-Trick"') && keywordClass.includes('ModKeywordCardDescriptionPlacement.BeforeCardDescription') && keywordClass.includes('"Draft-Guard"') && keywordClass.includes('ModKeywordCardDescriptionPlacement.AfterCardDescription'), keywordClass)
check('ritsu keyword class never imports BaseLib', !keywordClass.includes('BaseLib'), keywordClass)
const variableClass = await fs.readFile(path.join(projectRoot, 'Scripts/DynamicVars/DraftBoostVar.cs'), 'utf8')
check('variable class has key', variableClass.includes('Key = "Draft-Boost"') && variableClass.includes('class DraftBoostVar'), variableClass)
const keywordLoc = JSON.parse(await fs.readFile(path.join(projectRoot, 'TestMod/localization/zhs/card_keywords.json'), 'utf8'))
check('keyword localization written', keywordLoc['TESTMOD-DRAFT_TRICK.title'] === '草稿技巧', keywordLoc)
const tipsLoc = JSON.parse(await fs.readFile(path.join(projectRoot, 'TestMod/localization/zhs/static_hover_tips.json'), 'utf8'))
check('variable localization written', tipsLoc['DRAFT-BOOST.title'] === '草稿增幅', tipsLoc)
check('custom hover tip localization written', tipsLoc['TESTMOD-CUSTOM_TIP.title'] === '测试提示' && tipsLoc['TESTMOD-CUSTOM_TIP.description'] === '这是一条自定义悬浮提示。', tipsLoc)

const relic = await fs.readFile(path.join(projectRoot, 'Scripts/Relics/HealRelic.cs'), 'utf8')
check('relic has heal and combat hook', relic.includes('new HealVar(6)') && relic.includes('AfterCombatVictory') && relic.includes('CreatureCmd.Heal'), relic)
const energyRelic = await fs.readFile(path.join(projectRoot, 'Scripts/Relics/EnergyRelic.cs'), 'utf8')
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





