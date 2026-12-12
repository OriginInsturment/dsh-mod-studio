/**
 * Read-only version and dependency compatibility checks for Creation Studio.
 *
 * These helpers only read the project (csproj, manifest), the detected game
 * install and optional remote dependency repositories. They never rewrite code
 * and never write files; code-structure problems stay the job of the compiler.
 */
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { lstat, readFile, readdir, realpath } from 'node:fs/promises'
import path from 'node:path'
import { compareVersions, detectGameInstall, detectGameVersionInfo } from '../../../scaffold.js'

const exec = promisify(execFile)
const MAX_TEXT = 2 * 1024 * 1024
const LIBRARY_LABELS = { base: 'BaseLib', ritsu: 'RitsuLib', none: '无基础库' }
const DEPENDENCY_FILE = ['.modstudio', 'dependencies.json']
const MAX_DEPENDENCIES = 40

const normalize = value => String(value ?? '').trim().replace(/^v/i, '')
const within = (root, candidate) => {
  const relative = path.relative(root, candidate)
  return relative === '' || (relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative))
}
const optional = file => lstat(file).catch(error => { if (error.code !== 'ENOENT') throw error })
async function readJson(file) {
  try { return JSON.parse((await readFile(file, 'utf8')).replace(/^\uFEFF/, '')) }
  catch (error) { if (error.code === 'ENOENT') return null; throw error }
}
function redact(value) {
  return String(value ?? '')
    .replace(/(https?:\/\/)[^\s/]+@/gi, '$1***@')
    .replace(/(?:gh[pousr]_|github_pat_|glpat-)[\w-]+/gi, '***')
    .replace(/([?&](?:token|key|password)=)[^&\s]*/gi, '$1***')
}
function manifestDependencies(manifest) {
  const list = Array.isArray(manifest?.dependencies) ? manifest.dependencies : []
  const rows = []
  for (const entry of list.slice(0, MAX_DEPENDENCIES)) {
    const id = (typeof entry === 'string' ? entry : entry?.id) ?? ''
    const clean = String(id).trim()
    if (!clean || clean.length > 120) continue
    const minVersion = typeof entry === 'string'
      ? ''
      : normalize(entry?.min_version ?? entry?.minVersion)
    rows.push({ id: clean, minVersion: minVersion.length > 64 ? minVersion.slice(0, 64) : minVersion })
  }
  return rows
}

