import path from 'node:path'
import os from 'node:os'
import fs from 'node:fs/promises'
import { pathToFileURL } from 'node:url'

const workspace = path.resolve('.')
const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'mod-studio-scaffold-'))
process.env.DSH_HOME = path.join(tempRoot, 'dsh-home')
const sourceRoot = path.join(tempRoot, 'GameSource')
const gameInstall = path.join(tempRoot, 'GameInstall')
const parent = path.join(tempRoot, 'Projects')
const baseLibDir = path.join(tempRoot, 'BaseLib')
const ritsuLibDir = path.join(tempRoot, 'RitsuLib')
await fs.mkdir(sourceRoot, { recursive: true })
await fs.mkdir(gameInstall, { recursive: true })
await fs.mkdir(parent, { recursive: true })
await fs.mkdir(process.env.DSH_HOME, { recursive: true })
await fs.writeFile(path.join(sourceRoot, 'project.godot'), 'config_version=5\n')
await fs.writeFile(path.join(sourceRoot, 'GameSource.csproj'), '<Project Sdk="Godot.NET.Sdk/4.5.1"></Project>\n')
await fs.mkdir(path.join(gameInstall, 'data_sts2_windows_x86_64'), { recursive: true })
await fs.writeFile(path.join(gameInstall, 'data_sts2_windows_x86_64', 'sts2.dll'), '')
await fs.writeFile(path.join(gameInstall, 'data_sts2_windows_x86_64', '0Harmony.dll'), '')
await fs.writeFile(path.join(gameInstall, 'release_info.json'), JSON.stringify({ version: 'v0.114.0', branch: 'v0.114.0' }))
await fs.writeFile(path.join(tempRoot, 'appmanifest_2868840.acf'), '"UserConfig"\n{\n\t"BetaKey"\t\t"public-beta"\n}\n')
await fs.mkdir(baseLibDir, { recursive: true })
await fs.writeFile(path.join(baseLibDir, 'BaseLib.dll'), '')
await fs.writeFile(path.join(baseLibDir, 'BaseLibCompatibilityHelper.dll'), '')
await fs.writeFile(path.join(baseLibDir, 'BaseLib.json'), JSON.stringify({ id: 'BaseLib', version: 'v3.4.9' }))
await fs.mkdir(path.join(ritsuLibDir, 'compat', '0.114.0'), { recursive: true })
await fs.mkdir(path.join(ritsuLibDir, 'compat', '0.113.0'), { recursive: true })
await fs.mkdir(path.join(ritsuLibDir, 'compat', '0.111.0'), { recursive: true })
await fs.mkdir(path.join(ritsuLibDir, 'shared'), { recursive: true })
for (const version of ['0.114.0', '0.113.0', '0.111.0']) {
  await fs.writeFile(path.join(ritsuLibDir, 'compat', version, 'STS2-RitsuLib.dll'), '')
  await fs.writeFile(path.join(ritsuLibDir, 'compat', version, 'STS2-RitsuLib.Runtime.dll'), '')
}
for (const name of ['STS2-RitsuLib.Shared.dll', 'STS2-RitsuLib.Ui.dll', 'STS2-RitsuLib.Settings.dll']) await fs.writeFile(path.join(ritsuLibDir, 'shared', name), '')
await fs.writeFile(path.join(ritsuLibDir, 'mod_manifest.json'), JSON.stringify({ id: 'STS2-RitsuLib', version: '0.6.16' }))
await fs.writeFile(path.join(process.env.DSH_HOME, 'source-area.json'), JSON.stringify({ version: 1, sourcePath: sourceRoot }))
process.env.STS2_GAME_DIR = gameInstall
process.env.STS2_BASELIB_DIR = baseLibDir
process.env.STS2_RITSULIB_DIR = ritsuLibDir

const { createGodotProject, ProjectScaffoldError } = await import(pathToFileURL(path.resolve('scaffold.js')).href)
const { apply } = await import(pathToFileURL(path.resolve('index.js')).href)

let failed = 0
const check = (name, condition, detail) => {
  if (condition) console.log(`PASS ${name}`)
  else {
    failed += 1
    console.log(`FAIL ${name}${detail === undefined ? '' : ' :: ' + JSON.stringify(detail).slice(0, 900)}`)
  }
}

