import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { pathToFileURL } from 'node:url'

const run = promisify(execFile)
const workspace = path.resolve('.')
const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'mod-studio-concept-'))
process.env.DSH_HOME = path.join(temp, 'home')
const root = path.join(temp, 'TestMod')
const second = path.join(temp, 'SecondMod')
const source = path.join(temp, 'GameSource')
await fs.cp(path.join(workspace, '.fixtures', 'mod-project'), root, { recursive: true })
await fs.cp(path.join(workspace, '.fixtures', 'mod-project'), second, { recursive: true })
await fs.mkdir(source)
await fs.writeFile(path.join(source, 'project.godot'), 'config_version=5\n')
await fs.mkdir(process.env.DSH_HOME)
await fs.writeFile(path.join(process.env.DSH_HOME, 'source-area.json'), JSON.stringify({ version: 1, sourcePath: source }))

function zip(entries) {
  const chunks = []
  const central = []
  let offset = 0
  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8')
    const compressed = zlib.deflateRawSync(entry.data)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(0x800, 6)
    local.writeUInt16LE(8, 8)
    local.writeUInt32LE(compressed.length, 18)
    local.writeUInt32LE(entry.data.length, 22)
    local.writeUInt16LE(name.length, 26)
    chunks.push(local, name, compressed)
    const directory = Buffer.alloc(46)
    directory.writeUInt32LE(0x02014b50, 0)
    directory.writeUInt16LE(20, 4)
    directory.writeUInt16LE(20, 6)
    directory.writeUInt16LE(0x800, 8)
    directory.writeUInt16LE(8, 10)
    directory.writeUInt32LE(compressed.length, 20)
    directory.writeUInt32LE(entry.data.length, 24)
    directory.writeUInt16LE(name.length, 28)
    directory.writeUInt32LE(offset, 42)
    central.push(Buffer.concat([directory, name]))
    offset += local.length + name.length + compressed.length
  }
  const directory = Buffer.concat(central)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(entries.length, 8)
  eocd.writeUInt16LE(entries.length, 10)
  eocd.writeUInt32LE(directory.length, 12)
  eocd.writeUInt32LE(offset, 16)
  return Buffer.concat([...chunks, directory, eocd])
}