async function readCsproj(root, project) {
  const entries = await readdir(root, { withFileTypes: true }).catch(() => [])
  const declared = typeof project?.csproj === 'string' && /^[^\\/:]+\.csproj$/i.test(project.csproj) ? project.csproj : null
  const name = declared || entries.find(entry => entry.isFile() && entry.name.toLowerCase().endsWith('.csproj'))?.name || null
  if (!name) return { csproj: null, gameVersion: '', gameInstall: '' }
  const info = await optional(path.join(root, name))
  if (!info?.isFile() || info.isSymbolicLink() || info.nlink !== 1 || info.size > MAX_TEXT) {
    return { csproj: name, gameVersion: '', gameInstall: '' }
  }
  const text = await readFile(path.join(root, name), 'utf8').catch(() => '')
  const tag = tagName => new RegExp('<' + tagName + '>\\s*([^<]*?)\\s*</' + tagName + '>', 'i').exec(text)?.[1]?.trim() ?? ''
  const gameVersion = tag('Sts2GameVersion')
  const install = tag('Sts2Dir')
  return {
    csproj: name,
    gameVersion: gameVersion.length > 64 ? gameVersion.slice(0, 64) : gameVersion,
    // Only accept a literal absolute path; MSBuild expressions are resolved at build time.
    gameInstall: !install || /\$\(|%[A-Za-z_]+%/.test(install) || !path.isAbsolute(install) ? '' : path.normalize(install),
  }
}

/**
 * Read the project's declared target version, library dependency list and mod
 * manifest without writing anything.
 */
export async function readProjectTargets(root, project = {}) {
  if (typeof root !== 'string' || !path.isAbsolute(root)) throw Error('工程路径无效，无法读取版本信息。')
  const csproj = await readCsproj(root, project)
  let manifest = project?.modJson && typeof project.modJson === 'object' && !Array.isArray(project.modJson) ? project.modJson : null
  const manifestFile = typeof project?.modJsonFile === 'string' && /^[^\\/:]+\.json$/i.test(project.modJsonFile) ? project.modJsonFile : null
  if (!manifest && manifestFile) {
    const info = await optional(path.join(root, manifestFile))
    if (info?.isFile() && !info.isSymbolicLink() && info.nlink === 1 && info.size <= MAX_TEXT) {
      manifest = await readJson(path.join(root, manifestFile)).catch(() => null)
    }
  }
  return {
    csproj: csproj.csproj,
    gameVersion: csproj.gameVersion,
    gameInstall: csproj.gameInstall,
    manifest: manifest && typeof manifest === 'object' && !Array.isArray(manifest) ? manifest : null,
    dependencies: manifestDependencies(manifest),
  }
}

/**
 * Prefer the install the project was created against (state.project.gameInstall
 * or the csproj Sts2Dir) and fall back to the local Steam install detection.
 */
export async function resolveGameInstall(root, project = {}, targets = null) {
  targets ??= await readProjectTargets(root, project)
  const candidates = []
  if (typeof project?.gameInstall === 'string') candidates.push(project.gameInstall)
  if (targets?.gameInstall) candidates.push(targets.gameInstall)
  for (const candidate of candidates) {
    if (typeof candidate !== 'string' || !path.isAbsolute(candidate)) continue
    const resolved = path.normalize(candidate)
    const data = await optional(path.join(resolved, 'data_sts2_windows_x86_64', 'sts2.dll'))
    if (data?.isFile()) return resolved
    const release = await optional(path.join(resolved, 'release_info.json'))
    if (release?.isFile()) return resolved
  }
  return (await detectGameInstall()) || ''
}

function dependencyState(id, installedVersion, requiredVersion, known) {
  if (!known) return 'unknown'
  if (!installedVersion) return 'missing'
  if (!requiredVersion) return 'ok'
  return compareSemverVersions(installedVersion, requiredVersion) >= 0 ? 'ok' : 'update-required'
}

function prereleaseIdentifiers(value) {
  const text = normalize(value).split('+', 1)[0]
  const separator = text.indexOf('-')
  return separator < 0 ? null : text.slice(separator + 1).split('.')
}

function comparePrereleaseIdentifier(left, right) {
  const leftNumeric = /^\d+$/.test(left)
  const rightNumeric = /^\d+$/.test(right)
  if (leftNumeric && rightNumeric) {
    const a = BigInt(left)
    const b = BigInt(right)
    return a < b ? -1 : a > b ? 1 : 0
  }
  if (leftNumeric !== rightNumeric) return leftNumeric ? -1 : 1
  return left < right ? -1 : left > right ? 1 : 0
}

/** Compare numeric versions with SemVer prerelease ordering. */
export function compareSemverVersions(left, right) {
  const core = compareVersions(left, right)
  if (core !== 0) return core
  const a = prereleaseIdentifiers(left)
  const b = prereleaseIdentifiers(right)
  if (!a && !b) return 0
  if (!a) return 1
  if (!b) return -1
  const count = Math.min(a.length, b.length)
  for (let index = 0; index < count; index += 1) {
    const compared = comparePrereleaseIdentifier(a[index], b[index])
    if (compared !== 0) return compared
  }
  return a.length - b.length
}

/**
 * Compare the local game/library versions with what the project declares.
 * Returns a structured summary; missing information is reported as `unknown`
 * instead of failing, because a machine may not have the game installed.
 */
export async function checkVersions({ root, project, state } = {}) {
  if (typeof root !== 'string' || !path.isAbsolute(root)) throw Error('工程路径无效，无法检查版本。')
  project ??= state?.project ?? {}
  const notes = []
  const targets = await readProjectTargets(root, project)
  const install = await resolveGameInstall(root, project, targets)
  const info = await detectGameVersionInfo(install || '')
  const library = ['base', 'ritsu', 'none'].includes(project?.library) ? project.library : 'none'
  const manifestVersion = normalize(targets.manifest?.min_game_version)
  const projectVersion = normalize(project?.gameVersion)
  const targetVersion = projectVersion || targets.gameVersion || manifestVersion
  const targetSource = projectVersion ? 'project' : targets.gameVersion ? 'csproj' : manifestVersion ? 'manifest' : ''
  const installed = normalize(info.installedVersion)
  const channel = info.installedChannel === 'beta' ? 'beta' : 'stable'

  if (!install) notes.push('未检测到游戏安装目录：请在工程 csproj 中填写 Sts2Dir，或安装《杀戮尖塔 2》。')
  else if (!installed) notes.push('已找到游戏目录，但无法从 release_info.json 读取本机版本号。')
  if (!targetVersion) notes.push('工程尚未声明目标游戏版本：请检查 csproj 的 Sts2GameVersion。')
  if (installed && targetVersion && compareSemverVersions(installed, targetVersion) !== 0) {
    notes.push(`工程目标版本 ${targetVersion} 与本机安装 ${installed} 不一致：请切换到对应游戏分支，或按目标版本重新编译。`)
  }
  if (channel === 'beta' && normalize(info.stableVersion) && targetVersion === normalize(info.stableVersion)) {
    notes.push('本机游戏处于 beta 分支，而工程目标是稳定版：发布前请在游戏中确认实际分支。')
  }

  const dependencies = []
  for (const dependency of targets.dependencies) {
    const known = /baselib/i.test(dependency.id) ? 'base' : /ritsulib/i.test(dependency.id) ? 'ritsu' : ''
    const installedVersion = known === 'base' ? normalize(info.baseLibVersion) : known === 'ritsu' ? normalize(info.ritsuVersion) : ''
    dependencies.push({
      id: dependency.id,
      minVersion: dependency.minVersion,
      installedVersion,
      state: dependencyState(dependency.id, installedVersion, dependency.minVersion, known),
    })
  }

  const baseRequirement = targets.dependencies.find(entry => /baselib/i.test(entry.id))
  const ritsuRequirement = targets.dependencies.find(entry => /ritsulib/i.test(entry.id))
  if (library === 'base') {
    if (!info.baseLibDir) notes.push('未检测到 BaseLib 安装目录：请先在创意工坊订阅并启用 BaseLib。')
    else if (!normalize(info.baseLibVersion)) notes.push('已找到 BaseLib，但无法读取 BaseLib.json 中的版本号。')
    if (baseRequirement?.minVersion && normalize(info.baseLibVersion) && compareSemverVersions(info.baseLibVersion, baseRequirement.minVersion) < 0) {
      notes.push(`BaseLib ${normalize(info.baseLibVersion)} 低于清单要求 ${baseRequirement.minVersion}：请更新创意工坊中的 BaseLib。`)
    }
  } else if (library === 'ritsu') {
    const compat = (info.ritsuVersions || []).map(normalize)
    if (!info.ritsuLibDir) notes.push('未检测到 RitsuLib 安装目录：请先在创意工坊订阅并启用 RitsuLib。')
    else if (!compat.length) notes.push('未能读取 RitsuLib 的 compat 兼容版本目录。')
    if (compat.length && targetVersion && !compat.includes(targetVersion)) {
      notes.push(`RitsuLib 没有游戏版本 ${targetVersion} 的兼容程序集（可用：${compat.join('、')}）：请更新 RitsuLib 或调整工程目标版本。`)
    }
    if (ritsuRequirement?.minVersion && normalize(info.ritsuVersion) && compareSemverVersions(info.ritsuVersion, ritsuRequirement.minVersion) < 0) {
      notes.push(`RitsuLib ${normalize(info.ritsuVersion)} 低于清单要求 ${ritsuRequirement.minVersion}：请更新创意工坊中的 RitsuLib。`)
    }
  }

  const status = installed && targetVersion
    ? (compareSemverVersions(installed, targetVersion) === 0 ? 'match' : 'update-available')
    : 'unknown'
  return {
    game: {
      installedVersion: installed,
      channel,
      stableVersion: normalize(info.stableVersion),
      betaVersion: normalize(info.betaVersion),
      install: install || '',
    },
    target: { gameVersion: targetVersion, library, libraryLabel: LIBRARY_LABELS[library], source: targetSource },
    libs: {
      baseLibVersion: normalize(info.baseLibVersion),
      ritsuVersion: normalize(info.ritsuVersion),
      ritsuVersions: (info.ritsuVersions || []).map(normalize),
      baseLibDir: info.baseLibDir || '',
      ritsuLibDir: info.ritsuLibDir || '',
    },
    dependencies,
    status,
    notes,
    checkedAt: new Date().toISOString(),
  }
}

function gitEnv() {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^GIT_/i.test(key)))
  return { ...env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'Never', GIT_OPTIONAL_LOCKS: '0', GIT_ALLOW_PROTOCOL: 'https:ssh', GIT_LITERAL_PATHSPECS: '1' }
}
const executable = file => lstat(file).then(info => info.isFile() || info.isSymbolicLink(), () => false)
async function findGit() {
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    if (!path.isAbsolute(dir)) continue
    const candidate = path.join(dir, process.platform === 'win32' ? 'git.exe' : 'git')
    if (await executable(candidate)) return await realpath(candidate).catch(() => candidate)
  }
  return ''
}

