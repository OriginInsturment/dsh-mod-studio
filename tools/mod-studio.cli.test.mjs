import path from 'node:path'
import os from 'node:os'
import fs from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const run = promisify(execFile)
const workspace = path.resolve('.')
const cli = path.join(workspace, 'bin', 'mod-studio.mjs')
const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'mod-studio-cli-'))
const projectRoot = path.join(tempRoot, 'TestMod')
const sourceRoot = path.join(tempRoot, 'GameSource')
const gameInstall = path.join(tempRoot, 'GameInstall')
const home = path.join(tempRoot, 'dsh-home')
await fs.cp(path.join(workspace, '.fixtures', 'mod-project'), projectRoot, { recursive: true })
await fs.mkdir(sourceRoot, { recursive: true })
await fs.mkdir(path.join(gameInstall, 'data_sts2_windows_x86_64'), { recursive: true })
await fs.writeFile(path.join(gameInstall, 'data_sts2_windows_x86_64', 'sts2.dll'), '')
await fs.writeFile(path.join(gameInstall, 'data_sts2_windows_x86_64', '0Harmony.dll'), '')
await fs.writeFile(path.join(sourceRoot, 'project.godot'), 'config_version=5\n')
await fs.mkdir(home, { recursive: true })
await fs.writeFile(path.join(home, 'source-area.json'), JSON.stringify({ version: 1, sourcePath: sourceRoot }))
const design = path.join(tempRoot, 'DESIGN.md')
await fs.writeFile(design, `## 卡牌
### CliCard
- 类名：CliCard
- 类型：技能
- 费用：1
- 目标：自身
- 效果：获得 4 点格挡。回复 2 点生命。
`)

let failed = 0
const check = (name, condition, detail) => {
  if (condition) console.log(`PASS ${name}`)
  else {
    failed += 1
    console.log(`FAIL ${name}${detail === undefined ? '' : ' :: ' + JSON.stringify(detail).slice(0, 800)}`)
  }
}
const env = { ...process.env, DSH_HOME: home }
const call = async (...args) => await run(process.execPath, [cli, ...args], { cwd: workspace, env, encoding: 'utf8' })

try {
  const opened = await call('open', projectRoot)
  check('CLI opens a project with mounted source', opened.stdout.includes('Opened TestMod'), opened.stdout + opened.stderr)
  const status = await call('status', '--json')
  const statusJson = JSON.parse(status.stdout)
  check('CLI status returns JSON', statusJson.project?.modId === 'TestMod', statusJson)
  const parsed = await call('parse', design, '--json')
  const parseJson = JSON.parse(parsed.stdout)
  check('CLI parse returns candidates', parseJson.candidates?.[0]?.preset?.className === 'CliCard', parseJson)
  const dry = await call('import', design)
  check('CLI import is dry by default', dry.stdout.includes('Dry run') && dry.stdout.includes('--write'), dry.stdout)
  const imported = await call('import', design, '--write')
  check('CLI import writes drafts', imported.stdout.includes('Imported 1 preset'), imported.stdout + imported.stderr)
  const preview = await call('preview', '--json')
  const previewJson = JSON.parse(preview.stdout)
  check('CLI preview lists generated files', previewJson.totalGenerated > 0 && previewJson.files.some((file) => file.path.includes('CliCard.cs')), previewJson)
  const syncDry = await call('sync')
  check('CLI sync is dry by default', syncDry.stdout.includes('Dry run: no files written'), syncDry.stdout)
  const synced = await call('sync', '--write')
  check('CLI sync writes with --write', synced.stdout.includes('Sync written'), synced.stdout + synced.stderr)
  const card = await fs.readFile(path.join(projectRoot, 'Scripts/ModStudio/Generated/Cards/CliCard.cs'), 'utf8')
  check('CLI generated semantic effect code', card.includes('CreatureCmd.Heal') && card.includes('HealVar'), card.slice(0, 800))
  const defaults = await call('defaults', '--json')
  const defaultsJson = JSON.parse(defaults.stdout)
  check('CLI detects Godot defaults', defaultsJson.godotVersion === '4.5.1' && defaultsJson.gameInstall, defaultsJson)
  const newProject = await call('new', '--parent', tempRoot, '--mod-id', 'CliNew', '--name', 'CLI New', '--game', gameInstall)
  check('CLI creates a Godot project', newProject.stdout.includes('Created CliNew') && await fs.stat(path.join(tempRoot, 'CliNew', 'CliNew.csproj')).then(() => true).catch(() => false), newProject.stdout + newProject.stderr)
  const newCsproj = await fs.readFile(path.join(tempRoot, 'CliNew', 'CliNew.csproj'), 'utf8')
  check('CLI new uses Godot 4.5.1 SDK', newCsproj.includes('Godot.NET.Sdk/4.5.1'), newCsproj.slice(0, 200))
} finally {
  await fs.rm(tempRoot, { recursive: true, force: true })
}

console.log(failed === 0 ? 'ALL PASS' : `${failed} FAILED`)
process.exit(failed === 0 ? 0 : 1)