const created = await createGodotProject({
  parentDir: parent, modId: 'ScaffoldMod', name: 'Scaffold Mod', author: 'Tester',
  description: 'A scaffold test.', version: '1.2.3', namespace: 'ScaffoldMod',
  gameInstall, library: 'base', createSolution: true, createGitIgnore: true,
})
check('creates project root and reports Godot version', created.root === path.join(parent, 'ScaffoldMod') && created.godotVersion === '4.5.1', created)
const projectGodot = await fs.readFile(path.join(created.root, 'project.godot'), 'utf8')
check('project.godot targets Godot 4.5 C#', projectGodot.includes('config/features=PackedStringArray("4.5", "C#", "Mobile")') && projectGodot.includes('config/name="Scaffold Mod"'), projectGodot)
const csproj = await fs.readFile(path.join(created.root, 'ScaffoldMod.csproj'), 'utf8')
check('csproj uses Godot 4.5.1 Mono SDK', csproj.includes('<Project Sdk="Godot.NET.Sdk/4.5.1">') && csproj.includes('<TargetFramework>net9.0</TargetFramework>'), csproj.slice(0, 500))
check('BaseLib project references workshop DLLs and game data', csproj.includes(path.join(baseLibDir, 'BaseLib.dll')) && csproj.includes('BaseLibCompatibilityHelper.dll') && csproj.includes('data_sts2_windows_x86_64') && !csproj.includes('Alchyr.Sts2.BaseLib'), csproj)
check('BaseLib project locks to beta version', created.gameVersion === '0.114.0' && csproj.includes('<Sts2GameVersion>0.114.0</Sts2GameVersion>'), { gameVersion: created.gameVersion, csproj: csproj.slice(0, 500) })
const manifest = JSON.parse(await fs.readFile(path.join(created.root, 'ScaffoldMod.json'), 'utf8'))
check('mod manifest has id/name/dependency', manifest.id === 'ScaffoldMod' && manifest.name === 'Scaffold Mod' && manifest.dependencies?.[0]?.id === 'BaseLib' && manifest.dependencies?.[0]?.min_version === 'v3.4.9', manifest)
check('mod manifest targets beta version', manifest.min_game_version === '0.114.0', manifest)
const mainFile = await fs.readFile(path.join(created.root, 'MainFile.cs'), 'utf8')
check('entry class uses ModInitializer and namespace', mainFile.includes('[ModInitializer(nameof(Initialize))]') && mainFile.includes('namespace ScaffoldMod;'), mainFile)
check('entry class sits at the project root', await fs.stat(path.join(created.root, 'Script')).then(() => false).catch(() => true), await fs.readdir(created.root).catch(() => []))
check('entry logger is disambiguated from Godot.Logger', mainFile.includes('MegaCrit.Sts2.Core.Logging.Logger Logger') && !mainFile.includes('public static readonly Logger Logger'), mainFile)
check('creates localization files for the analyzer', await fs.stat(path.join(created.root, 'ScaffoldMod', 'localization', 'zhs', 'cards.json')).then((stat) => stat.isFile()).catch(() => false), await fs.readdir(path.join(created.root, 'ScaffoldMod', 'localization', 'zhs')).catch(() => []))
check('creates solution and gitignore', await fs.stat(path.join(created.root, 'ScaffoldMod.sln')).then(() => true).catch(() => false) && await fs.stat(path.join(created.root, '.gitignore')).then(() => true).catch(() => false))
check('creates content directories', await fs.stat(path.join(created.root, 'ScaffoldMod', 'images', 'powers')).then((stat) => stat.isDirectory()).catch(() => false))

