/**
 * Godot 4.5.1 Mono project scaffolding for Creation Studio.
 *
 * The generated project is a real Godot C# project plus a Slay the Spire 2 mod
 * manifest. It deliberately uses an explicit, version-pinned SDK and package
 * set instead of copying the user's current project, so a new project does not
 * inherit another mod's code, assets or dependencies.
 */
import { promises as fs } from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import crypto from 'node:crypto'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

export const GODOT_VERSION = '4.5.1'
export const GODOT_SDK = `Godot.NET.Sdk/${GODOT_VERSION}`
export const MOD_ANALYZERS_VERSION = '0.1.9'
export const MIN_GAME_VERSION = '0.107.1'
export const WORKSHOP_APP_ID = '2868840'
export const BASELIB_WORKSHOP_ID = '3737335127'
export const RITSULIB_WORKSHOP_ID = '3747602295'
export const DEFAULT_BASELIB_DIR = `E:\\SteamLibrary\\steamapps\\workshop\\content\\${WORKSHOP_APP_ID}\\${BASELIB_WORKSHOP_ID}\\BaseLib`
export const DEFAULT_RITSULIB_DIR = `E:\\SteamLibrary\\steamapps\\workshop\\content\\${WORKSHOP_APP_ID}\\${RITSULIB_WORKSHOP_ID}`

export class ProjectScaffoldError extends Error {
  constructor(code, message, status = 400) {
    super(message)
    this.name = 'ProjectScaffoldError'
    this.code = code
    this.status = status
  }
}

function expandHome(value) {
  let text = String(value ?? '').trim()
  if ((text.startsWith('"') && text.endsWith('"')) || (text.startsWith("'") && text.endsWith("'"))) text = text.slice(1, -1).trim()
  if (text === '~') return os.homedir()
  if (text.startsWith('~/') || text.startsWith('~\\')) return path.join(os.homedir(), text.slice(2))
  return text
}

function inside(root, target) {
  const relative = path.relative(root, target)
  return relative === '' || (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative))
}

function xmlEscape(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

function csString(value) {
  return JSON.stringify(String(value))
}

function sanitizeModId(value) {
  const raw = String(value ?? '').trim()
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(raw)) {
    throw new ProjectScaffoldError('mod-studio/invalid-mod-id', 'Mod ID must be a C# identifier: letters, digits and underscore, starting with a letter or underscore.')
  }
  if (raw.length > 64) throw new ProjectScaffoldError('mod-studio/invalid-mod-id', 'Mod ID must be at most 64 characters.')
  return raw
}

