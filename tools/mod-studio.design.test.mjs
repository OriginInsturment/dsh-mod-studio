import path from 'node:path'
import os from 'node:os'
import fs from 'node:fs/promises'
import { pathToFileURL } from 'node:url'

const workspace = path.resolve('.')
const fixture = path.join(workspace, '.fixtures', 'mod-project')
const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'mod-studio-design-'))
process.env.DSH_HOME = path.join(tempRoot, 'dsh-home')
const projectRoot = path.join(tempRoot, 'TestMod')
await fs.cp(fixture, projectRoot, { recursive: true })
const sourceRoot = path.join(tempRoot, 'GameSource')
await fs.mkdir(sourceRoot, { recursive: true })
await fs.writeFile(path.join(sourceRoot, 'project.godot'), 'config_version=5\n')
await fs.mkdir(process.env.DSH_HOME, { recursive: true })
await fs.writeFile(path.join(process.env.DSH_HOME, 'source-area.json'), JSON.stringify({ version: 1, sourcePath: sourceRoot }))

const { apply, parseDesignText, applyDesignCandidates, emptyDrafts, previewGeneration } = await import(pathToFileURL(path.resolve('index.js')).href)

let failed = 0
const check = (name, condition, detail) => {
  if (condition) console.log(`PASS ${name}`)
  else {
    failed += 1
    console.log(`FAIL ${name}${detail === undefined ? '' : ' :: ' + JSON.stringify(detail).slice(0, 900)}`)
  }
}

const design = `# 灰烬计划

## 卡牌

### EmberWard
- 类名：EmberWard
- 类型：技能
- 稀有度：普通
- 费用：1
- 目标：自身
- 效果：获得 8 点格挡。回复 4 点生命。最大生命 +2。
- 升级：格挡 +3，回复 +2

### 烈焰斩
- 类型：攻击
- 稀有度：普通
- 费用：1
- 目标：所有敌人
- 效果：对所有敌人造成 6 点伤害，施加 2 层易伤。
- 升级：伤害 +3，费用 -1
- 关键词：消耗

### 抽牌术
| 字段 | 值 |
| --- | --- |
| 类名 | DrawSpark |
| 类型 | 技能 |
| 费用 | 0 |
| 稀有度 | 常见 |
| 目标 | 自身 |
| 效果 | 抽 2 张牌，获得 1 点能量。 |

## 遗物
### 火种
- 类名：EmberSeed
- 稀有度：普通
- 效果：每回合开始时获得 1 点能量，失去 2 点生命。
- 风味：余烬不灭。

## 药水
### 灰烬药剂
- 类名：AshTonic
- 稀有度：普通
- 效果：抽 1 张牌，回复 3 点生命。

## 状态
### 燃烧意志
- 类名：BurningWill
- 状态类型：增益
- 叠层方式：计数
- 描述：每回合开始时获得 1 点力量。
`

const parsed = parseDesignText(design, { path: 'DESIGN.md' })
check('parser groups all requested kinds', parsed.stats.cards === 3 && parsed.stats.relics === 1 && parsed.stats.potions === 1 && parsed.stats.powers === 1, parsed.stats)
const ember = parsed.candidates.find((candidate) => candidate.name === 'EmberWard')
check('card block is structured', ember?.preset.block === 8 && ember?.preset.hasBlock === true, ember?.preset)
check('card advanced effects are semantic', ember?.preset.semanticEffects?.some((effect) => effect.action === 'heal' && effect.amount === 4) && ember?.preset.semanticEffects?.some((effect) => effect.action === 'maxhp' && effect.amount === 2), ember?.preset.semanticEffects)
check('card upgrades are deltas', ember?.preset.upgradeBlock === 3, ember?.preset)
const flame = parsed.candidates.find((candidate) => candidate.name === '烈焰斩')
check('table/list card target and powers parsed', flame?.preset.target === 'AllEnemies' && flame?.preset.damage === 6 && flame?.preset.powers?.[0]?.name === 'Vulnerable' && flame?.preset.powers?.[0]?.amount === 2, flame?.preset)
check('card upgrade keywords are parsed', flame?.preset.upgradeKeywordsRemoved?.includes('Exhaust') || flame?.preset.keywords?.includes('Exhaust'), flame?.preset)
check('Chinese name gets a visible placeholder warning', flame?.warnings.some((warning) => warning.includes('Card')), flame?.warnings)
const draw = parsed.candidates.find((candidate) => candidate.name === '抽牌术')
check('key/value table card parsed', draw?.preset.className === 'DrawSpark' && draw?.preset.draw === 2 && draw?.preset.energy === 1, draw?.preset)
const relic = parsed.candidates.find((candidate) => candidate.name === '火种')
check('relic core effect and extra effect split', relic?.preset.effect === 'energy' && relic?.preset.value === 1 && relic?.preset.semanticEffects?.some((effect) => effect.action === 'losehp'), relic?.preset)
const potion = parsed.candidates.find((candidate) => candidate.name === '灰烬药剂')
check('potion effects parsed', potion?.preset.cards === 1 && potion?.preset.heal === 3, potion?.preset)
const power = parsed.candidates.find((candidate) => candidate.name === '燃烧意志')
check('power type/stack parsed', power?.preset.powerType === 'Buff' && power?.preset.stackType === 'Counter', power?.preset)