const SCP_REPO = /^git@[A-Za-z0-9.-]+:[A-Za-z0-9._~/+-]+$/
/**
 * Accept HTTPS or SSH git remotes only. Local paths and file:// URLs are
 * rejected, and arguments are always passed to git via execFile (no shell).
 */
export function dependencyRepoURL(value) {
  const url = String(value ?? '').trim()
  if (!url || url.length > 500 || /[\s\0]/.test(url)) throw Error('依赖仓库地址无效。')
  if (/^https:\/\//i.test(url)) {
    if (!/^https:\/\/[a-z0-9.-]+(?::\d+)?\/[A-Za-z0-9._~/-]+$/i.test(url)) throw Error('请使用无凭据的 HTTPS 仓库地址，例如 https://example.com/owner/repo。')
    if (/\/\/[^/@]+:[^/@]+@/.test(url)) throw Error('依赖仓库地址不能包含用户名或密码。')
    return url
  }
  if (/^ssh:\/\//i.test(url)) {
    if (!/^ssh:\/\/git@[a-z0-9.-]+(?::\d+)?\/[A-Za-z0-9._~/-]+$/i.test(url)) throw Error('请使用 git@host:repo 或 ssh://git@host/repo 形式的仓库地址。')
    return url
  }
  if (SCP_REPO.test(url)) return url
  throw Error('依赖仓库只支持 HTTPS 或 SSH 地址，不支持本地路径、file:// 或其他协议。')
}

