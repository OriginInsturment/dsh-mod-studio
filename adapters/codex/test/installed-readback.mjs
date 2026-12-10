import assert from 'node:assert/strict'
import {lstat,readFile,readdir,mkdir,realpath} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import path from 'node:path'
import {Client} from '@modelcontextprotocol/sdk/client/index.js'
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js'
import {readConfig} from '../src/config.mjs'
import {studioVersion} from '../src/branding.mjs'

async function canonical(p){
 try{return await realpath(p)}catch(e){
   const parent=path.dirname(p)
   if(e.code!=='ENOENT'||parent===p)throw e
   return path.join(await canonical(parent),path.basename(p))
 }
}
export async function verifyEmptyData(dir,protectedPaths=[]){
 assert.ok(dir&&path.isAbsolute(dir),'Supply a fresh absolute verification directory')
 const destination=await canonical(path.resolve(dir))
 for(const protectedPath of protectedPaths){
   const profile=await canonical(path.resolve(protectedPath))
   const rel=path.relative(profile,destination)
   if(!rel||(!path.isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+path.sep)))throw Error('Cannot use the user profile for verification')
 }
 try{
   const info=await lstat(dir)
   assert.ok(info.isDirectory()&&!info.isSymbolicLink())
   assert.deepEqual(await readdir(dir),[],'Refusing a non-empty verification directory')
 }catch(e){if(e.code!=='ENOENT')throw e}
}
async function list(dir){
 const result=[]
 async function visit(name){
   for(const item of await readdir(path.join(dir,name),{withFileTypes:true})){
     const file=path.join(name,item.name)
     if(item.isSymbolicLink())throw Error('Unexpected link '+file)
     if(item.isDirectory())await visit(file)
     else if(item.isFile())result.push(file)
     else throw Error('Unexpected file '+file)
   }
 }
 await visit('')
 return result.sort()
}
export async function verifyFiles(source,installed){
 const files=await list(source)
 assert.deepEqual(await list(installed),files)
 for(const file of files){
   const [a,b]=await Promise.all([source,installed].map(d=>readFile(path.join(d,file))))
   assert.ok(a.equals(b),'Mismatched plugin asset '+file)
 }
 return files.length
}
async function main(root,dir){
 assert.ok(root&&path.isAbsolute(root))
 const matchedFiles=await verifyFiles(fileURLToPath(new URL('../dist/plugin/',import.meta.url)),root)
 const json=async f=>JSON.parse((await readFile(path.join(root,f),'utf8')).replace(/^\uFEFF/,''))
 const {version}=await json('plugin.json')
 assert.equal(version,studioVersion)
 const config=(await json('mcp.json')).mcpServers['creation-studio']
 assert.equal(config.command,'node')
 assert.equal(config.env?.STUDIO_EXCLUDED_ROOTS,'[]')
 const original=await readConfig({env:config.env||{},argv:config.args.slice(1)})
 const protectedPaths=[original.data,path.join(original.workspace,'studio-data')]
 await verifyEmptyData(dir,protectedPaths)
 await mkdir(dir,{recursive:true})
 await verifyEmptyData(dir,protectedPaths)
 const client=new Client({name:'installed-studio-check',version:'1.0.0'})
 const args=config.args.map(x=>x.replaceAll('$'+'{PLUGIN_ROOT}',root))
 const transport=new StdioClientTransport({command:process.execPath,args:[...args,'--data',dir],cwd:root,env:{...config.env,STUDIO_DATA:dir},stderr:'pipe'})
 try{
   await client.connect(transport)
   const tools=(await client.listTools()).tools
   assert.equal(tools.length,5)
   const status=await client.callTool({name:'mod_studio',arguments:{action:'status'}})
   const selectedProject=status.structuredContent.data.project
   assert.equal(selectedProject,null)
   const uri=tools.find(t=>t.name==='open_creation_studio')._meta.ui.resourceUri
   assert.equal(uri,'ui://dsh-mod-studio/v'+version+'/panel.html')
   const page=await client.readResource({uri})
   assert.ok(page.contents[0].text.includes('杀戮尖塔2创作台'))
   assert.equal(client.getServerVersion().version,version)
   console.log(JSON.stringify({version,tools:tools.map(t=>t.name),uri,selectedProject,matchedFiles}))
 }finally{await client.close()}
}
if(path.resolve(process.argv[1]||'')===fileURLToPath(import.meta.url))await main(process.argv[2],process.argv[3])
