import { readFile, writeFile, mkdir, cp, rm, readdir } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'
import path from 'node:path'
import os from 'node:os'

const here = fileURLToPath(new URL('./', import.meta.url))
// Native DSH release number. The Codex adapter keeps its own 1.1.x numbering, so
// every version string in the bundled panel is rewritten to this value.
const VERSION = '1.1.6'
const adapter = path.resolve(here, '..', 'codex')
const baselineIndex = process.argv.indexOf('--baseline')
const baseline = baselineIndex >= 0
  ? path.resolve(process.argv[baselineIndex + 1])
  : path.resolve(process.env.STUDIO_BASELINE || path.join(adapter, 'dist', 'plugin'))
const { build } = await import(pathToFileURL(path.join(adapter, 'node_modules/esbuild/lib/main.js')).href)

const work = path.join(here, '.work')
await rm(work, { recursive: true, force: true })
await mkdir(work, { recursive: true })
const base = path.join(work, 'package')
if (baseline.toLowerCase().endsWith('.tgz')) {
  execFileSync('tar', ['-xzf', baseline, '-C', work])
} else {
  await cp(baseline, base, { recursive: true })
}
const outRoot = path.join(here, 'out')
const out = path.join(outRoot, 'package')
await rm(outRoot, { recursive: true, force: true })
await mkdir(out, { recursive: true })

const json = value => JSON.stringify(value, null, 2) + '\n'
const read = file => readFile(file, 'utf8')

// 1. Data root indirection: the vendored engine resolves its home lazily from one shared module.
await writeFile(path.join(out, 'data-root.mjs'),
  `// Shared studio data root. Set by index.js before the vendored engine is imported.\nlet root = ''\nexport function studioDataRoot() { return root }\nexport function setStudioDataRoot(value) { root = value }\n`)
const vendorRoot = path.join(base, 'vendor')
await cp(vendorRoot, path.join(out, 'vendor'), { recursive: true })
const vendorIndexPath = path.join(out, 'vendor', 'index.js')
let vendorIndex = await read(vendorIndexPath)
const studioImport = "import {studioDataRoot} from '../data-root.mjs'"
const patchedResolveHome = /function resolveHome\(\)\s*\{\s*return studioDataRoot\(\)\s*\}/
// resolveHome() has no nested braces in either engine shape (session.data, or the
// DSH_HOME lookup the Codex adapter ships). Matching the whole braced body keeps
// the patch from running past the function into the constants that follow it.
const resolveHomeBody = /function resolveHome\(\)\s*\{[^{}]*\}/
// A native release ships an already-patched engine, so this step must be
// idempotent. Only the known shapes are accepted; anything else fails the build
// instead of running a broad replacement that could delete engine code.
if (!vendorIndex.includes(studioImport)) {
  const before = vendorIndex
  if (vendorIndex.includes("import {session} from '../session.mjs'")) {
    vendorIndex = vendorIndex.replace("import {session} from '../session.mjs'", studioImport)
  } else if (resolveHomeBody.test(vendorIndex)) {
    // Codex engine resolving DSH_HOME itself: only the shared import is missing.
    vendorIndex = studioImport + '\n' + vendorIndex
  } else {
    throw new Error('Unrecognised vendor engine: no resolveHome() to redirect')
  }
  if (vendorIndex === before) throw new Error('Data root import did not apply to the vendor engine')
}
const resolveHomeCount = (vendorIndex.match(resolveHomeBody) || []).length
if (resolveHomeCount !== 1) throw new Error(`Expected exactly one resolveHome(), found ${resolveHomeCount}`)
vendorIndex = vendorIndex.replace(resolveHomeBody, 'function resolveHome() { return studioDataRoot() }')
if (!patchedResolveHome.test(vendorIndex)) throw new Error('Vendor resolveHome() is not redirected to the studio data root')
// Guard against a patch that consumed the constants that follow resolveHome().
for (const marker of ["const HOME = path.join(resolveHome(), 'mod-studio')", 'const FRAMES_DIR = fileURLToPath(', 'const GLOBAL_STATE = path.join(HOME']) {
  if (!vendorIndex.includes(marker)) throw new Error('Vendor patch removed engine constant: ' + marker)
}
await writeFile(vendorIndexPath, vendorIndex)
execFileSync(process.execPath, ['--check', vendorIndexPath], { stdio: ['ignore', 'ignore', 'pipe'] })