function tagVersions(stdout) {
  const versions = new Set()
  for (const line of String(stdout || '').split(/\r?\n/)) {
    const match = /^[0-9a-f]{40,64}\s+refs\/tags\/(.+?)(?:\^\{\})?$/.exec(line.trim())
    if (!match) continue
    const name = match[1].replace(/\^\{\}$/, '')
    const version = name.replace(/^v/i, '')
    if (!/^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/.test(version)) continue
    versions.add(version)
  }
  return [...versions]
}
function highestVersion(versions) {
  return versions.slice().sort((left, right) => compareSemverVersions(right, left))[0] || ''
}

/**
 * Read `.modstudio/dependencies.json` (`id -> {repo, ref?}`) and compare each
 * repository's latest semver tag with the manifest's required min_version.
 * The function never writes files; network failures are reported per entry.
 */
export async function checkDependencyRepos({ root, contentPath } = {}) {
  if (typeof root !== 'string' || !path.isAbsolute(root)) throw Error('工程路径无效，无法检查依赖仓库。')
  const file = path.join(root, ...DEPENDENCY_FILE)
  const info = await optional(file)
  if (!info) {
    return { configured: false, file: DEPENDENCY_FILE.join('/'), git: !!await findGit(), dependencies: [], checkedAt: new Date().toISOString() }
  }
  if (!info.isFile() || info.isSymbolicLink() || info.nlink !== 1) throw Error('.modstudio/dependencies.json 不是普通文件，已拒绝读取。')
  const realRoot = await realpath(root)
  const studioDir = await optional(path.join(root, '.modstudio'))
  if (studioDir?.isSymbolicLink()) throw Error('.modstudio 不能是链接目录，已拒绝读取依赖清单。')
  const realFile = await realpath(file)
  if (!within(realRoot, realFile)) throw Error('依赖清单路径离开了工程目录。')
  const checked = typeof contentPath === 'function' ? await contentPath(file, root) : realFile
  if (!within(realRoot, checked)) throw Error('依赖清单路径离开了工程目录。')
  const config = await readJson(checked)
  if (!config || typeof config !== 'object' || Array.isArray(config)) throw Error('.modstudio/dependencies.json 必须是“依赖 ID → 仓库信息”的对象。')
  const entries = Object.entries(config)
  if (entries.length > MAX_DEPENDENCIES) throw Error(`依赖仓库最多 ${MAX_DEPENDENCIES} 个。`)
  const targets = await readProjectTargets(root, {})
  const requirements = new Map(targets.dependencies.map(entry => [entry.id.toLowerCase(), entry.minVersion]))
  const git = await findGit()
  const dependencies = []
  for (const [rawId, rawValue] of entries) {
    const id = String(rawId).trim()
    if (!/^[A-Za-z0-9_.-]{1,80}$/.test(id)) throw Error('依赖编号无效：' + id.slice(0, 40))
    const value = rawValue && typeof rawValue === 'object' && !Array.isArray(rawValue) ? rawValue : {}
    const repo = dependencyRepoURL(value.repo)
    const ref = typeof value.ref === 'string' && value.ref.length <= 200 ? value.ref.trim() : ''
    const required = normalize(requirements.get(id.toLowerCase()) || '')
    let latest = ''
    let error = ''
    if (!git) error = '本机未找到 Git，无法查询仓库标签。'
    else {
      try {
        const result = await exec(git, ['ls-remote', '--tags', '--', repo], {
          cwd: root, env: gitEnv(), windowsHide: true, timeout: 20000, maxBuffer: 2 * 1024 * 1024,
        })
        latest = highestVersion(tagVersions(result.stdout))
        if (!latest) error = '仓库没有可识别的语义化版本标签。'
      } catch (failure) {
        error = failure.code === 'ENOENT'
          ? '本机未找到 Git，无法查询仓库标签。'
          : redact(failure.stderr || failure.message || 'Git 查询超时或失败。').trim().slice(0, 500)
      }
    }
    const status = error && !latest
      ? 'unknown'
      : !latest || !required
        ? 'unknown'
        : compareSemverVersions(latest, required) >= 0 ? 'ok' : 'update-required'
    dependencies.push({ id, repo, ref, required, latest, status, ...(error ? { error } : {}) })
  }
  return { configured: true, file: DEPENDENCY_FILE.join('/'), git: !!git, dependencies, checkedAt: new Date().toISOString() }
}
