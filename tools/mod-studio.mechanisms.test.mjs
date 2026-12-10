import path from 'node:path'
import os from 'node:os'
import fs from 'node:fs/promises'
import { pathToFileURL } from 'node:url'

// Mechanism documents and card deletion share the same host store: a mechanism
// skeleton is a plain project file, while card deletion must keep the drafts,
// the generated code and the studio ownership manifest consistent.
const workspace = path.resolve('.')
const fixture = path.join(workspace, '.fixtures', 'mod-project')
const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'mod-studio-mechanisms-'))
process.env.DSH_HOME = path.join(tempRoot, 'dsh-home')
const projectRoot = path.join(tempRoot, 'TestMod')
await fs.cp(fixture, projectRoot, { recursive: true })
const sourceRoot = path.join(tempRoot, 'GameSource')
await fs.mkdir(sourceRoot, { recursive: true })
await fs.writeFile(path.join(sourceRoot, 'project.godot'), 'config_version=5\n')
await fs.mkdir(process.env.DSH_HOME, { recursive: true })
await fs.writeFile(path.join(process.env.DSH_HOME, 'source-area.json'), JSON.stringify({ version: 1, sourcePath: sourceRoot }))

const design = await import(pathToFileURL(path.join(workspace, 'design.js')).href)
const { decodeText } = await import(pathToFileURL(path.join(workspace, 'docx.js')).href)
const { createStore } = await import(pathToFileURL(path.join(workspace, 'index.js')).href)

let failed = 0
const check = (name, condition, detail) => {
  if (condition) console.log(`PASS ${name}`)
  else {
    failed += 1
    console.log(`FAIL ${name}${detail === undefined ? '' : ' :: ' + JSON.stringify(detail).slice(0, 900)}`)
  }
}
const exists = async (relative) => !!(await fs.stat(path.join(projectRoot, relative)).catch(() => null))

check('GBK text decodes', decodeText(Buffer.from([0xd6, 0xd0, 0xce, 0xc4])) === '中文')
check('UTF-8 text decodes', decodeText(Buffer.from('机制', 'utf8')) === '机制')

const mechanismDocument = `# 光环系统

光环是持续效果，挂在目标身上，按回合结算。

## AuraState

\`\`\`csharp
public sealed class AuraState
{
    public int Stacks;
    public bool Expired => Stacks <= 0;
    public static bool Apply(AuraTarget target, int amount)
    {
        return true;
    }
}
\`\`\`

## 结算流程

1. 每回合开始结算光环层数。
2. 层数为 0 时从目标身上摘除。

\`\`\`text
FUNCTION TickAuras(target):
  IF target has no aura THEN RETURN
\`\`\`
`
const parsed = design.parseMechanisms(mechanismDocument, { title: '光环' })
check('mechanism sections parsed', parsed.mechanisms.length >= 2, parsed.stats)
const aura = parsed.mechanisms.find((entry) => entry.name === 'AuraState')
check('mechanism symbols parsed', !!aura && aura.symbols.types.some((type) => type.name === 'AuraState') && aura.symbols.methods.some((method) => method.name === 'Apply'), aura?.symbols)
check('mechanism steps parsed', parsed.mechanisms.some((entry) => entry.steps.length >= 2))
check('mechanism excerpt starts at heading', parsed.mechanisms.every((entry) => entry.excerpt.length > 0 && entry.excerpt.includes(entry.name)))
const skeleton = design.generateMechanismSkeleton(aura, { namespace: 'TestMod.Mechanisms' })
check('skeleton compiles shape', skeleton.content.includes('namespace TestMod.Mechanisms;') && skeleton.content.includes('public sealed class AuraState') && skeleton.content.includes('NotImplementedException'))
check('skeleton keeps design signature comment', skeleton.content.includes('Apply(AuraTarget target, int amount)'))