function sanitizeNamespace(value, fallback) {
  const raw = String(value ?? '').trim() || fallback
  if (!/^[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*$/.test(raw)) {
    throw new ProjectScaffoldError('mod-studio/invalid-namespace', 'Namespace must be a dot-separated C# identifier.')
  }
  return raw
}

function sanitizeFolder(value, fallback) {
  const raw = String(value ?? '').trim() || fallback
  if (raw === '.' || raw === '..' || /[\\/:*?"<>|\0]/.test(raw) || path.isAbsolute(raw)) {
    throw new ProjectScaffoldError('mod-studio/invalid-folder', 'Folder name contains a path separator or an invalid character.')
  }
  if (raw.length > 100) throw new ProjectScaffoldError('mod-studio/invalid-folder', 'Folder name is too long.')
  return raw
}

function sanitizeVersion(value) {
  const raw = String(value ?? '').trim() || '0.1.0'
  if (!/^[A-Za-z0-9._+-]{1,32}$/.test(raw)) throw new ProjectScaffoldError('mod-studio/invalid-version', 'Version contains invalid characters.')
  return raw
}

function safeDisplayName(value) {
  const raw = String(value ?? '').trim()
  if (!raw) return 'New Mod'
  return raw.replace(/[\r\n\t]/g, ' ').slice(0, 80)
}

async function isFile(file) {
  return await fs.stat(file).then((stat) => stat.isFile()).catch(() => false)
}

async function gameInstallAt(candidate) {
  if (!candidate) return null
  const resolved = path.resolve(expandHome(candidate))
  const data = path.join(resolved, 'data_sts2_windows_x86_64')
  if (await isFile(path.join(data, 'sts2.dll'))) return resolved
  return null
}

async function registrySteamPath() {
  if (process.platform !== 'win32') return null
  try {
    const { stdout } = await execFileAsync('reg', ['query', 'HKCU\\Software\\Valve\\Steam', '/v', 'SteamPath'], { windowsHide: true })
    const match = /SteamPath\s+REG_SZ\s+(.+)$/im.exec(stdout)
    return match?.[1]?.trim() || null
  } catch {
    return null
  }
}

let gameInstallCache

/**
 * Find a Slay the Spire 2 installation that contains the managed game data.
 * The Source Area is the source project, not necessarily the Steam install, so
 * it is intentionally not treated as a substitute here.
 */
export async function detectGameInstall() {
  if (gameInstallCache !== undefined) return await gameInstallCache
  gameInstallCache = (async () => {
    const candidates = []
    if (process.env.STS2_GAME_DIR) candidates.push(process.env.STS2_GAME_DIR)
    const steam = await registrySteamPath()
    if (steam) candidates.push(path.join(steam, 'steamapps', 'common', 'Slay the Spire 2'))
    const drives = 'CDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map((letter) => `${letter}:\\`)
    for (const drive of drives) {
      candidates.push(path.join(drive, 'SteamLibrary', 'steamapps', 'common', 'Slay the Spire 2'))
      candidates.push(path.join(drive, 'Steam', 'steamapps', 'common', 'Slay the Spire 2'))
      candidates.push(path.join(drive, 'Games', 'SteamLibrary', 'steamapps', 'common', 'Slay the Spire 2'))
    }
    for (const candidate of candidates) {
      const found = await gameInstallAt(candidate)
      if (found) return found
    }
    return null
  })()
  return await gameInstallCache
}

export async function projectDefaults() {
  const gameInstall = await detectGameInstall()
  const info = await detectGameVersionInfo(gameInstall)
  return {
    godotVersion: GODOT_VERSION,
    sdk: GODOT_SDK,
    gameInstall: gameInstall || '',
    defaultParent: path.join(os.homedir(), 'Documents'),
    defaultAuthor: process.env.USERNAME || process.env.USER || 'Author',
    baseLibDir: info.baseLibDir || '',
    ritsuLibDir: info.ritsuLibDir || '',
    baseLibVersion: info.baseLibVersion || '',
    ritsuVersion: info.ritsuVersion || '',
    installedVersion: info.installedVersion || '',
    installedChannel: info.installedChannel || 'stable',
    stableVersion: info.stableVersion || '',
    betaVersion: info.betaVersion || '',
    versions: info.versions || [],
  }
}

function normalizeVersion(value) {
  return String(value ?? '').trim().replace(/^v/i, '')
}

function versionParts(value) {
  return normalizeVersion(value).split(/[.+-]/).slice(0, 3).map((part) => Number.parseInt(part, 10) || 0)
}

export function compareVersions(left, right) {
  const a = versionParts(left)
  const b = versionParts(right)
  for (let index = 0; index < 3; index += 1) {
    if (a[index] !== b[index]) return a[index] - b[index]
  }
  return 0
}

async function readJsonQuiet(file) {
  try {
    const text = (await fs.readFile(file, 'utf8')).replace(/^\uFEFF/, '')
    return JSON.parse(text)
  } catch {
    return null
  }
}

function steamappsRootFor(gameInstall) {
  const parent = path.dirname(path.resolve(gameInstall))
  return path.basename(parent).toLowerCase() === 'common' ? path.dirname(parent) : parent
}

async function findWorkshopSubdir(gameInstall, knownId, marker) {
  const steamapps = steamappsRootFor(gameInstall)
  const workshop = path.join(steamapps, 'workshop', 'content', WORKSHOP_APP_ID)
  const known = path.join(workshop, knownId)
  if (await fs.stat(known).then((stat) => stat.isDirectory()).catch(() => false)) {
    if (marker) {
      const candidate = path.join(known, marker)
      if (await fs.stat(candidate).then(() => true).catch(() => false)) return known
    } else {
      return known
    }
  }
  const entries = await fs.readdir(workshop, { withFileTypes: true }).catch(() => [])
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const candidate = path.join(workshop, entry.name)
    if (!marker) return candidate
    if (await fs.stat(path.join(candidate, marker)).then(() => true).catch(() => false)) return candidate
  }
  return null
}

async function resolveBaseLibDir(gameInstall, override) {
  const candidates = [override, process.env.STS2_BASELIB_DIR, DEFAULT_BASELIB_DIR].filter(Boolean)
  const detected = gameInstall ? await findWorkshopSubdir(gameInstall, BASELIB_WORKSHOP_ID, 'BaseLib/BaseLib.dll') : null
  if (detected) {
    const local = path.join(detected, 'BaseLib')
    if (await isFile(path.join(local, 'BaseLib.dll'))) candidates.push(local)
  }
  for (const candidate of candidates) {
    const resolved = path.resolve(expandHome(candidate))
    if (await isFile(path.join(resolved, 'BaseLib.dll'))) return resolved
  }
  return null
}

async function resolveRitsuLibDir(gameInstall, override) {
  const candidates = [override, process.env.STS2_RITSULIB_DIR, DEFAULT_RITSULIB_DIR].filter(Boolean)
  const detected = gameInstall ? await findWorkshopSubdir(gameInstall, RITSULIB_WORKSHOP_ID, 'compat') : null
  if (detected) candidates.push(detected)
  for (const candidate of candidates) {
    const resolved = path.resolve(expandHome(candidate))
    const compat = path.join(resolved, 'compat')
    if (await fs.stat(compat).then((stat) => stat.isDirectory()).catch(() => false)) return resolved
  }
  return null
}

function betaKeyFromAcf(text) {
  return /"BetaKey"\s+"([^"]*)"/i.exec(String(text ?? ''))?.[1]?.trim() || ''
}

