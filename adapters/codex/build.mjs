import { readFile, writeFile, mkdir, cp, rm, readdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { build } from 'esbuild'
import { transformClient } from './src/transform-client.mjs'
import { transformServer } from './src/transform-server.mjs'
import { studioName } from './src/branding.mjs'

const here = fileURLToPath(new URL('./', import.meta.url))
const sourceRoot = path.resolve(here, '../..')
const outputIndex = process.argv.indexOf('--out-dir')
const outputRoot = outputIndex < 0 ? path.join(here, 'dist') : process.argv[outputIndex + 1]
if (!outputRoot || !path.isAbsolute(outputRoot)) throw new Error('--out-dir must be an absolute path.')
const output = path.join(outputRoot, 'plugin')
const json = value => JSON.stringify(value, null, 2) + '\n'
const source = JSON.parse((await readFile(path.join(here, 'upstream.json'), 'utf8')).replace(/^\uFEFF/, ''))
for (const [file, hash] of Object.entries(source.files)) {
  const content = (await readFile(path.join(sourceRoot, file), 'utf8')).replace(/\r\n/g, '\n')
  if (createHash('sha256').update(content).digest('hex') !== hash) throw new Error('Upstream source changed: ' + file + '. Review and update the pinned source before building.')
}
const workspaceIndex = process.argv.indexOf('--workspace')
const workspace = workspaceIndex < 0 ? null : process.argv[workspaceIndex + 1]
if (workspaceIndex >= 0 && (!workspace || !path.isAbsolute(workspace))) throw new Error('--workspace must be an absolute path.')
await mkdir(path.join(here, '.build'), { recursive: true })
await mkdir(output, { recursive: true })
const catalog = await readFile(path.join(here, 'knowledge/sts2-index.md'), 'utf8')
const topics = ['sts2-index', 'sts2-guide', ...Array.from(catalog.matchAll(/\((sts2-t\d{3})\.md\)/g), m => m[1])]
if (topics.length < 3 || new Set(topics).size !== topics.length) throw Error('Invalid knowledge index')
const transformed = transformClient(await readFile(path.join(sourceRoot, 'client.js'), 'utf8'), topics,catalog)
await writeFile(path.join(here, '.build', 'panel-upstream.mjs'), transformed.replace("from './client-bridge.mjs'", "from '../src/client-bridge.mjs'").replaceAll("from './shell/", "from '../src/shell/"))
const panel = await build({ entryPoints: [path.join(here, 'src/panel.mjs')], bundle: true, write: false, platform: 'browser', format: 'iife', target: 'es2022', define: { 'process.env.NODE_ENV': '"production"' } })
const javascript = panel.outputFiles[0].text.replace(/<\/script/gi, '<\\/script')
const legacyCss = (await Promise.all(['src/shell/game-card.css','src/theme.css','src/shell/character.css','src/shell/content.css','src/shell/design.css','src/shell/release.css','src/shell/workflows.css','src/shell/layout.css','src/shell/project.css'].map(file=>readFile(path.join(here,file),'utf8')))).join('\n')
const prototypeCss=await readFile(path.join(here,'src/shell/prototype-source.css'),'utf8')
const extra=(await readdir(path.join(here,'src/shell'))).filter(x=>/^proto-.*\.css$/.test(x)).sort()
const bindings=(await Promise.all(extra.map(f=>readFile(path.join(here,'src/shell',f),'utf8')))).join('\n')
const themeCss='@layer dsh,legacy,prototype,bindings;\n@layer legacy{'+legacyCss+'}\n@layer prototype{'+prototypeCss+'}\n@layer bindings{'+bindings+'}'
await writeFile(path.join(output, 'panel.html'),
  '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + studioName + '</title><style>' + themeCss + '</style></head><body><main id="studio"></main><script>' + javascript + '</script></body></html>')
await build({ entryPoints: [path.join(here, 'src/main.mjs')], outfile: path.join(output, 'server.mjs'), bundle: true, platform: 'node', format: 'esm', target: 'node22', external: ['./vendor/*'], banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" } })
for (const entry of ['index.js', 'client.js', 'semantic.js', 'design.js', 'scaffold.js', 'docx.js', 'package.json', 'assets', 'knowledge', 'bin', 'LICENSE', 'NOTICE.md']) {
  await cp(path.join(sourceRoot, entry), path.join(output, 'vendor', entry), { recursive: true })
}
await cp(path.join(here,'assets/frames'),path.join(output,'vendor/assets/frames'),{recursive:true})
for (const topic of topics) {
  await cp(path.join(here, 'knowledge', topic + '.md'), path.join(output, 'vendor/knowledge', topic + '.md'))
}
await writeFile(path.join(output, 'vendor', 'index.js'), transformServer(await readFile(path.join(sourceRoot, 'index.js'), 'utf8'), topics))
for (const entry of ['plugin.json', 'LICENSE', 'NOTICE.md', 'upstream.json']) {
  const origin = entry === 'plugin.json' || entry === 'upstream.json' ? here : sourceRoot
  await cp(path.join(origin, entry), path.join(output, entry))
}
const pluginRootToken = '$' + '{PLUGIN_ROOT}'
await mkdir(path.join(output, 'assets'), { recursive: true })
await cp(path.join(here, 'assets', 'cards.svg'), path.join(output, 'assets', 'cards.svg'))
await rm(path.join(output, 'assets', 'cards.png'), { force: true })
const args = [pluginRootToken + '/server.mjs', ...(workspace ? ['--workspace', workspace] : [])]
await writeFile(path.join(output, 'mcp.json'), json({ $schema: 'https://agent-plugins.org/schemas/1.0.0/mcp.schema.json', mcpServers: { 'creation-studio': { type: 'stdio', command: 'node', args, cwd: pluginRootToken } } }))
const marketplace = JSON.parse(await readFile(path.join(here, 'marketplace.json'), 'utf8'))
await mkdir(path.join(outputRoot, '.agents', 'plugins'), { recursive: true })
await writeFile(path.join(outputRoot, '.agents', 'plugins', 'marketplace.json'), json(marketplace))
console.log('Built self-contained Codex plugin: ' + output)

