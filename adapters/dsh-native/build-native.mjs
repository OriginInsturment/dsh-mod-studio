import { cp, mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { gzipSync } from 'node:zlib'
import path from 'node:path'

const here = fileURLToPath(new URL('./', import.meta.url))
const root = path.resolve(here, '../..')
const adapter = path.join(root, 'adapters', 'codex')
const read = file => readFile(file, 'utf8')
const json = value => JSON.stringify(value, null, 2) + '\n'

function inject(source, anchor, value) {
  if (source.split(anchor).length !== 2) throw Error('Expected one native build anchor: ' + anchor)
  return source.replace(anchor, () => value)
}

// Only the copy in this package is redirected. The shared engine retains its
// original home lookup and can be used by another host in the same build.
async function nativeVendor(out, vendor) {
  await cp(vendor, path.join(out, 'vendor'), { recursive: true })
  await writeFile(path.join(out, 'data-root.mjs'), [
    'let root',
    "export function studioDataRoot() { if (!root) throw Error('Studio data root not set'); return root }",
    '// The cached vendor binds HOME when first imported. Never mix two data directories.',
    'export function setStudioDataRoot(value) {',
    "  if (root && root !== value) throw Error('创作台数据目录已改变，请重启 DSH 后再打开。')",
    '  root = value',
    '}',
    '',
  ].join('\n'))
  const file = path.join(out, 'vendor', 'index.js')
  const source = await read(file)
  const homes = source.match(/function resolveHome\(\)\s*\{[^{}]*\}/g) || []
  if (homes.length !== 1 || !homes[0].includes('process.env.DSH_HOME')) {
    throw Error('Expected a single shared vendor resolveHome() using DSH_HOME.')
  }
  const redirected = "import { studioDataRoot } from '../data-root.mjs'\n" +
    source.replace(homes[0], 'function resolveHome() { return studioDataRoot() }')
  for (const marker of ["const HOME = path.join(resolveHome(), 'mod-studio')", 'const FRAMES_DIR = fileURLToPath(', 'const GLOBAL_STATE = path.join(HOME']) {
    if (!redirected.includes(marker)) throw Error('Missing vendor engine constant: ' + marker)
  }
  await writeFile(file, redirected)
  execFileSync(process.execPath, ['--check', file], { windowsHide: true })
}

async function nativeClient(shared, version) {
  // DSH 的面板较窄；头部动作按钮保持单行，避免「工程」被挤成竖排。
  const css = shared.themeCss('\n.ms2-headerActions .btn,.ms2-headerActions .pt-menu>button{white-space:nowrap}')
  const page = '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>杀戮尖塔2创作台</title><style>' + css + '</style></head><body><main id="studio"></main></body></html>'
  const ui = await shared.build({
    entryPoints: [path.join(adapter, 'src', 'panel.mjs')],
    alias: { '@modelcontextprotocol/ext-apps': path.join(here, 'src', 'shim.mjs') },
    plugins: [shared.panelForVersion(version)],
    bundle: true, write: false, platform: 'browser', format: 'iife', target: 'es2022', minify: true, charset: 'utf8',
    define: { __STUDIO_DSH_RECOGNITION__:'true', __STUDIO_IMPLEMENTATION__:'true', __STUDIO_CLI_RECOGNITION__:'true', 'process.env.NODE_ENV': '"production"' },
  })
  const bundle = ui.outputFiles[0].text
  if (!bundle.includes('v' + version) || bundle.includes('codex-t')) throw Error('Unexpected native panel version.')
  if (!bundle.includes('已放入新对话草稿')) throw Error('Missing native draft status.')
  const template = await read(path.join(here, 'src', 'client-template.js'))
  return inject(inject(template, '/*HTML*/', JSON.stringify(page)), '/*BUNDLE*/', bundle.replace(/<\/script/gi, '<\\/script'))
}

async function metadata(out, version) {
  const manifest = {
    name: 'dsh-mod-studio', version, private: true, type: 'module',
    description: '杀戮尖塔2创作台 ' + version + '：真实工程、只读源码、预览写入、编译、编辑器、AI 上下文与 Git/发布。',
    license: 'MIT',
    exports: { '.': './index.js', './client': './client.js', './icon': './icon.svg', './locale/*.json': './locale/*.json' },
    engines: { dsh: '>=0.2.1', node: '>=22' },
    files: ['index.js', 'host.js', 'client.js', 'data-root.mjs', 'cordis.patch.yml', 'vendor', 'locale/*.json', 'docs', 'icon.svg', 'LICENSE', 'NOTICE.md', 'THIRD-PARTY-NOTICES.txt'],
    dsh: { bundle: { patch: './cordis.patch.yml' }, client: { platform: 'web', immediately: true, inject: ['@deepseek-ai/dsh-client-ui-layout'] } },
  }
  await writeFile(path.join(out, 'package.json'), json(manifest))
  await writeFile(path.join(out, 'cordis.patch.yml'), "- insert:\n    - id: mod-studio\n      name: dsh-mod-studio\n")
  await mkdir(path.join(out, 'locale'))
  await writeFile(path.join(out, 'locale', 'zh.json'), json({ meta: { title: '杀戮尖塔2创作台', description: '在 DSH 中打开真实 Godot 模组工程：编辑预设、预览并写入 C# 与本地化，挂载只读源码、编译与打开编辑器。' } }))
  await writeFile(path.join(out, 'locale', 'en.json'), json({ meta: { title: 'Slay the Spire 2 Creation Studio', description: 'Work on real Godot mod projects inside DSH: edit presets, preview and write C# and localization, mount read-only game source, compile and open editors.' } }))
  await cp(path.join(here, 'docs', 'DETAIL.md'), path.join(out, 'docs', 'DETAIL.md'))
  for (const file of ['LICENSE', 'NOTICE.md', 'icon.svg']) await cp(path.join(root, file), path.join(out, file))

  // Keep all license texts. Only adapt the cover and artifact paths; the
  // common dependency notice is a superset of what the native shim bundles.
  const notices = await read(path.join(adapter, 'release', 'THIRD-PARTY-NOTICES.txt'))
  const body = notices.replace(/^Creation Studio for Codex .+$/m, 'Creation Studio for native DSH ' + version + ' — Third-party notices')
    .replace(/^Bundled JavaScript dependencies .+$/m, 'Shared JavaScript dependency notices (superset). Native DSH bundles UI dependencies in client.js and uses a local shim instead of MCP.')
    .replaceAll('plugin/vendor/', 'vendor/').replaceAll('plugin/NOTICE.md', 'NOTICE.md').replaceAll('plugin/LICENSE', 'LICENSE')
  if (body.includes('codex-t') || !body.includes('native DSH ' + version)) throw Error('Unexpected third-party notice header.')
  await writeFile(path.join(out, 'THIRD-PARTY-NOTICES.txt'), body)
}

// Sorted members, stable mtimes, numeric ownership and a timestamp-free gzip
// header make repeated builds on the same machine byte-for-byte comparable.
async function pack(outRoot, out, archive) {
  const members = (await readdir(out, { recursive: true, withFileTypes: true }))
    .filter(entry => entry.isFile())
    .map(entry => path.relative(outRoot, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'))
    .sort()
  const tar = execFileSync('tar', ['-cf', '-', '--format=ustar', '--mtime', '@946684800', '--numeric-owner', ...members],
    { cwd: outRoot, windowsHide: true, maxBuffer: 64 * 1024 * 1024 })
  await writeFile(archive, gzipSync(tar), { flag: 'wx' })
}

export async function buildNative({ outRoot, shared, version }) {
  if (!path.isAbsolute(outRoot) || !path.isAbsolute(shared.vendor)) throw Error('Native build paths must be absolute.')
  if (!/^\d+\.\d+\.\d+(?:-native-t\d+)?$/.test(version)) throw Error('Invalid native DSH version.')
  await mkdir(outRoot, { recursive: true })
  if ((await readdir(outRoot)).length) throw Error('Refusing to overwrite a nonempty native output directory.')
  const out = path.join(outRoot, 'package')
  const archive = path.join(outRoot, 'dsh-mod-studio-' + version + '.tgz')
  await mkdir(out)
  await nativeVendor(out, shared.vendor)
  await shared.build({
    entryPoints: [path.join(here, 'src', 'native-host.mjs')], outfile: path.join(out, 'host.js'),
    bundle: true, format: 'esm', platform: 'node', target: 'node22', minify: true,
  })
  await writeFile(path.join(out, 'client.js'), await nativeClient(shared, version))
  const entry = await read(path.join(here, 'src', 'entry.mjs'))
  await writeFile(path.join(out, 'index.js'), inject(entry, '__DSH_VERSION__', version))
  await metadata(out, version)
  await pack(outRoot, out, archive)
  return { out, archive }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.length > 2) throw Error('Native builds no longer accept --baseline or other arguments. Run node scripts/studio.mjs build dsh.')
  execFileSync(process.execPath, ['scripts/studio.mjs', 'build', 'dsh'], { cwd: root, stdio: 'inherit', windowsHide: true })
}