const store = createStore()
await store.load()
await store.setProject(projectRoot)
const cardDesign = `# 灰烬计划

## 卡牌

### EmberWard
- 类名：EmberWard
- 类型：技能
- 稀有度：普通
- 费用：1
- 目标：自身
- 效果：获得 8 点格挡。

### EmberBolt
- 类名：EmberBolt
- 类型：攻击
- 稀有度：普通
- 费用：1
- 目标：单个敌人
- 效果：造成 6 点伤害。
`
const candidates = design.parseDesignText(cardDesign).candidates
check('card candidates parsed', candidates.length === 2, candidates.map((entry) => entry.className))
await store.importDesign(candidates)
let report = await store.sync()
check('sync wrote cards', await exists('Scripts/Cards/EmberWard.cs') && await exists('Scripts/Cards/EmberBolt.cs'), report)

// code only: the preset stays and a later sync regenerates the file
let result = await store.deleteCard({ className: 'EmberWard', preset: false, code: true })
check('delete code only', !(await exists('Scripts/Cards/EmberWard.cs')) && store.snapshot().drafts.cards.some((card) => card.className === 'EmberWard'), result.removed)
report = await store.sync()
check('sync regenerates deleted code', await exists('Scripts/Cards/EmberWard.cs'))

// preset only: the code stays and the next sync must not retire it
result = await store.deleteCard({ className: 'EmberWard', preset: true, code: false })
check('delete preset only', !store.snapshot().drafts.cards.some((card) => card.className === 'EmberWard') && await exists('Scripts/Cards/EmberWard.cs'), result.removed)
report = await store.sync()
check('sync keeps released code', await exists('Scripts/Cards/EmberWard.cs'), report.removed)

// both: preset, code and the localization keys are retired together
result = await store.deleteCard({ className: 'EmberBolt', preset: true, code: true })
const localization = JSON.parse(await fs.readFile(path.join(projectRoot, 'TestMod', 'localization', 'zhs', 'cards.json'), 'utf8'))
check('delete preset and code', !store.snapshot().drafts.cards.some((card) => card.className === 'EmberBolt') && !(await exists('Scripts/Cards/EmberBolt.cs')), result.removed)
check('delete retires localization', !Object.keys(localization).some((key) => key.includes('EMBERBOLT')), Object.keys(localization))

// mechanism skeleton is written through the host, new files only
const plan = await store.mechanismPlan({ mechanism: aura, className: 'AuraState', namespace: 'TestMod.Mechanisms', directory: 'Scripts/Mechanisms' })
check('mechanism plan is a new file', plan.exists === false && plan.path === 'Scripts/Mechanisms/AuraState.cs', plan)
const written = await store.writeMechanism({ mechanism: aura, className: 'AuraState', namespace: 'TestMod.Mechanisms', directory: 'Scripts/Mechanisms', confirm: true })
check('mechanism skeleton written', await exists(written.path))
let overwrite = null
try {
  await store.writeMechanism({ mechanism: aura, className: 'AuraState', namespace: 'TestMod.Mechanisms', directory: 'Scripts/Mechanisms', confirm: true })
} catch (error) { overwrite = error }
check('mechanism skeleton never overwrites', !!overwrite, overwrite?.message)

const external = await store.parseMechanismDesign({ text: mechanismDocument, title: '外部的光环设计' })
check('parseMechanismDesign returns candidates', external.mechanisms.length === parsed.mechanisms.length, external.stats)

// Concept reference: a code/pseudocode document outside the project becomes a
// readable parsed brief, and its source text is fetched on demand (not as JSON).
const conceptFile = path.join(tempRoot, '外部概念设计.cs')
await fs.writeFile(conceptFile, mechanismDocument, 'utf8')
const savedConcept = await store.saveConcept({ path: conceptFile, external: true, title: '外部光环概念' })
check('external concept saved', savedConcept?.title === '外部光环概念' && savedConcept.external === true && savedConcept.textLength > 0)
check('external concept brief is readable', /光环/.test(savedConcept?.brief?.philosophy?.summary || '') || savedConcept?.brief?.vocabulary?.samples?.length > 0, savedConcept?.brief?.philosophy)
const conceptText = await store.conceptText()
check('concept text is readable on demand', conceptText?.text.includes('AuraState') && conceptText.text.includes('FUNCTION TickAuras'), conceptText?.textLength)

console.log(failed ? `\n${failed} FAILED` : '\nALL PASS')
process.exitCode = failed ? 1 : 0