// 2. Host bridge: the Codex adapter host without Codex-only globals or preview restrictions.
const hostSourcePath = path.join(adapter, 'src', 'host.mjs')
const hostSource = (await read(hostSourcePath)).replace(/\r\n/g, '\n')
let hostPatched = hostSource.replace('  process.env.DSH_HOME = dataRoot\n', '')
if (hostPatched === hostSource) throw new Error('Host patch did not apply')
// The agent `defaults` action must advertise the studio workspace the guards actually accept.
const defaultsAnchor = '  const result = await tool.execute(args, { signal: new AbortController().signal })\n'
if (!hostPatched.includes(defaultsAnchor)) throw new Error('Agent defaults anchor missing')
hostPatched = hostPatched.replace(defaultsAnchor, defaultsAnchor + `  if (args.action === 'defaults' && result?.data) {
    result.data = { ...result.data, defaultParent: workspaceRoot }
    result.text = String(result.text || '').replace(/^Default parent:.*$/m, 'Default parent: ' + workspaceRoot)
  }
`)
const hostBuild = await build({
  stdin: { contents: hostPatched, resolveDir: path.join(adapter, 'src'), sourcefile: 'host.mjs', loader: 'js' },
  bundle: true, write: false, format: 'esm', platform: 'node', target: 'node22', minify: true,
  external: ['./data-root.mjs'],
})
await writeFile(path.join(out, 'host.js'), hostBuild.outputFiles[0].text)

// 3. Client bridge shim that speaks to the native DSH connection route.
await cp(path.join(here, 'src', 'shim.mjs'), path.join(work, 'shim.mjs'))
await cp(path.join(here, 'src', 'client-template.js'), path.join(work, 'client-template.js'))

// 4. Panel page markup: same 1.1.0 stylesheets as the Codex release build.
const css = await Promise.all(['src/shell/game-card.css', 'src/theme.css', 'src/shell/character.css', 'src/shell/content.css', 'src/shell/design.css', 'src/shell/release.css', 'src/shell/workflows.css', 'src/shell/layout.css', 'src/shell/project.css']
  .map(file => read(path.join(adapter, file))))