const imported = applyDesignCandidates(emptyDrafts(), parsed.candidates, {})
check('import merges cards/relic/potion/power', imported.drafts.cards.length === 3 && imported.drafts.relics.length === 1 && imported.drafts.potions.length === 1 && imported.drafts.powers.length === 1, imported)
check('import generates unique classes', new Set(imported.drafts.cards.map((card) => card.className)).size === 3, imported.drafts.cards.map((card) => card.className))
const duplicate = applyDesignCandidates(imported.drafts, parsed.candidates, {})
check('re-import avoids class collisions', duplicate.imported.length === 0 && duplicate.drafts.cards.length === 3, duplicate.imported)

const preview = previewGeneration({
  root: projectRoot, namespace: 'TestMod.Scripts', modId: 'TestMod', library: 'ritsu',
  cardBase: 'ModCardModel', relicBase: 'ModRelicTemplate', powerBase: 'ModPowerTemplate',
  cardPool: 'TestCardPool', relicPool: 'SharedRelicPool', potionPool: 'SharedPotionPool',
  powerNamespaces: {}, hoverTipFields: new Map(), sourceArea: sourceRoot,
}, imported.drafts, { items: [] }, { includeContent: true })
const emberFile = preview.files.find((file) => file.path.includes('EmberWard.cs'))
check('preview includes card code', Boolean(emberFile?.content?.includes('CreatureCmd.Heal') && emberFile.content.includes('GainMaxHp')), emberFile?.content?.slice(0, 700))
check('preview includes diagnostics', Array.isArray(preview.diagnostics), preview.diagnostics)

const routes = []
const tools = []
const scoped = {
  effect: (fn) => { fn(); return () => {} },
  connection: { fetch: { register: (route) => { routes.push(route); return () => {} } } },
  tools: { register: (definition) => { tools.push(definition); return () => {} } },
  systemPrompt: { context: () => () => {} },
}
apply({ effect: (fn) => { fn(); return () => {} }, inject: (_deps, callback) => callback(scoped) })
const call = async (body) => {
  const response = await routes[0].fetch(new Request('http://localhost/api/mod-studio', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  }))
  return await response.json()
}

const opened = await call({ action: 'set-project', root: projectRoot })
check('test project opens', opened.ok === true, opened)
const parsedApi = await call({ action: 'parse-design', text: design, kinds: ['cards', 'relics'] })
check('parse-design API filters kinds', parsedApi.ok === true && parsedApi.candidates.every((candidate) => ['cards', 'relics'].includes(candidate.kind)), parsedApi)
const importApi = await call({ action: 'import-presets', candidates: parsedApi.candidates })
check('import-presets API saves drafts', importApi.ok === true && importApi.drafts.cards.length === 3 && importApi.drafts.relics.length === 1, importApi.drafts)
const previewApi = await call({ action: 'preview-generation', includeContent: false })
check('preview-generation API returns files and diagnostics', previewApi.ok === true && previewApi.totalGenerated > 0 && Array.isArray(previewApi.diagnostics), previewApi)
const syncApi = await call({ action: 'sync' })
check('sync writes semantic card code', syncApi.ok === true && syncApi.report.written.some((file) => file.includes('EmberWard.cs')), syncApi.report)
const cardSource = await fs.readFile(path.join(projectRoot, 'Scripts/ModStudio/Generated/Cards/EmberWard.cs'), 'utf8')
check('generated card contains heal and max hp commands', cardSource.includes('CreatureCmd.Heal') && cardSource.includes('CreatureCmd.GainMaxHp') && cardSource.includes('HealVar'), cardSource.slice(0, 1000))

const tool = tools.find((definition) => definition.name === 'mod_studio')
check('mod_studio tool registers', Boolean(tool), tools.map((definition) => definition.name))
const toolStatus = await tool.execute({ action: 'status' })
check('tool status returns project', toolStatus.action === 'status' && toolStatus.data.project.modId === 'TestMod', toolStatus)
const toolParse = await tool.execute({ action: 'parse', text: design, kinds: ['cards'] })
check('tool parse returns candidates', toolParse.action === 'parse' && toolParse.data.candidates.length === 3, toolParse)
const toolPreview = await tool.execute({ action: 'sync', write: false })
check('tool sync defaults to dry-run', toolPreview.action === 'sync' && toolPreview.data.dryRun === true && toolPreview.data.preview.totalGenerated > 0, toolPreview)

await fs.rm(tempRoot, { recursive: true, force: true })
console.log(failed === 0 ? 'ALL PASS' : `${failed} FAILED`)
process.exit(failed === 0 ? 0 : 1)
