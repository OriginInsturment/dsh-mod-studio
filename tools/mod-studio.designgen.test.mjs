import path from 'node:path'
import os from 'node:os'
import fs from 'node:fs/promises'
import { pathToFileURL } from 'node:url'

// "Generate a preset from a concrete design": candidates must report the terms a
// design failed to state, and name collisions must be resolvable by the numbering
// rule (Card -> Card1 -> Card2).
const workspace = path.resolve('.')
const fixture = path.join(workspace, '.fixtures', 'mod-project')
const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'mod-studio-designgen-'))
process.env.DSH_HOME = path.join(tempRoot, 'dsh-home')
const projectRoot = path.join(tempRoot, 'DesignMod')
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
    console.log(`FAIL ${name}${detail === undefined ? '' : ' :: ' + JSON.stringify(detail).slice(0, 700)}`)
  }
}
const routes = []
apply({
  effect: (fn) => { fn(); return () => {} },
  inject: (deps, callback) => { if (deps.includes('connection')) callback({ effect: (fn) => fn(), connection: { fetch: { register: (r) => { routes.push(r); return () => {} } } } }) },
})
const call = async (body) => {
  const response = await routes[0].fetch(new Request('http://localhost/api/mod-studio', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  }))
  return await response.json()
}

const incomplete = ['# 角色：夜莺', '', '最大生命：80', '', '## 卡牌：斩击', '', '费用：1', ''].join('\n')
const complete = ['# 角色：夜莺', '', '最大生命：80', '初始金币：99', '', '## 卡牌：斩击', '', '费用：1', '类型：攻击', '效果：造成 6 点伤害', ''].join('\n')

try {
  await call({ action: 'set-project', root: projectRoot })

  const parsedIncomplete = await call({ action: 'parse-design', text: incomplete })
  const character = (parsedIncomplete.candidates || []).find((c) => c.kind === 'character')
  const card = (parsedIncomplete.candidates || []).find((c) => c.kind === 'cards')
  check('parse returns candidates', Boolean(character && card), parsedIncomplete.candidates)
  check('character reports the missing gold term', character?.ready === false && (character.missing || []).some((entry) => entry.key === 'startingGold'), character?.missing)
  check('card reports the missing type term', card?.ready === false && (card.missing || []).some((entry) => entry.key === 'type'), card?.missing)
  check('missing terms carry a hint', (character?.missing || []).every((entry) => entry.label && entry.hint), character?.missing)

  const parsedComplete = await call({ action: 'parse-design', text: complete })
  const readyCharacter = (parsedComplete.candidates || []).find((c) => c.kind === 'character')
  check('a complete design is ready', readyCharacter?.ready === true && (readyCharacter.missing || []).length === 0, readyCharacter)

  // A draft already owns the name, so the candidate must suggest a numbered one.
  await call({ action: 'import-presets', candidates: [readyCharacter] })
  const second = await call({ action: 'parse-design', text: complete })
  const clash = (second.candidates || []).find((c) => c.kind === 'character')
  check('duplicate name is detected', Boolean(clash?.duplicate), clash?.duplicate)
  check('duplicate suggests the numbered rule', clash?.suggestion === `${clash.className}1`, clash)

  const stateAfter = await call({ action: 'state' })
  check('first import created the preset', stateAfter.drafts?.character?.className === readyCharacter.className, stateAfter.drafts?.character)

  // Importing with the suggested name resolves the collision instead of skipping it.
  const renamed = { ...clash, className: clash.suggestion, preset: { ...clash.preset, className: clash.suggestion } }
  const imported = await call({ action: 'import-presets', candidates: [renamed], replaceCharacter: true })
  check('renamed candidate imports', imported.ok === true && (imported.imported || []).some((entry) => entry.className === clash.suggestion), { imported: imported.imported, skipped: imported.skipped })

  // A third pass must propose the next free number.
  const third = await call({ action: 'parse-design', text: complete })
  const thirdClash = (third.candidates || []).find((c) => c.kind === 'character')
  check('the numbering rule keeps counting up', thirdClash?.suggestion === `${clash.className}2`, thirdClash?.suggestion)
} finally {
  await fs.rm(tempRoot, { recursive: true, force: true })
}
console.log(failed === 0 ? 'ALL PASS' : `${failed} FAILED`)
process.exit(failed === 0 ? 0 : 1)
