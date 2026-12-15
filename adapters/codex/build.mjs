import { readFile, writeFile, mkdir, cp, rm } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { withShared } from '../../shared/build.mjs'
import { adapter as here, root as sourceRoot } from '../../shared/checks.mjs'
import { studioName } from './src/branding.mjs'

export async function buildCodex({outputRoot, shared, workspace}) {
  if (!outputRoot || !path.isAbsolute(outputRoot)) throw new Error('--out-dir must be an absolute path.')
  if (workspace !== undefined && (!workspace || !path.isAbsolute(workspace))) throw new Error('--workspace must be an absolute path.')
  const {build, vendor, panelPlugin} = shared
  const output = path.join(outputRoot, 'plugin')
  const json = value => JSON.stringify(value, null, 2) + '\n'
  await mkdir(output, { recursive: true })
  const panel = await build({ entryPoints: [path.join(here, 'src/panel.mjs')], plugins:[panelPlugin],
    bundle: true, write: false, platform: 'browser', format: 'iife', target: 'es2022', define: { 'process.env.NODE_ENV': '"production"',__STUDIO_CLI_RECOGNITION__:'true',__STUDIO_IMPLEMENTATION__:'true',__STUDIO_DESKTOP_AI__:'true' } })
  const javascript = panel.outputFiles[0].text.replace(/<\/script/gi, '<\\/script')
  const themeCss=shared.themeCss()
  await writeFile(path.join(output, 'panel.html'),
    '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + studioName + '</title><style>' + themeCss + '</style></head><body><main id="studio"></main><script>' + javascript + '</script></body></html>')
  const server = await build({ entryPoints: [path.join(here, 'src/main.mjs')], write:false, bundle: true, platform: 'node', format: 'esm', target: 'node22', external: ['./vendor/*'], define:{__STUDIO_DESKTOP_AI__:'true'}, banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" } })
  await writeFile(path.join(output,'server.mjs'),server.outputFiles[0].contents)
  await cp(vendor,path.join(output,'vendor'),{recursive:true})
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
  return output
}

// Preserve the existing local install command. The dual packager never uses
// this default or binds the recipient's workspace inside portable artifacts.
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args=process.argv.slice(2)
  const options={}
  for (let i=0;i<args.length;i+=2) {
    if (!['--workspace','--out-dir'].includes(args[i]) || !args[i+1]) throw Error('Expected --workspace or --out-dir and an absolute path')
    options[args[i]]=args[i+1]
  }
  const outputRoot=options['--out-dir']??path.join(here,'dist')
  const result=await withShared(shared=>buildCodex({outputRoot,shared,workspace:options['--workspace']}))
  console.log('Built self-contained Codex plugin: '+result)
}