/**
 * Detect installed game version, beta branch and the RitsuLib compatibility
 * targets. The public-beta build is the "beta" channel; the highest older
 * compatibility target is the stable channel when the installed build is beta.
 */
export async function detectGameVersionInfo(gameInstall, options = {}) {
  const info = {
    installedVersion: '',
    installedChannel: 'stable',
    stableVersion: '',
    betaVersion: '',
    versions: [],
    baseLibDir: '',
    baseLibVersion: '',
    ritsuLibDir: '',
    ritsuVersion: '',
    ritsuVersions: [],
  }
  if (!gameInstall) return info
  const release = await readJsonQuiet(path.join(gameInstall, 'release_info.json'))
  info.installedVersion = normalizeVersion(release?.version)
  const steamapps = steamappsRootFor(gameInstall)
  const acf = await fs.readFile(path.join(steamapps, 'appmanifest_2868840.acf'), 'utf8').catch(() => '')
  const betaKey = betaKeyFromAcf(acf)
  info.installedChannel = betaKey ? 'beta' : 'stable'
  info.baseLibDir = await resolveBaseLibDir(gameInstall, options.baseLibDir) || ''
  info.ritsuLibDir = await resolveRitsuLibDir(gameInstall, options.ritsuLibDir) || ''
  if (info.baseLibDir) {
    const manifest = await readJsonQuiet(path.join(info.baseLibDir, 'BaseLib.json'))
    info.baseLibVersion = normalizeVersion(manifest?.version) || ''
  }
  if (info.ritsuLibDir) {
    const manifest = await readJsonQuiet(path.join(info.ritsuLibDir, 'mod_manifest.json'))
    info.ritsuVersion = normalizeVersion(manifest?.version) || ''
  }
  const compat = info.ritsuLibDir ? path.join(info.ritsuLibDir, 'compat') : null
  const compatVersions = compat
    ? (await fs.readdir(compat, { withFileTypes: true }).catch(() => []))
      .filter((entry) => entry.isDirectory() && /^\d+\.\d+\.\d+$/.test(entry.name))
      .map((entry) => entry.name)
    : []
  info.ritsuVersions = [...new Set(compatVersions)].sort((a, b) => compareVersions(b, a))
  const versions = [...new Set([info.installedVersion, ...info.ritsuVersions].filter(Boolean))]
    .sort((a, b) => compareVersions(b, a))
  if (info.installedChannel === 'beta') {
    info.betaVersion = info.installedVersion || versions[0] || ''
    info.stableVersion = versions.find((version) => version !== info.betaVersion) || info.betaVersion
  } else {
    info.stableVersion = info.installedVersion || versions[0] || ''
    info.betaVersion = versions.find((version) => version !== info.stableVersion) || info.stableVersion
  }
  info.versions = versions.map((version) => ({
    version,
    channel: version === info.betaVersion ? 'beta' : version === info.stableVersion ? 'stable' : 'past',
    installed: version === info.installedVersion,
  }))
  return info
}

