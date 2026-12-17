import test from 'node:test'
import assert from 'node:assert/strict'
import {EventEmitter} from 'node:events'
import {mkdtemp,mkdir,realpath,writeFile,rename,link} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {GODOT_VERSION} from '../../../scaffold.js'
import {createGodotEditor,discoverGodot} from '../src/godot-editor.mjs'
import {workflowFixture} from './fixtures.mjs'

// Test stand-in for the PE file and its version resource. Never executable.
const filename=v=>'Godot_v'+v+'-stable_mono_win64.exe'
async function install(dir,version=GODOT_VERSION){
 const file=join(dir,filename(version))
 const bytes=Buffer.alloc(8192)
 bytes.write('MZ')
 bytes.writeUInt32LE(128,0x3c)
 bytes.write('PE',128)
 bytes.write('ProductVersion\0'+version+'.stable.mono.official\0',7000,'utf16le')
 await mkdir(join(dir,'GodotSharp/Api/Debug'),{recursive:true})
 await mkdir(join(dir,'GodotSharp/Tools'),{recursive:true})
 await writeFile(join(dir,'GodotSharp/Tools/GodotTools.dll'),'test')
 await writeFile(join(dir,'GodotSharp/Api/Debug/GodotSharpEditor.dll'),'test')
 await writeFile(file,bytes)
 return file
}

async function fixture(fail=false){
 const home=await realpath(await mkdtemp(join(tmpdir(),'studio-godot-')))
 const root=join(home,'当前 工程 & 1'),modId='Test',dir=join(home,'Godot .NET')
 await mkdir(root)
 const marker=join(root,'project.godot')
 await writeFile(marker,'; project\r\nconfig_version=5\r\n')
 const executable=await install(dir)
 const calls=[]
 let guards=0
 const editor=createGodotEditor({
  checkExcluded:()=>{},findFolders:async()=>({dirs:[dir],trustedDirectory:true}),
  spawnEditor:(...args)=>{
   const child=new EventEmitter()
   child.unref=()=>{child.detached=true}
   calls.push({args,child})
   queueMicrotask(()=>fail?child.emit('error',Error('EPERM')):child.emit('spawn'))
   return child
  }
 })
 const call=(action,extra={},guard=async()=>{guards++})=>editor({root,modId,guard,
  args:{action:'b2-godot-'+action,projectRoot:root,modId,...extra}})
 const preview=()=>call('preview')
 const launch=(token,extra,guard)=>call('open',{confirmed:true,token,...extra},guard)
 return {dir,executable,root,marker,calls,call,preview,launch,guards:()=>guards}
}

test('Godot host rejects mismatched selection, custom arguments and non-Godot projects',async()=>{
 const {host,project}=await workflowFixture()
 const call=async(extra={})=>host.dispatch('b2-godot-preview',{projectRoot:project,modId:'ExampleMod',...extra})
 assert.equal((await call({projectRoot:project+'2'})).status,409)
 assert.match((await call({modId:'Other'})).body.error.message,/工程/)
 assert.match((await call({args:['--script','bad']})).body.error.message,/自定义/)
 await rename(join(project,'project.godot'),join(project,'backup.godot'))
 assert.match((await call()).body.error.message,/project\.godot/)
})
test('Godot launches the reviewed editor once with literal --editor --path and no shell',async()=>{
 const {preview,launch,calls,dir,root,executable,guards}=await fixture()
 const {token,executable:found,projectRoot}=await preview()
 assert.equal(found,executable)
 assert.equal(projectRoot,root)
 assert.equal(calls.length,0)
 await assert.rejects(launch(token,{confirmed:false}),/确认/)
 await assert.rejects(launch('unreviewed'),/确认/)
 for(const extra of [{executable:'evil.exe'},{args:['--script','bad']},{cwd:root},{path:'other'}])
  await assert.rejects(launch(token,extra),/自定义/)
 const sentinel='STUDIO_PRIVATE_TEST_TOKEN'
 const prior=process.env[sentinel]
 process.env[sentinel]='do-not-forward'
 let requests
 try{requests=await Promise.allSettled([launch(token),launch(token)])}
 finally{if(prior===undefined)delete process.env[sentinel];else process.env[sentinel]=prior}
 assert.equal(requests[0].value.started,true)
 assert.equal(requests[1].status,'rejected')
 await assert.rejects(launch(token),/确认/)
 assert.equal(guards(),2)
 assert.equal(calls.length,1)
 assert.equal(calls[0].child.detached,true)
 const env=calls[0].args[2].env
 assert.ok(env&&!Object.hasOwn(env,sentinel))
 assert.ok(!Object.keys(env).some(key=>/token|api_key|secret/i.test(key)))
 assert.ok(Object.keys(env).some(key=>/^path$/i.test(key)))
 assert.deepEqual(calls[0].args,[executable,['--editor','--path',root],{
  cwd:dir,env,shell:false,detached:true,windowsHide:false,stdio:'ignore'}])
})
test('Godot rechecks identity, expiry and editor or marker replacements before launch',async t=>{
 const {preview,launch,calls,executable,marker}=await fixture()
 const expired=await preview()
 t.mock.method(Date,'now',()=>Number.MAX_SAFE_INTEGER)
 await assert.rejects(launch(expired.token),/确认/)
 t.mock.restoreAll()
 const changed=await preview()
 await assert.rejects(launch(changed.token,{},async()=>{throw Error('switched')}),/switched/)
 const a=await preview(),b=await preview()
 await assert.rejects(launch(a.token),/确认/)
 await writeFile(marker,'config_version=5\n; changed')
 await assert.rejects(launch(b.token),/变化/)
 const c=await preview()
 await writeFile(executable,'not an editor')
 await assert.rejects(launch(c.token),/变化/)
 await assert.rejects(preview(),/未找到/)
 assert.equal(calls.length,0)
})
test('Godot discovery refuses unpinned, console, renamed binaries, project-local installs and exclusions',async()=>{
 const {preview,dir,root,executable}=await fixture()
 await install(join(root,'Godot'))
 await assert.rejects(discoverGodot(root,{dirs:[dir]},()=>{}),/未找到/)
 const discover=(dirs,deny=()=>{})=>discoverGodot(root,{dirs,trustedDirectory:true},deny)
 await assert.rejects(discover([join(root,'Godot')]),/未找到/)
 await assert.rejects(discover([dir],()=>{throw Error('excluded')}),/未找到/)
 await rename(executable,executable.replace('.exe','_console.exe'))
 await assert.rejects(preview(),/未找到/)
 await writeFile(executable,'MZ random executable')
 await assert.rejects(preview(),/未找到/)
})
test('Godot rejects hard-linked binaries',async t=>{
 const {preview,dir,executable}=await fixture()
 try{await link(executable,join(dir,'other.exe'))}catch(e){
  if(e.code==='EPERM')return t.skip('Hard-link creation denied in sandbox')
  throw e
 }
 await assert.rejects(preview(),/未找到/)
})
test('Godot reports a spawn error and requires another preview before retry',async()=>{
 const {preview,launch,calls}=await fixture(true)
 const {token}=await preview()
 await assert.rejects(launch(token),/无法启动/)
 await assert.rejects(launch(token),/确认/)
 assert.equal(calls.length,1)
})