const prototypeCss = await read(path.join(adapter, 'src', 'shell', 'prototype-source.css'))
const extras = (await readdir(path.join(adapter, 'src', 'shell'))).filter(name => /^proto-.*\.css$/.test(name)).sort()
const bindings = (await Promise.all(extras.map(file => read(path.join(adapter, 'src', 'shell', file))))).join('\n')
// DSH 的面板比原宿主窄一档；头部动作按钮保持单行，避免「工程」被挤成竖排。
const dshBindings = '\n.ms2-headerActions .btn,.ms2-headerActions .pt-menu>button{white-space:nowrap}'
const themeCss = '@layer dsh,legacy,prototype,bindings;\n@layer legacy{' + css.join('\n') + '}\n@layer prototype{' + prototypeCss + '}\n@layer bindings{' + bindings + dshBindings + '}'
const page = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>杀戮尖塔2创作台</title><style>${themeCss}</style></head><body><main id="studio"></main></body></html>`
if (!page.includes('id="studio"')) throw new Error('Panel page is missing its root element')

// 5. Panel bundle: the real 1.1.0 interface bound to the native shim.
const ui = await build({
  entryPoints: [path.join(adapter, 'src', 'panel.mjs')],
  alias: { '@modelcontextprotocol/ext-apps': path.join(work, 'shim.mjs') },
  bundle: true, write: false, platform: 'browser', format: 'iife', target: 'es2022', minify: true, charset: 'utf8',
  define: { 'process.env.NODE_ENV': '"production"' },
  logLevel: 'warning',
})
let uiText = ui.outputFiles[0].text
  // The Codex adapter may ship ahead of the native version, so strip any tester suffix.
  .replace(/[vV]?\d+\.\d+\.\d+-codex-t\d+/g, text => (text[0] === 'v' || text[0] === 'V') ? 'v' + VERSION : VERSION)
if (uiText.includes('codex-t')) throw new Error('Codex-only version badge remained in the panel bundle')
for (const previous of ['1.1.0', '1.1.1', '1.1.2', '1.1.3']) {
  if (previous === VERSION) continue
  uiText = uiText.replaceAll('v' + previous, 'v' + VERSION).replaceAll(previous, VERSION)
}
if (!uiText.includes('已发送到宿主聊天。')) throw new Error('AI transfer status string missing')
uiText = uiText.replaceAll('已发送到宿主聊天。', '已放入新对话草稿，请在对话里确认发送。')
const client = (await read(path.join(work, 'client-template.js')))
  .replace('/*HTML*/', () => JSON.stringify(page))
  .replace('/*BUNDLE*/', () => uiText.replace(/<\/script/gi, '<\\/script'))
await writeFile(path.join(out, 'client.js'), client)

// 6. Host entry.
await cp(path.join(here, 'src', 'entry.mjs'), path.join(out, 'index.js'))

// 7. Manifest, patch, display metadata.
await writeFile(path.join(out, 'package.json'), json({
  name: 'dsh-mod-studio',
  version: VERSION,
  private: true,
  type: 'module',
  description: `杀戮尖塔2创作台 ${VERSION}：真实工程、只读源码、预览写入、编译、编辑器、AI 上下文与 Git/发布。`,
  license: 'MIT',
  exports: { '.': './index.js', './client': './client.js', './icon': './icon.svg', './locale/*.json': './locale/*.json' },
  engines: { dsh: '>=0.2.1', node: '>=22' },
  files: ['index.js', 'host.js', 'client.js', 'data-root.mjs', 'vendor', 'cordis.patch.yml', 'locale/*.json', 'docs', 'icon.svg', 'LICENSE', 'NOTICE.md', 'THIRD-PARTY-NOTICES.txt'],
  dsh: { bundle: { patch: './cordis.patch.yml' }, client: { platform: 'web', immediately: true, inject: ['@deepseek-ai/dsh-client-ui-layout'] } },
}))
await writeFile(path.join(out, 'cordis.patch.yml'), "- insert:\n    - id: mod-studio\n      name: dsh-mod-studio\n")
await mkdir(path.join(out, 'locale'), { recursive: true })
await writeFile(path.join(out, 'locale', 'zh.json'), json({ meta: { title: '杀戮尖塔2创作台', description: '在 DSH 中打开真实 Godot 模组工程：编辑预设、预览并写入 C# 与本地化，挂载只读源码、编译与打开编辑器。' } }))
await writeFile(path.join(out, 'locale', 'en.json'), json({ meta: { title: 'Slay the Spire 2 Creation Studio', description: 'Work on real Godot mod projects inside DSH: edit presets, preview and write C# and localization, mount read-only game source, compile and open editors.' } }))
await cp(path.join(here, 'docs'), path.join(out, 'docs'), { recursive: true }).catch(() => {})
for (const name of ['LICENSE', 'NOTICE.md', 'THIRD-PARTY-NOTICES.txt', 'icon.svg']) {
  await cp(path.join(base, name), path.join(out, name)).catch(() => {})
}
for (const [from, to] of [['assets/cards.svg', 'icon.svg'], ['LICENSE', 'LICENSE'], ['NOTICE.md', 'NOTICE.md']]) {
  await cp(path.join(adapter, from), path.join(out, to)).catch(() => {})
}
await cp(path.join(adapter, 'release', 'THIRD-PARTY-NOTICES.txt'), path.join(out, 'THIRD-PARTY-NOTICES.txt'))
await mkdir(path.join(out, 'docs'), { recursive: true })
await cp(path.join(here, 'docs', 'DETAIL.md'), path.join(out, 'docs', 'DETAIL.md'))
for (const optional of ['README.md', 'session.mjs']) await rm(path.join(out, optional), { force: true })

const archive = path.join(outRoot, `dsh-mod-studio-${VERSION}.tgz`)
execFileSync('tar', ['-czf', archive, '-C', outRoot, 'package'])
console.log(JSON.stringify({ out, archive, pageBytes: page.length, clientBytes: client.length, hostBytes: hostBuild.outputFiles[0].text.length }, null, 2))