function slnContent(modId) {
  const guid = crypto.randomUUID().toUpperCase()
  return `Microsoft Visual Studio Solution File, Format Version 12.00
# Visual Studio 2012
Project("{FAE04EC0-301F-11D3-BF4B-00C04F79EFBC}") = "${modId}", "${modId}.csproj", "{${guid}}"
EndProject
Global
\tGlobalSection(SolutionConfigurationPlatforms) = preSolution
\t\tDebug|Any CPU = Debug|Any CPU
\t\tExportDebug|Any CPU = ExportDebug|Any CPU
\t\tExportRelease|Any CPU = ExportRelease|Any CPU
\tEndGlobalSection
\tGlobalSection(ProjectConfigurationPlatforms) = postSolution
\t\t{${guid}}.Debug|Any CPU.ActiveCfg = Debug|Any CPU
\t\t{${guid}}.Debug|Any CPU.Build.0 = Debug|Any CPU
\t\t{${guid}}.ExportDebug|Any CPU.ActiveCfg = ExportDebug|Any CPU
\t\t{${guid}}.ExportDebug|Any CPU.Build.0 = ExportDebug|Any CPU
\t\t{${guid}}.ExportRelease|Any CPU.ActiveCfg = ExportRelease|Any CPU
\t\t{${guid}}.ExportRelease|Any CPU.Build.0 = ExportRelease|Any CPU
\tEndGlobalSection
EndGlobal
`
}

function projectGodot(displayName, modId) {
  return `; Engine configuration file.
; Generated by StS2 Creation Studio for Godot ${GODOT_VERSION} Mono.

config_version=5

[application]

config/name=${csString(displayName)}
config/features=PackedStringArray("4.5", "C#", "Mobile")
config/icon="res://icon.svg"

[dotnet]

project/assembly_name=${csString(modId)}

[rendering]

renderer/rendering_method="mobile"
`
}

function libraryReferenceItems({ library, baseLibDir, ritsuLibDir, gameVersion }) {
  const references = []
  if (library === 'base') {
    references.push(
      `    <Reference Include="BaseLib">\n      <HintPath>${xmlEscape(path.join(baseLibDir, 'BaseLib.dll'))}</HintPath>\n      <Private>false</Private>\n    </Reference>`,
      `    <Reference Include="BaseLibCompatibilityHelper">\n      <HintPath>${xmlEscape(path.join(baseLibDir, 'BaseLibCompatibilityHelper.dll'))}</HintPath>\n      <Private>false</Private>\n    </Reference>`,
    )
  } else if (library === 'ritsu') {
    const compat = path.join(ritsuLibDir, 'compat', gameVersion)
    const shared = path.join(ritsuLibDir, 'shared')
    for (const [name, file] of [
      ['STS2-RitsuLib', path.join(compat, 'STS2-RitsuLib.dll')],
      ['STS2-RitsuLib.Runtime', path.join(compat, 'STS2-RitsuLib.Runtime.dll')],
      ['STS2-RitsuLib.Shared', path.join(shared, 'STS2-RitsuLib.Shared.dll')],
      ['STS2-RitsuLib.Ui', path.join(shared, 'STS2-RitsuLib.Ui.dll')],
      ['STS2-RitsuLib.Settings', path.join(shared, 'STS2-RitsuLib.Settings.dll')],
    ]) {
      references.push(`    <Reference Include="${name}">\n      <HintPath>${xmlEscape(file)}</HintPath>\n      <Private>false</Private>\n    </Reference>`)
    }
  }
  return references.join('\n')
}

