import { createServer } from 'node:http'
import { mkdtemp, readFile, writeFile, mkdir } from 'node:fs/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'
import path from 'node:path'
import os from 'node:os'
import { build } from 'esbuild'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'

const here = fileURLToPath(new URL('./', import.meta.url))
const playwrightPath = process.env.PLAYWRIGHT_MODULE
if (!playwrightPath) throw new Error('Set PLAYWRIGHT_MODULE to an installed playwright index.mjs.')
const { chromium } = await import(pathToFileURL(playwrightPath))
const workspace = await mkdtemp(path.join(os.tmpdir(), 'studio-ui-'))
await mkdir(path.join(workspace, 'ExampleProject'))
await writeFile(path.join(workspace, 'ExampleProject', 'project.godot'), 'config_version=5\n')
await writeFile(path.join(workspace, 'ExampleProject', 'ExampleProject.csproj'), '<Project><PropertyGroup><RootNamespace>ExampleProject</RootNamespace></PropertyGroup></Project>')
await writeFile(path.join(workspace, 'ExampleProject', 'ExampleProject.json'), '{"id":"ExampleProject","name":"Example Project","dependencies":[{"id":"STS2-RitsuLib"}]}')
await mkdir(path.join(workspace, 'GameSource'))
await writeFile(path.join(workspace, 'GameSource', 'project.godot'), 'config_version=5\n')
const client = new Client({ name: 'studio-ui-test', version: '1.0.0' })
await client.connect(new StdioClientTransport({ command: process.execPath, args: [path.join(here, 'dist/plugin/server.mjs'), '--workspace', workspace], stderr: 'pipe' }))
const html = (await client.readResource({ uri: 'ui://dsh-mod-studio/panel.html' })).contents[0].text
const token = crypto.randomUUID()
const hostSource = [
  "import { AppBridge, PostMessageTransport } from '@modelcontextprotocol/ext-apps/app-bridge'",
  "const frame = document.getElementById('app')",
  "const bridge = new AppBridge(null, {name:'Studio verification host',version:'1.0.0'}, {serverTools:{},updateModelContext:{}}, {hostContext:{locale:'zh-CN',theme:'dark',displayMode:'fullscreen'}})",
  "bridge.oncalltool = async params => { const response = await fetch('/tool', {method:'POST',headers:{'content-type':'application/json','x-studio-test':" + JSON.stringify(token) + "},body:JSON.stringify(params)}); return response.json() }",
  "bridge.onupdatemodelcontext = async () => ({})",
  "bridge.oninitialized = () => { window.studioReady=true; bridge.sendToolInput({arguments:{}}); bridge.sendToolResult({content:[],structuredContent:{ready:true}}) }",
  "await bridge.connect(new PostMessageTransport(frame.contentWindow, frame.contentWindow))",
  "frame.src='/panel'",
].join('\n')
const bundle = await build({ stdin: { contents: hostSource, resolveDir: here }, write: false, bundle: true, format: 'esm', platform: 'browser' })
const server = createServer(async (request, response) => {
  try {
    if (request.url === '/') { response.setHeader('content-type', 'text/html'); response.end('<!doctype html><html><body style="margin:0"><iframe id="app" style="width:100%;height:100vh;border:0"></iframe><script type="module" src="/host.js"></script></body></html>'); return }
    if (request.url === '/host.js') { response.setHeader('content-type', 'text/javascript'); response.end(bundle.outputFiles[0].text); return }
    if (request.url === '/panel') { response.setHeader('content-type', 'text/html'); response.end(html); return }
    if (request.url === '/tool' && request.method === 'POST' && request.headers['x-studio-test'] === token) {
      let body = ''
      for await (const chunk of request) { body += chunk; if (body.length > 10 * 1024 * 1024) throw new Error('Request too large') }
      response.setHeader('content-type', 'application/json')
      response.end(JSON.stringify(await client.callTool(JSON.parse(body))))
      return
    }
    response.writeHead(404).end()
  } catch (error) { response.writeHead(500).end(error.message) }
})
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
const browser = await chromium.launch({ channel: 'msedge', headless: true })
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
page.setDefaultTimeout(10000)
const errors = []
page.on('pageerror', error => errors.push(error.message))
const artifacts = path.join(here, '.test-artifacts')
await mkdir(artifacts, { recursive: true })
try {
  await page.goto('http://127.0.0.1:' + server.address().port)
  await page.waitForFunction(() => window.studioReady === true)
  const frame = page.frameLocator('#app')
  await frame.getByRole('button', { name: '选择源码目录', exact: true }).click()
  await frame.getByRole('button', { name: 'GameSource', exact: true }).click()
  await frame.getByRole('button', { name: '选择当前目录', exact: true }).click()
  await frame.getByRole('button', { name: '新建 Godot 工程', exact: true }).waitFor()
  await page.screenshot({ path: path.join(artifacts, 'studio-wide.png'), fullPage: true })
  await frame.getByRole('button', { name: '选择工程目录', exact: true }).click()
  await frame.getByRole('button', { name: 'ExampleProject', exact: true }).click()
  await frame.getByRole('button', { name: '选择当前目录', exact: true }).click()
  await frame.getByRole('button', { name: '卡牌库', exact: true }).waitFor()
  const shared = await client.callTool({ name: 'mod_studio', arguments: { action: 'status' } })
  if (shared.structuredContent.data.project.root !== path.join(workspace, 'ExampleProject')) throw new Error('Model and UI do not share the selected project.')
  const settingsReply = page.waitForResponse(response => response.url().endsWith('/tool') && response.request().postDataJSON()?.arguments?.action === 'project-settings')
  await frame.getByRole('button', { name: '保存工程设置', exact: true }).click()
  const savedSettings = await (await settingsReply).json()
  if (savedSettings.isError) throw new Error('Rendered project settings did not save: ' + JSON.stringify(savedSettings.structuredContent))
  await page.screenshot({ path: path.join(artifacts, 'studio-project.png'), fullPage: true })
  await page.setViewportSize({ width: 440, height: 900 })
  await page.screenshot({ path: path.join(artifacts, 'studio-narrow.png'), fullPage: true })
  await frame.getByRole('button', { name: '新建 Godot 工程', exact: true }).click()
  await frame.getByRole('dialog').waitFor()
  if (errors.length) throw new Error(errors.join('\n'))
  const report = { passed: true, bridge: 'official AppBridge + real stdio MCP', checks: ['original source setup and empty studio', 'workspace directory picker', 'loaded project and model share state', 'new project dialog', 'wide/narrow render'], errors }
  await writeFile(path.join(artifacts, 'ui-report.json'), JSON.stringify(report, null, 2))
  console.log(JSON.stringify(report))
} catch (error) {
  await page.screenshot({ path: path.join(artifacts, 'studio-failure.png'), fullPage: true })
  console.error(JSON.stringify({ errors, frames: await Promise.all(page.frames().map(async frame => ({ url: frame.url(), text: (await frame.locator('body').innerText().catch(() => '')).slice(0, 1800) }))) }))
  throw error
} finally {
  await browser.close()
  await new Promise(resolve => server.close(resolve))
  await client.close()
}

