import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { previewGeneration } from '../index.js'

// Contract check: render every content kind the studio can generate and compile
// the result against the real sts2 + RitsuLib assemblies. Text assertions cannot
// catch an overload that changed signature, a member that stayed abstract, or an
// attribute that only applies to classes; a build can.
//
//   MOD_STUDIO_STS2_DATA=<game data_sts2_windows_x86_64>
//   MOD_STUDIO_RITSU=<.../content/2868840/<id>>
//   node tools/mod-studio.gen-compile.mjs
//
// Both paths are required; without them the check reports SKIP instead of failing
// so the regular suites stay portable.
const execFileAsync = promisify(execFile)
const sts2Data = process.env.MOD_STUDIO_STS2_DATA
const ritsuRoot = process.env.MOD_STUDIO_RITSU

if (!sts2Data || !ritsuRoot) {
  console.log('SKIP generation compile: set MOD_STUDIO_STS2_DATA and MOD_STUDIO_RITSU')
  process.exit(0)
}

const compat = fs.readdirSync(path.join(ritsuRoot, 'compat'), { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort((left, right) => right.localeCompare(left, undefined, { numeric: true }))
if (compat.length === 0) throw new Error(`no compat folders under ${ritsuRoot}`)
const ritsuDir = path.join(ritsuRoot, 'compat', compat[0])

const project = {
  library: 'ritsu', namespace: 'GenCheck', modId: 'GenCheck', root: null,
  cardBase: null, relicBase: null, powerBase: null, cardPool: null, relicPool: null, potionPool: null,
  characterClass: 'TestHero',
}
const starter = (uid, className, extra) => ({
  uid, enabled: true, className, title: className, type: 'Attack', rarity: 'Basic', target: 'AnyEnemy',
  cost: 1, hasAttack: true, damage: 6, hits: 1, upgradeDamage: 3, hasBlock: false, block: 0, upgradeBlock: 0,
  starter: true, starterCount: 4, starterFor: 'TestHero', pool: '', ...extra,
})
const drafts = {
  version: 2,
  character: {
    uid: 'c1', enabled: true, className: 'TestHero', title: '测试英雄', description: '描述', maxHp: 80,
    startingGold: 99, gender: 'Neutral', color: '#8d7bff', cardPool: '', relicPool: '', potionPool: '',
  },
  cards: [
    starter('card1', 'HeroStrike', { keywords: ['Exhaust'] }),
    starter('card2', 'HeroDefend', {
      type: 'Skill', rarity: 'Basic', target: 'Self', hasAttack: false, damage: 0,
      hasBlock: true, block: 5,
    }),
    starter('card3', 'BigAttack', {
      rarity: 'Rare', target: 'AllEnemies', cost: 2, damage: 8, hits: 2, starter: false,
      semanticEffects: [
        { action: 'damage', target: 'AllEnemies', amountRef: 'damage', times: 2 },
        { action: 'block', target: 'Self', amount: 5 },
        { action: 'power', target: 'AnyEnemy', power: 'VulnerablePower', amount: 2 },
        { action: 'draw', amount: 1 },
      ],
    }),
  ],
  relics: [{
    uid: 'r1', enabled: true, className: 'HeroRelic', title: '遗物', description: '每回合抽一张', flavor: '',
    rarity: 'Common', pool: '', timing: 'turn-start', semanticEffects: [{ action: 'draw', amount: 1 }],
  }],
  powers: [{
    uid: 'p1', enabled: true, className: 'HeroPower', title: '能力', description: '造成伤害',
    amount: 1, icon: '', semanticEffects: [{ action: 'damage', target: 'AnyEnemy', amount: 3 }],
  }],
  potions: [{
    uid: 'po1', enabled: true, className: 'HeroPotion', title: '药水', rarity: 'Common', usage: 'CombatOnly',
    target: 'AnyEnemy', cards: 0, energy: 0, heal: 0, icon: '', outline: '', pool: '',
    semanticEffects: [{ action: 'damage', target: 'AnyEnemy', amount: 10 }],
  }],
  events: [{
    uid: 'e1', enabled: true, className: 'HeroEvent', title: '事件', description: '故事', act: 'Glory',
    backgroundMode: 'image', backgroundImage: '', backgroundScene: '', layoutScene: '',
    stages: [
      { uid: 's1', id: 'INITIAL', title: '开场', description: '开场', backgroundImage: '', backgroundScene: '', terminal: false,
        options: [{ uid: 'o1', id: 'GO', title: '继续', description: '继续', target: 'END' }] },
      { uid: 's2', id: 'END', title: '结束', description: '结束', backgroundImage: '', backgroundScene: '', terminal: true, options: [] },
    ],
  }],
  enchantments: [{ uid: 'en1', enabled: true, className: 'HeroEnchant', title: '附魔', description: '附魔描述', extraText: '', icon: '', showAmount: true }],
  keywords: [{
    uid: 'k1', enabled: true, className: 'HeroKeywords', fieldName: 'HeroTrick', key: 'HERO-TRICK',
    label: '技巧', description: '技巧描述', position: 'before', locKey: 'GENCHECK-HERO_TRICK',
  }],
  variables: [{ uid: 'v1', enabled: true, className: 'HeroBoostVar', key: 'Hero-Boost', label: '增幅', description: '增幅描述', value: 3 }],
  tips: [{ uid: 't1', enabled: true, key: 'GENCHECK-CUSTOM_TIP', label: '提示', description: '提示描述' }],
  design: [],
  settings: { cardFrame: '', relicFrame: '' },
}

const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'mod-studio-gen-'))
try {
  const preview = previewGeneration(project, drafts, { items: [], counts: {} }, { includeContent: true })
  for (const file of preview.files) {
    const target = path.join(workspace, file.path)
    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.writeFileSync(target, file.content)
  }
  const reference = (name, hint) => `    <Reference Include="${name}"><HintPath>${hint}</HintPath><Private>false</Private></Reference>`
  const csproj = `<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup>
    <TargetFramework>net9.0</TargetFramework>
    <ImplicitUsings>true</ImplicitUsings>
    <Nullable>enable</Nullable>
    <LangVersion>13.0</LangVersion>
    <RootNamespace>GenCheck</RootNamespace>
    <AssemblyName>GenCheck</AssemblyName>
  </PropertyGroup>
  <ItemGroup>
${[
  reference('sts2', path.join(sts2Data, 'sts2.dll')),
  reference('0Harmony', path.join(sts2Data, '0Harmony.dll')),
  reference('GodotSharp', path.join(sts2Data, 'GodotSharp.dll')),
  reference('STS2-RitsuLib', path.join(ritsuDir, 'STS2-RitsuLib.dll')),
  reference('STS2-RitsuLib.Runtime', path.join(ritsuDir, 'STS2-RitsuLib.Runtime.dll')),
  reference('STS2-RitsuLib.Shared', path.join(ritsuRoot, 'shared', 'STS2-RitsuLib.Shared.dll')),
  reference('STS2-RitsuLib.Ui', path.join(ritsuRoot, 'shared', 'STS2-RitsuLib.Ui.dll')),
  reference('STS2-RitsuLib.Settings', path.join(ritsuRoot, 'shared', 'STS2-RitsuLib.Settings.dll')),
].join('\n')}
  </ItemGroup>
</Project>
`
  fs.writeFileSync(path.join(workspace, 'GenCheck.csproj'), csproj)
  console.log(`generated ${preview.files.length} files; building against RitsuLib ${compat[0]}`)
  try {
    await execFileAsync('dotnet', ['build', '-v', 'q', '--nologo'], { cwd: workspace, windowsHide: true })
  } catch (error) {
    console.error(error.stdout || error.message)
    console.error('FAIL: generated code does not compile')
    process.exitCode = 1
    process.exit()
  }
  console.log('PASS: every generated content kind compiles')
} finally {
  fs.rmSync(workspace, { recursive: true, force: true })
}