function csprojContent({ modId, namespace, gameInstall, library, gameVersion, baseLibDir, ritsuLibDir }) {
  const packages = library === 'none'
    ? ''
    : `    <PackageReference Include="Alchyr.Sts2.ModAnalyzers" Version="${MOD_ANALYZERS_VERSION}" />\n`
  const libraryReferences = libraryReferenceItems({ library, baseLibDir, ritsuLibDir, gameVersion })
  return `<Project Sdk="${GODOT_SDK}">
  <PropertyGroup>
    <TargetFramework>net9.0</TargetFramework>
    <ImplicitUsings>true</ImplicitUsings>
    <LangVersion>13.0</LangVersion>
    <AllowUnsafeBlocks>true</AllowUnsafeBlocks>
    <EnableDynamicLoading>true</EnableDynamicLoading>
    <RootNamespace>${xmlEscape(namespace)}</RootNamespace>
    <AssemblyName>${xmlEscape(modId)}</AssemblyName>
    <Sts2Dir>${xmlEscape(gameInstall)}</Sts2Dir>
    <Sts2DataDir>$(Sts2Dir)\\data_sts2_windows_x86_64</Sts2DataDir>
    <Sts2GameVersion>${xmlEscape(gameVersion)}</Sts2GameVersion>
    <PlatformTarget>x64</PlatformTarget>
    <RunPostBuildEvent>OnBuildSuccess</RunPostBuildEvent>
  </PropertyGroup>
  <ItemGroup>
    <Reference Include="0Harmony">
      <HintPath>$(Sts2DataDir)\\0Harmony.dll</HintPath>
      <Private>false</Private>
    </Reference>
    <Reference Include="sts2">
      <HintPath>$(Sts2DataDir)\\sts2.dll</HintPath>
      <Private>false</Private>
    </Reference>
  </ItemGroup>
  <ItemGroup>
${packages}${libraryReferences}
  </ItemGroup>
  <ItemGroup>
    <AdditionalFiles Include="${xmlEscape(modId)}/localization/zhs/*.json" />
  </ItemGroup>
  <Target Name="PostBuild" AfterTargets="PostBuildEvent">
    <MakeDir Directories="$(Sts2Dir)\\mods\\$(MSBuildProjectName)" />
    <Copy SourceFiles="$(TargetPath)" DestinationFolder="$(Sts2Dir)\\mods\\$(MSBuildProjectName)" />
    <Copy SourceFiles="$(MSBuildProjectDirectory)\\${xmlEscape(modId)}.json" DestinationFolder="$(Sts2Dir)\\mods\\$(MSBuildProjectName)" />
  </Target>
</Project>
`
}

function mainFileContent(modId, namespace) {
  return `using Godot;
using HarmonyLib;
using MegaCrit.Sts2.Core.Logging;
using MegaCrit.Sts2.Core.Modding;

namespace ${namespace}.Script;

[ModInitializer(nameof(Initialize))]
public partial class MainFile : Node
{
    public const string ModId = ${csString(modId)};

    public static readonly MegaCrit.Sts2.Core.Logging.Logger Logger = new(ModId, LogType.Generic);

    public static void Initialize()
    {
        new Harmony(ModId).PatchAll();
    }
}
`
}

function modJson({ modId, displayName, author, description, version, library, gameVersion, baseLibVersion, ritsuVersion }) {
  const dependencies = library === 'base'
    ? [{ id: 'BaseLib', min_version: `v${normalizeVersion(baseLibVersion || '3.4.9')}` }]
    : library === 'ritsu'
      ? [{ id: 'STS2-RitsuLib', min_version: ritsuVersion || '0.6.16' }]
      : []
  return {
    id: modId,
    name: displayName,
    author,
    description,
    version,
    has_pck: true,
    has_dll: true,
    min_game_version: gameVersion || MIN_GAME_VERSION,
    dependencies,
    affects_gameplay: true,
  }
}

function iconSvg(displayName) {
  const initials = [...displayName.replace(/[^\p{L}\p{N}]/gu, '')].slice(0, 2).join('').toUpperCase() || 'M'
  return `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128">
  <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7c6cff"/><stop offset="1" stop-color="#3f8cff"/></linearGradient></defs>
  <rect width="128" height="128" rx="26" fill="url(#g)"/>
  <text x="64" y="82" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-size="48" font-weight="700" fill="#fff">${xmlEscape(initials)}</text>
</svg>
`
}

