import { readFile, writeFile, mkdir, cp } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { build } from 'esbuild'
import { transformClient } from './src/transform-client.mjs'
import { studioName, studioIconSvg } from './src/branding.mjs'

const here = fileURLToPath(new URL('./', import.meta.url))
const sourceRoot = path.resolve(here, '../..')
const output = path.join(here, 'dist', 'plugin')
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
const transformed = transformClient(await readFile(path.join(sourceRoot, 'client.js'), 'utf8'))
await writeFile(path.join(here, '.build', 'panel-upstream.mjs'), transformed.replace("from './client-bridge.mjs'", "from '../src/client-bridge.mjs'"))
const panel = await build({ entryPoints: [path.join(here, 'src/panel.mjs')], bundle: true, write: false, platform: 'browser', format: 'iife', target: 'es2022', define: { 'process.env.NODE_ENV': '"production"' } })
const javascript = panel.outputFiles[0].text.replace(/<\/script/gi, '<\\/script')
await writeFile(path.join(output, 'panel.html'),
  '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + studioName + '</title><style>html,body,#studio{margin:0;width:100%;min-height:740px;background:#101117;color:#ececf1;font:14px system-ui}*{box-sizing:border-box}body{overflow:auto}a{color:inherit}</style></head><body><main id="studio"></main><script>' + javascript + '</script></body></html>')
await build({ entryPoints: [path.join(here, 'src/main.mjs')], outfile: path.join(output, 'server.mjs'), bundle: true, platform: 'node', format: 'esm', target: 'node22', external: ['./vendor/*'], banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" } })
for (const entry of ['index.js', 'client.js', 'semantic.js', 'design.js', 'scaffold.js', 'package.json', 'assets', 'knowledge', 'bin', 'LICENSE', 'NOTICE.md']) {
  await cp(path.join(sourceRoot, entry), path.join(output, 'vendor', entry), { recursive: true })
}
for (const entry of ['plugin.json', 'LICENSE', 'NOTICE.md', 'upstream.json']) {
  const origin = entry === 'plugin.json' || entry === 'upstream.json' ? here : sourceRoot
  await cp(path.join(origin, entry), path.join(output, entry))
}
const pluginRootToken = '$' + '{PLUGIN_ROOT}'
await mkdir(path.join(output, 'assets'), { recursive: true })
await writeFile(path.join(output, 'assets', 'cards.svg'), studioIconSvg + '\n')
const args = [pluginRootToken + '/server.mjs', ...(workspace ? ['--workspace', workspace] : [])]
await writeFile(path.join(output, 'mcp.json'), json({ $schema: 'https://agent-plugins.org/schemas/1.0.0/mcp.schema.json', mcpServers: { 'creation-studio': { type: 'stdio', command: 'node', args, cwd: pluginRootToken } } }))
const marketplace = JSON.parse(await readFile(path.join(here, 'marketplace.json'), 'utf8'))
await mkdir(path.join(here, 'dist', '.agents', 'plugins'), { recursive: true })
await writeFile(path.join(here, 'dist', '.agents', 'plugins', 'marketplace.json'), json(marketplace))
console.log('Built self-contained Codex plugin: ' + output)