function docx(paragraphs) {
  const body = paragraphs.map((text) => `<w:p><w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`).join('')
  return zip([
    {
      name: '[Content_Types].xml',
      data: Buffer.from('<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'),
    },
    {
      name: 'word/document.xml',
      data: Buffer.from(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}</w:body></w:document>`),
    },
  ])
}

const conceptDoc = path.join(temp, '夜暗.docx')
await fs.writeFile(conceptDoc, docx([
  '夜暗',
  '特殊附属法力：魔力、神力、灵力',
  '第一体系机制：术式组合',
  '耗力：消耗1点当前法力，法力不足无法使用卡牌',
  '维持：回合结束时消耗法力来保持生效',
  '每个回合开始后可切换一次当前法力类型',
  '优先适配Ritsulib的次要资源注册机制',
  '先做术式体系',
  '在Ritsulib中，Power允许多角标，可以尝试引入强度与层数的机制',
]))

const { apply, parseConceptDesign, conceptReferenceMarkdown } = await import(pathToFileURL(path.join(workspace, 'index.js')).href)
const { extractDocxText } = await import(pathToFileURL(path.join(workspace, 'docx.js')).href)

let failed = 0
const check = (name, condition, detail) => {
  if (condition) console.log(`PASS ${name}`)
  else {
    failed += 1
    console.log(`FAIL ${name}${detail === undefined ? '' : ' :: ' + JSON.stringify(detail).slice(0, 800)}`)
  }
}

// DOCX body extraction keeps paragraphs, tabs and escaped characters.
const extraction = extractDocxText(await fs.readFile(conceptDoc))
check('docx extracts paragraphs', extraction.includes('夜暗') && extraction.includes('耗力：消耗1点当前法力'), extraction)
check('docx decodes entities and tabs', extractDocxText(docx(['A &amp; B', 'C\tD'])).startsWith('A & B'), extractDocxText(docx(['A &amp; B'])))

// Explicit philosophy sections win over structural inference.
const explicit = parseConceptDesign(`# 雾港
## 设计理念
资源是节奏，不是数字。
## 设计原则
- 低门槛：每张牌只做一件事。
- 高上限：组合顺序决定收益。
## 非目标
- 不做随机掉落。
## 第一体系机制：潮汐
## 词条
涨潮：每回合开始时法力上限+1。
`)
check('explicit philosophy is stated', explicit.philosophy.mode === 'stated', explicit.philosophy)
check('explicit summary and non-goals kept', explicit.philosophy.summary.includes('资源是节奏') && explicit.philosophy.nonGoals.some((goal) => goal.includes('不做随机掉落')), explicit.philosophy)
check('explicit principles keep statements', explicit.philosophy.principles.some((entry) => entry.name === '低门槛' && entry.statement.includes('只做一件事')), explicit.philosophy.principles)

// Structural inference marks every statement as derived and never binds.
const derived = parseConceptDesign(`夜暗
特殊附属法力：魔力、神力、灵力
第一体系机制：术式组合
耗力：消耗1点当前法力，法力不足无法使用卡牌
维持：回合结束时消耗法力来保持生效
每个回合开始后可切换一次当前法力类型
优先适配Ritsulib的次要资源注册机制
先做术式体系
第二体系机制：铸器&武器大师
基础-构造：消耗当前法力构造基础器具，法力不足时无法构造
在Ritsulib中，Power允许多角标，可以尝试引入强度与层数的机制
`)
check('derived concept finds both systems', derived.systems.length === 2 && derived.systems[0].name === '术式组合' && derived.systems[1].name === '铸器&武器大师', derived.systems)
check('derived concept keeps resources', derived.resources.map((entry) => entry.name).join(',') === '魔力,神力,灵力', derived.resources)
check('derived pillars carry evidence lines', derived.philosophy.pillars.every((pillar) => pillar.basis === 'derived' && pillar.evidence.length > 0), derived.philosophy.pillars)
check('derived concept is advisory', derived.guidance.authority === 'advisory' && derived.guidance.binding === false && derived.guidance.mutable === true, derived.guidance)
check('derived concept lists open directions', derived.openQuestions.some((entry) => entry.includes('可以尝试')), derived.openQuestions)
const markdown = conceptReferenceMarkdown(explicit)
check('reference markdown is labelled advisory', markdown.includes('仅参考') && markdown.includes('不是验收标准') && markdown.includes('非目标'), markdown)

const routes = []
const tools = []
const scoped = {
  effect: (fn) => { fn(); return () => {} },
  connection: { fetch: { register: (route) => { routes.push(route); return () => {} } } },
  tools: { register: (tool) => { tools.push(tool); return () => {} } },
}
apply({ effect: (fn) => { fn() }, inject: (deps, callback) => { if (deps.includes('connection') || deps.includes('tools')) callback(scoped) } })
const call = async (body) => {
  const response = await routes[0].fetch(new Request('http://localhost/api/mod-studio', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  }))
  return await response.json()
}

try {
  check('agent tool registers concept actions', tools.length === 1 && tools[0].parameters.properties.action.enum.includes('concept') && tools[0].parameters.properties.action.enum.includes('concept-import'))
  check('opens project', (await call({ action: 'set-project', root })).ok === true)
  const empty = await call({ action: 'concept' })
  check('concept starts empty', empty.ok === true && empty.concept === null, empty)

  const saved = await call({ action: 'save-concept', path: conceptDoc })
  check('saves concept reference', saved.ok === true && saved.concept?.revision === 1 && saved.concept?.title === '夜暗', saved.concept)
  check('stored reference is advisory', saved.concept?.guidance?.binding === false && saved.concept?.guidance?.authority === 'advisory', saved.concept?.guidance)
  check('stored reference keeps parsed pillars', saved.concept?.brief?.philosophy?.pillars?.length >= 1, saved.concept?.brief?.philosophy)
  check('stored text is not returned to callers', saved.concept?.text === undefined && saved.concept?.textLength > 0, saved.concept?.textLength)

  const read = await call({ action: 'concept' })
  check('concept returns markdown reference', read.ok === true && read.reference.includes('概念设计参考') && read.reference.includes('术式组合'), read.reference?.slice(0, 120))
  check('concept is fresh right after save', read.concept?.stale === false && read.concept?.sourceMissing === false, read.concept)

  const cliConcept = await run(process.execPath, [path.join(workspace, 'bin', 'mod-studio.mjs'), 'concept', '--project', root, '--source', source, '--json'], {
    cwd: workspace, env: { ...process.env, DSH_HOME: process.env.DSH_HOME }, encoding: 'utf8',
  })
  const cliJson = JSON.parse(cliConcept.stdout)
  check('cli concept prints the stored reference', cliJson.concept?.title === '夜暗' && cliJson.reference.includes('体系支柱'), cliJson.reference?.slice(0, 120))

  await new Promise((resolve) => setTimeout(resolve, 20))
  await fs.writeFile(conceptDoc, docx([
    '夜暗',
    '特殊附属法力：魔力、神力、灵力',
    '第一体系机制：术式组合',
    '耗力：消耗1点当前法力，法力不足无法使用卡牌',
    '第二体系机制：铸器&武器大师',
    '基础-构造：消耗当前法力构造基础器具，法力不足时无法构造',
    '先做术式体系',
  ]))
  const stale = await call({ action: 'concept' })
  check('changed source is reported as stale', stale.concept?.stale === true, stale.concept?.stale)

  const refreshed = await call({ action: 'save-concept', path: conceptDoc })
  check('refresh increments revision and keeps history', refreshed.concept?.revision === 2 && refreshed.concept?.history?.length === 1 && refreshed.concept?.history[0].revision === 1, refreshed.concept?.history)
  check('refresh picks up the new system', refreshed.concept?.brief?.systems?.some((system) => system.name === '铸器&武器大师'), refreshed.concept?.brief?.systems)

  const tool = tools[0]
  const toolRead = await tool.execute({ action: 'concept' })
  check('agent tool reads concept reference', toolRead.data?.reference?.includes('铸器&武器大师') && toolRead.text.includes('概念设计参考'), toolRead.text?.slice(0, 120))
  const toolPreview = await tool.execute({ action: 'concept-import', path: conceptDoc })
  check('agent concept-import previews without writing', toolPreview.data?.write === false && toolPreview.data?.brief?.title === '夜暗' && (await call({ action: 'concept' })).concept.revision === 2, toolPreview.data?.write)
  const toolWrite = await tool.execute({ action: 'concept-import', path: conceptDoc, write: true })
  check('agent concept-import writes with write=true', toolWrite.data?.write === true && toolWrite.data?.concept?.revision === 3, toolWrite.data?.concept?.revision)
  await assert.rejects(() => tool.execute({ action: 'concept', unexpected: 1 }), /Invalid mod_studio argument/)
  await assert.rejects(() => tool.execute({ action: 'concept-import', path: path.join(temp, 'missing.docx') }), /not found/i)

  const switched = await call({ action: 'set-project', root: second })
  check('concept is scoped to the project', switched.ok === true && (await call({ action: 'concept' })).concept === null)
  await call({ action: 'set-project', root })

  const cleared = await call({ action: 'clear-concept' })
  check('clear removes the project reference', cleared.ok === true && cleared.concept === null && (await call({ action: 'concept' })).concept === null)
  const missing = await call({ action: 'save-concept', path: path.join(temp, 'nope.docx') })
  check('missing source is rejected', missing.ok === false && missing.error?.code === 'mod-studio/not-found', missing.error)

  // A concept reference is never an input to generation or sync.
  const preview = await call({ action: 'preview-generation', drafts: {}, includeContent: false })
  check('generation ignores the concept reference', preview.ok === true && preview.diagnostics.every((entry) => !/concept/i.test(entry.kind)), preview.diagnostics)
} finally {
  // temp is the exact mkdtemp root created by this test.
  await fs.rm(temp, { recursive: true, force: true })
}

console.log(failed === 0 ? 'ALL PASS' : `${failed} FAILED`)
process.exit(failed === 0 ? 0 : 1)
