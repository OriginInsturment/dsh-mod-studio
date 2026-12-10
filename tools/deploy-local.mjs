import { execFileSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

// The Creation Studio profile installs the plugin from a packed tarball
// (`"dsh-mod-studio": "file:.../dist/dsh-mod-studio-<version>.tgz"`), so copying
// files into node_modules is not enough: the version the profile reports, and the
// package it reinstalls from, both come from that tarball.
//
//   node tools/deploy-local.mjs           # pack only, print the install command
//   node tools/deploy-local.mjs --install # pack, point the profile at it, install
//
// Run this after every change, whether or not it is published.

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const workspace = path.resolve(repo, '..', '..')
const dist = path.join(workspace, 'dist')
const install = process.argv.includes('--install')

const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'))
const version = readJson(path.join(repo, 'package.json')).version

function resolvePnpm() {
  const home = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
  const script = path.join(home, 'dsh-runtimes', 'dsh-primary-runtime', 'dependencies', 'pnpm', 'bin', 'pnpm.mjs')
  if (fs.existsSync(script)) return { command: process.execPath, prefix: [script] }
  return { command: 'pnpm', prefix: [] }
}

const pnpmBin = resolvePnpm()
const pnpm = (args, cwd) => execFileSync(pnpmBin.command, [...pnpmBin.prefix, ...args], {
  cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
})

fs.mkdirSync(dist, { recursive: true })
const packOutput = pnpm(['pack', '--pack-destination', dist], repo)
const packedLine = packOutput.split(/\r?\n/).map((line) => line.trim()).filter((line) => line.endsWith('.tgz')).pop()
const plain = packedLine ? path.resolve(repo, packedLine) : path.join(dist, `dsh-mod-studio-${version}.tgz`)
if (!fs.existsSync(plain)) throw new Error(`pack did not produce ${plain}`)

// pnpm skips reinstalling when the dependency spec is unchanged, so two commits
// that keep the same version would leave the profile on stale files. The tarball
// carries a content hash in its own name, which changes the spec every time.
const digest = crypto.createHash('sha256').update(fs.readFileSync(plain)).digest('hex').slice(0, 10)
const tarball = path.join(dist, `dsh-mod-studio-${version}-${digest}.tgz`)
fs.rmSync(tarball, { force: true })
fs.renameSync(plain, tarball)
for (const entry of fs.readdirSync(dist)) {
  if (!entry.startsWith(`dsh-mod-studio-${version}-`)) continue
  if (path.join(dist, entry) === tarball) continue
  fs.rmSync(path.join(dist, entry), { force: true })
}
const size = (fs.statSync(tarball).size / 1024 / 1024).toFixed(2)
console.log(`packed ${path.basename(tarball)} (${size} MiB) for version ${version}`)

if (!install) {
  console.log('')
  console.log('Install it into the profile with one of:')
  console.log(`  plugin_manager install_bundle target=file:${tarball.replace(/\\/g, '/')}`)
  console.log(`  node tools/deploy-local.mjs --install`)
  process.exit(0)
}

const profileDir = process.env.DSH_PROFILE_DIR || path.join(process.env.DSH_HOME || path.join(os.homedir(), '.dsh'), 'profiles', 'desktop')
const profileFile = path.join(profileDir, 'package.json')
if (!fs.existsSync(profileFile)) throw new Error(`profile not found: ${profileFile}`)
const profile = readJson(profileFile)
const spec = `file:${tarball.replace(/\\/g, '/')}`
if (profile.dependencies?.['dsh-mod-studio'] === spec) console.log('profile already points at this tarball')
else {
  profile.dependencies = { ...profile.dependencies, 'dsh-mod-studio': spec }
  fs.writeFileSync(profileFile, `${JSON.stringify(profile, null, 2)}\n`)
  console.log(`profile dependency updated: dsh-mod-studio -> ${spec}`)
}
try {
  pnpm(['install'], profileDir)
} catch (error) {
  console.error(error.stdout || error.stderr || error.message)
  throw new Error('pnpm install failed in the profile')
}

const installed = path.join(profileDir, 'node_modules', 'dsh-mod-studio', 'package.json')
const installedVersion = fs.existsSync(installed) ? readJson(installed).version : '(missing)'
console.log(`profile now has dsh-mod-studio ${installedVersion}`)
if (installedVersion !== version) throw new Error(`version mismatch: repo ${version}, profile ${installedVersion}`)
console.log('reload the Studio page (and restart DSH for host-side changes) to pick it up')