const ritsu = await createGodotProject({
  parentDir: parent, modId: 'RitsuMod', name: 'Ritsu Mod', gameInstall, library: 'ritsu',
  gameVersion: '0.113.0', createSolution: false,
})
const ritsuCsproj = await fs.readFile(path.join(ritsu.root, 'RitsuMod.csproj'), 'utf8')
const ritsuManifest = JSON.parse(await fs.readFile(path.join(ritsu.root, 'RitsuMod.json'), 'utf8'))
check('RitsuLib project selects a compatibility version', ritsu.gameVersion === '0.113.0' && ritsuCsproj.includes(path.join(ritsuLibDir, 'compat', '0.113.0', 'STS2-RitsuLib.dll')), { gameVersion: ritsu.gameVersion, csproj: ritsuCsproj.slice(0, 800) })
check('RitsuLib project references shared assemblies', ['STS2-RitsuLib.Shared', 'STS2-RitsuLib.Ui', 'STS2-RitsuLib.Settings'].every((name) => ritsuCsproj.includes(name)), ritsuCsproj.slice(0, 1000))
check('RitsuLib manifest targets selected version', ritsuManifest.min_game_version === '0.113.0' && ritsuManifest.dependencies?.[0]?.id === 'STS2-RitsuLib' && ritsuManifest.dependencies?.[0]?.min_version === '0.6.16', ritsuManifest)

let badVersion = null
try {
  await createGodotProject({ parentDir: parent, modId: 'BadRitsu', name: 'Bad Ritsu', gameInstall, library: 'ritsu', gameVersion: '9.9.9' })
} catch (error) { badVersion = error }
check('RitsuLib rejects unavailable game versions', badVersion instanceof ProjectScaffoldError && badVersion.code === 'mod-studio/game-version-unavailable', badVersion?.code)

let rejected = null
try {
  await createGodotProject({ parentDir: parent, modId: 'ScaffoldMod', name: 'Again', gameInstall, library: 'none' })
} catch (error) { rejected = error }
check('refuses to overwrite non-empty target', rejected instanceof ProjectScaffoldError && rejected.code === 'mod-studio/target-not-empty', rejected?.code)

const noBase = await createGodotProject({
  parentDir: parent, modId: 'VanillaMod', name: 'Vanilla Mod', gameInstall, library: 'none', createSolution: false,
})
const vanillaCsproj = await fs.readFile(path.join(noBase.root, 'VanillaMod.csproj'), 'utf8')
check('vanilla project omits BaseLib/RitsuLib references', !vanillaCsproj.includes('BaseLib') && !vanillaCsproj.includes('STS2-RitsuLib') && !await fs.stat(path.join(noBase.root, 'VanillaMod.sln')).then(() => true).catch(() => false), vanillaCsproj.slice(0, 500))

const routes = []
const scoped = {
  effect: (fn) => { fn(); return () => {} },
  connection: { fetch: { register: (route) => { routes.push(route); return () => {} } } },
  tools: { register: () => () => {} },
  systemPrompt: { context: () => () => {} },
}
apply({ effect: (fn) => { fn(); return () => {} }, inject: (_deps, callback) => callback(scoped) })
const call = async (body) => {
  const response = await routes[0].fetch(new Request('http://localhost/api/mod-studio', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  }))
  return await response.json()
}
const defaults = await call({ action: 'project-defaults' })
check('API detects game install and Godot version', defaults.ok === true && defaults.godotVersion === '4.5.1' && path.resolve(defaults.gameInstall) === path.resolve(gameInstall), defaults)
check('API lists stable/beta/past versions', defaults.stableVersion === '0.113.0' && defaults.betaVersion === '0.114.0' && defaults.versions?.some((entry) => entry.channel === 'past' && entry.version === '0.111.0'), defaults)
check('API detects BaseLib and RitsuLib folders', path.resolve(defaults.baseLibDir) === path.resolve(baseLibDir) && path.resolve(defaults.ritsuLibDir) === path.resolve(ritsuLibDir), defaults)
const apiCreated = await call({
  action: 'create-project',
  parentDir: parent, modId: 'ApiMod', name: 'API Mod', author: 'Tester',
  gameInstall, library: 'base', openAfterCreate: true,
})
check('API creates and opens the project', apiCreated.ok === true && apiCreated.opened === true && apiCreated.project?.modId === 'ApiMod' && apiCreated.project?.library === 'base', apiCreated)
check('API project is scannable', apiCreated.project?.namespace === 'ApiMod' && apiCreated.scan?.counts, { project: apiCreated.project, scan: apiCreated.scan?.counts })

await fs.rm(tempRoot, { recursive: true, force: true })
console.log(failed === 0 ? 'ALL PASS' : `${failed} FAILED`)
process.exit(failed === 0 ? 0 : 1)