function readmeContent({ displayName, modId, namespace, library, gameVersion, gameInstall, baseLibDir, ritsuLibDir }) {
  const libraryLabel = library === 'base' ? 'BaseLib' : library === 'ritsu' ? 'RitsuLib' : 'None'
  return `# ${displayName}

Godot ${GODOT_VERSION} Mono mod project for Slay the Spire 2, created by StS2 Creation Studio.

- Mod ID: \`${modId}\`
- Root namespace: \`${namespace}\`
- Base library: \`${libraryLabel}\`
- Target game version: \`${gameVersion}\`
- Game install: \`${gameInstall}\`
${library === 'base' ? `- BaseLib references: \`${baseLibDir}\`` : ''}
${library === 'ritsu' ? `- RitsuLib references: \`${ritsuLibDir}\\compat\\${gameVersion}\`` : ''}

## Open

Open \`project.godot\` with Godot ${GODOT_VERSION} Mono, then build the C# solution.

## Layout

- \`Script/MainFile.cs\` — mod initializer
- \`${modId}/localization/zhs/\` — localization
- \`${modId}/images/\` — card, power and relic art
- \`${modId}.json\` — mod manifest

## Build

The project copies the built DLL and manifest to \`<Sts2Dir>/mods/${modId}\`.
If the game is installed elsewhere, edit \`Sts2Dir\` in \`${modId}.csproj\`.
`
}

function gitignoreContent() {
  return `.godot/
bin/
obj/
.vs/
.idea/
*.user
*.suo
export_presets.cfg
`
}

async function writeFiles(root, files) {
  for (const [relative, content] of Object.entries(files)) {
    const absolute = path.join(root, ...relative.split('/'))
    await fs.mkdir(path.dirname(absolute), { recursive: true })
    await fs.writeFile(absolute, content, 'utf8')
  }
}

/**
 * Create a new Godot 4.5.1 Mono mod project.
 *
 * The target folder must not contain files. Files are written into a temporary
 * sibling and moved into place only after every write succeeds.
 */
