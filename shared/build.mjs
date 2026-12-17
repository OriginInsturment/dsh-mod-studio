import {cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile} from 'node:fs/promises'
import {createRequire} from 'node:module'
import path from 'node:path'
import os from 'node:os'
import {adapter, core, root, verifyPin, verifyVersions, verifyDependencies} from './checks.mjs'
import {transformClient} from '../adapters/codex/src/transform-client.mjs'
import {transformScaffold} from '../adapters/codex/src/project-layout.mjs'
import {transformServer} from '../adapters/codex/src/transform-server.mjs'
import {studioName} from '../adapters/codex/src/branding.mjs'

const deps = createRequire(path.join(adapter,'package.json'))
const src = path.join(adapter,'src')
const read = file => readFile(file,'utf8')
const css = async files => (await Promise.all(files.map(file => read(path.join(src,file))))).join('\n')

async function styles() {
  const legacy = await css(['shell/game-card.css','theme.css','shell/character.css','shell/content.css',
    'shell/design.css','shell/release.css','shell/workflows.css','shell/layout.css','shell/project.css'])
  const prototype = await css(['shell/prototype-source.css'])
  const extras = (await readdir(path.join(src,'shell'))).filter(f=>/^proto-.*\.css$/.test(f)).sort()
  const bindings = await css(extras.map(f=>'shell/'+f))
  return (extra='') => '@layer dsh,legacy,prototype,bindings;\n@layer legacy{'+legacy+'}\n@layer prototype{'+prototype+'}\n@layer bindings{'+bindings+extra+'}'
}

// Both packagers receive the same read-only transform, resolved in memory.
// There is no .build directory to race with a different build or workspace.
function panelFactory(source) {
  return version => ({
    name:'studio-shared-panel',
    setup(builder) {
      builder.onResolve({filter:/^studio:panel-upstream$/},()=>({path:'panel-upstream.mjs',namespace:'studio'}))
      builder.onLoad({filter:/.*/,namespace:'studio'},()=>({
        contents:source.replaceAll('__STUDIO_VERSION_SLOT__',version),loader:'js',resolveDir:src
      }))
      builder.onLoad({filter:/[\\/]branding\.mjs$/},args=> {
        if(path.normalize(args.path)!==path.join(src,'branding.mjs')) return
        return {contents:'export const studioName='+JSON.stringify(studioName)+', studioVersion='+JSON.stringify(version),loader:'js'}
      })
    }
  })
}

export async function withShared(use) {
  const {codex} = verifyVersions()
  const pin = verifyPin()
  const dependencies = verifyDependencies()
  const {build} = deps('esbuild')
  const catalog = await read(path.join(adapter,'knowledge/sts2-index.md'))
  const topics = ['sts2-index','sts2-guide',...Array.from(catalog.matchAll(/\((sts2-t\d{3})\.md\)/g),m=>m[1])]
  if(topics.length<3 || new Set(topics).size!==topics.length) throw Error('Invalid knowledge index')
  const transformed = transformClient(await read(path.join(root,'client.js')),topics,catalog,'__STUDIO_VERSION_SLOT__')
  if (transformed.split('__STUDIO_VERSION_SLOT__').length!==3) throw Error('Unexpected panel version bindings')
  const panelForVersion = panelFactory(transformed)
  const scratch = await mkdtemp(path.join(os.tmpdir(),'studio-shared-'))
  const vendor = path.join(scratch,'vendor')
  try {
    await mkdir(vendor)
    for (const file of [...core,'package.json','assets','knowledge','bin','LICENSE','NOTICE.md']) {
      if(file!=='index.js') await cp(path.join(root,file),path.join(vendor,file),{recursive:true})
    }
    await cp(path.join(adapter,'assets/frames'),path.join(vendor,'assets/frames'),{recursive:true})
    for (const topic of topics) {
      const file = 'knowledge/'+topic+'.md'
      await cp(path.join(adapter,file),path.join(vendor,file))
    }
    await writeFile(path.join(vendor,'scaffold.js'),transformScaffold(await read(path.join(root,'scaffold.js'))))
    await writeFile(path.join(vendor,'index.js'),transformServer(await read(path.join(root,'index.js')),topics))
    return await use({vendor,build,pin,dependencies,themeCss:await styles(),panelForVersion,panelPlugin:panelForVersion(codex),codexVersion:codex})
  } finally {
    await rm(scratch,{recursive:true,force:true})
  }
}