export async function createGodotProject(input = {}) {
  const parentDir = path.resolve(expandHome(input.parentDir))
  const modId = sanitizeModId(input.modId)
  const namespace = sanitizeNamespace(input.namespace, modId)
  const folderName = sanitizeFolder(input.folderName, modId)
  const displayName = safeDisplayName(input.name || input.displayName || modId)
  const author = String(input.author ?? '').trim() || 'Author'
  const description = String(input.description ?? '').trim() || 'Created with StS2 Creation Studio.'
  const version = sanitizeVersion(input.version)
  const library = ['none', 'base', 'ritsu'].includes(input.library) ? input.library : 'none'
  const gameInstall = await gameInstallAt(input.gameInstall) || await detectGameInstall()
  if (!gameInstall) {
    throw new ProjectScaffoldError(
      'mod-studio/game-install-required',
      'Slay the Spire 2 installation not found. Set the game folder (the one containing data_sts2_windows_x86_64/sts2.dll) before creating a mod project.',
    )
  }
  const versionInfo = await detectGameVersionInfo(gameInstall, {
    baseLibDir: input.baseLibDir,
    ritsuLibDir: input.ritsuLibDir,
  })
  let gameVersion = versionInfo.installedVersion || versionInfo.betaVersion || MIN_GAME_VERSION
  if (library === 'base') {
    if (!versionInfo.baseLibDir) throw new ProjectScaffoldError('mod-studio/baselib-missing', 'BaseLib DLL directory was not found. Install BaseLib in the Steam Workshop or set its folder.')
    gameVersion = versionInfo.betaVersion || gameVersion
    if (!versionInfo.baseLibDir || !await isFile(path.join(versionInfo.baseLibDir, 'BaseLib.dll'))) {
      throw new ProjectScaffoldError('mod-studio/baselib-missing', `BaseLib.dll not found in ${versionInfo.baseLibDir}`)
    }
  } else if (library === 'ritsu') {
    if (!versionInfo.ritsuLibDir) throw new ProjectScaffoldError('mod-studio/ritsulib-missing', 'RitsuLib directory was not found. Install RitsuLib in the Steam Workshop or set its folder.')
    const requested = normalizeVersion(input.gameVersion)
    const available = versionInfo.ritsuVersions || []
    gameVersion = requested || versionInfo.installedVersion || available[0] || ''
    if (!gameVersion || !available.includes(gameVersion)) {
      throw new ProjectScaffoldError('mod-studio/game-version-unavailable', `RitsuLib has no compatibility target for game version ${gameVersion || '(empty)'}. Available: ${available.join(', ') || 'none'}`)
    }
    const compatDir = path.join(versionInfo.ritsuLibDir, 'compat', gameVersion)
    if (!await isFile(path.join(compatDir, 'STS2-RitsuLib.dll'))) {
      throw new ProjectScaffoldError('mod-studio/ritsulib-version-missing', `RitsuLib compatibility assemblies are missing for ${gameVersion}.`)
    }
  } else {
    gameVersion = versionInfo.installedVersion || gameVersion
  }
  const parentStat = await fs.stat(parentDir).catch(() => null)
  if (!parentStat?.isDirectory()) throw new ProjectScaffoldError('mod-studio/parent-not-found', `Parent folder not found: ${parentDir}`)
  const target = path.join(parentDir, folderName)
  const forbidden = input.forbiddenRoot ? path.resolve(input.forbiddenRoot) : null
  if (forbidden && (inside(forbidden, target) || inside(target, forbidden))) {
    throw new ProjectScaffoldError('mod-studio/read-only-source', 'The new mod project must be outside the game source project.')
  }
  const existing = await fs.stat(target).catch(() => null)
  if (existing) {
    const entries = existing.isDirectory() ? await fs.readdir(target) : []
    if (!existing.isDirectory() || entries.length > 0) {
      throw new ProjectScaffoldError('mod-studio/target-not-empty', `Target folder is not empty: ${target}`)
    }
  }

  const temporary = path.join(parentDir, `.${folderName}.${crypto.randomUUID().replace(/-/g, '').slice(0, 10)}.tmp`)
  const files = {
    'project.godot': projectGodot(displayName, modId),
    [`${modId}.csproj`]: csprojContent({
      modId, namespace, gameInstall, library, gameVersion,
      baseLibDir: versionInfo.baseLibDir, ritsuLibDir: versionInfo.ritsuLibDir,
    }),
    [`${modId}.json`]: `${JSON.stringify(modJson({
      modId, displayName, author, description, version, library, gameVersion,
      baseLibVersion: versionInfo.baseLibVersion, ritsuVersion: versionInfo.ritsuVersion,
    }), null, 2)}\n`,
    'icon.svg': iconSvg(displayName),
    'README.md': readmeContent({
      displayName, modId, namespace, library, gameVersion, gameInstall,
      baseLibDir: versionInfo.baseLibDir, ritsuLibDir: versionInfo.ritsuLibDir,
    }),
    '.gitignore': gitignoreContent(),
    'Script/MainFile.cs': mainFileContent(modId, namespace),
    [`${modId}/localization/zhs/cards.json`]: '{}\n',
    [`${modId}/localization/zhs/relics.json`]: '{}\n',
    [`${modId}/localization/zhs/powers.json`]: '{}\n',
    [`${modId}/localization/zhs/characters.json`]: '{}\n',
    [`${modId}/localization/zhs/potions.json`]: '{}\n',
    [`${modId}/localization/zhs/events.json`]: '{}\n',
    [`${modId}/localization/zhs/enchantments.json`]: '{}\n',
    [`${modId}/localization/zhs/.gitkeep`]: '',
    [`${modId}/images/card_portraits/.gitkeep`]: '',
    [`${modId}/images/powers/.gitkeep`]: '',
    [`${modId}/images/relics/.gitkeep`]: '',
  }
  if (input.createSolution !== false) files[`${modId}.sln`] = slnContent(modId)
  if (input.createGitIgnore === false) delete files['.gitignore']

  try {
    await fs.mkdir(temporary, { recursive: false })
    await writeFiles(temporary, files)
    if (existing) await fs.rmdir(target)
    await fs.rename(temporary, target)
  } catch (error) {
    await fs.rm(temporary, { recursive: true, force: true }).catch(() => {})
    throw error
  }

  return {
    root: target,
    modId,
    name: displayName,
    namespace,
    library,
    gameInstall,
    gameVersion,
    stableVersion: versionInfo.stableVersion,
    betaVersion: versionInfo.betaVersion,
    baseLibDir: versionInfo.baseLibDir,
    baseLibVersion: versionInfo.baseLibVersion,
    ritsuLibDir: versionInfo.ritsuLibDir,
    ritsuVersion: versionInfo.ritsuVersion,
    ritsuVersions: versionInfo.ritsuVersions,
    godotVersion: GODOT_VERSION,
    files: Object.keys(files),
  }
}
