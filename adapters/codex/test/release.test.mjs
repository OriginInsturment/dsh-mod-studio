import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, writeFile, readFile, mkdir, rm, link } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { releaseAction } from '../src/release-host.mjs'
import { workflowFixture } from './fixtures.mjs'

async function fixture(t) {
  const root=await mkdtemp(join(tmpdir(),'studio-release-'))
  t.after(()=>rm(root,{recursive:true,force:true}))
  const current={root,project:{root,modId:'Example',modJsonFile:'Example.json',version:'0.1.0',library:'base'}}
  await writeFile(join(root,'Example.json'),JSON.stringify({id:'Example',version:'0.1.0',name:'Example'}))
  const call=(action,args={})=>releaseAction(root,'studio-'+action,{projectRoot:root,...args},current)
  const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8',windowsHide:true}).trim()
  async function init(){
    const none=await call('git-status')
    assert.equal(none.repo,false)
    await call('git-init',{confirm:true,revision:none.revision})
    git('config','user.name','Fixture')
    git('config','user.email','local@example.invalid')
    return call('git-status')
  }
  return {root,call,git,current,init}
}
test('only explicitly selected files enter the local commit, with literal pathspecs',async t=>{
  const {root,call,git,init}=await fixture(t)
  await writeFile(join(root,'[x].cs'),'sample')
  await writeFile(join(root,'x.cs'),'not selected')
  await writeFile(join(root,'.env'),'private')
  await writeFile(join(root,'credentials.json'),'private')
  const {revision,files}=await init()
  assert.equal(files.some(f=>f.path==='.env'),false)
  assert.equal(files.find(f=>f.path==='credentials.json').selected,false)
  const args={confirm:true,revision,files:['[x].cs'],message:'one'}
  await assert.rejects(call('git-commit',{...args,confirm:false}))
  await assert.rejects(call('git-commit',{...args,files:['../x.cs']}))
  await call('git-commit',args)
  assert.equal(git('ls-tree','-r','--name-only','HEAD'),'[x].cs')
  await assert.rejects(call('git-commit',args))
  const dirty=await call('git-status')
  await assert.rejects(call('git-tag',{confirm:true,revision:dirty.revision,tag:'v0.1.0'}))
})
test('clean tag and remote checks never contact a server automatically',async t=>{
  const {call,git,init}=await fixture(t)
  const state=await init()
  await call('git-commit',{confirm:true,revision:state.revision,files:state.files.map(f=>f.path),message:'first'})
  const {revision}=await call('git-status')
  await assert.rejects(call('git-tag',{confirm:true,revision,tag:'--force'}))
  await call('git-tag',{confirm:true,revision,tag:'v0.1.0'})
  assert.equal(git('tag'),'v0.1.0')
  const latest=await call('git-status')
  for(const url of ['ext::evil','file:///tmp/repo','https://user:password@example.invalid/owner/test.git','--help']){
    await assert.rejects(call('git-link',{confirm:true,revision:latest.revision,url}))
  }
  await call('git-link',{confirm:true,revision:latest.revision,url:'https://example.invalid/owner/test.git'})
  assert.equal((await call('git-status')).remote,'https://example.invalid/owner/test.git')
})
test('reject ambient repository redirects and executable repository configuration',async t=>{
  const {root,call,git,init}=await fixture(t)
  await init()
  git('config','filter.inject.clean','echo bad')
  await assert.rejects(call('git-status'))
  await assert.rejects(call('release-status',{projectRoot:join(root,'other')}))
})
test('release records and version changes validate identity, revision and paths',async t=>{
  const {root,call,current}=await fixture(t)
  const {revision}=await call('release-status')
  const entry={version:'0.1.0',status:'开发中',game:'0.113.0',tested:true,installed:true,tag:'v0.1.0'}
  await call('release-save',{confirm:true,revision,entry})
  const result=await call('release-status')
  assert.equal(result.entries[0].tested,true)
  await assert.rejects(call('release-save',{confirm:true,revision,entry}))
  await assert.rejects(call('release-version',{confirm:true,revision:result.revision,version:'../../bad'}))
  await call('release-version',{confirm:true,revision:result.revision,version:'0.2.0'})
  assert.deepEqual(JSON.parse(await readFile(join(root,'Example.json'),'utf8')),{id:'Example',version:'0.2.0',name:'Example'})
  current.project.modJsonFile='../outside.json'
  await assert.rejects(call('release-version',{confirm:true,revision:result.revision,version:'0.3.0'}))
})
for(const nativeDsh of [false,true])test((nativeDsh?'DSH':'Codex')+' 正式登记锁定实际文件内容，拒绝伪造通过、调试残留与过期清单，草稿不受限',async t=>{
  const {root,call,current}=await fixture(t)
  current.nativeDsh=nativeDsh
  const {revision}=await call('release-status')
  const folder='dist',entry={version:'0.1.0',status:'已发布'}
  const args={revision,confirm:true,folder}
  const check=async()=> (await call('release-check',args)).releaseCheck
  const save=releaseDigest=>call('release-save',{...args,entry,releaseDigest,nativeDsh:true,verified:true})
  assert.equal((await check()).allowed,false)
  await assert.rejects(save('fake'))
  await mkdir(join(root,folder))
  const file=name=>join(root,folder,name)
  await writeFile(file('Example.json'),JSON.stringify({id:'Example',version:'0.1.0',has_dll:true,has_pck:false}))
  await writeFile(file('Example.dll'),'build-1')
  const first=await check()
  assert.equal(first.allowed,true,first.reason)
  await writeFile(file('Example.dll'),'build-2')
  await assert.rejects(save(first.digest),/已变化/)
  const next=await check()
  current.activeTargets=[join(root,folder)]
  await assert.rejects(save(next.digest),/部署/)
  current.activeTargets=[]
  await writeFile(file('TestTools.dll'),'debug')
  await assert.rejects(save(next.digest),/调试/)
  await rm(file('TestTools.dll'))
  await save(next.digest)
  const latest=await call('release-status')
  assert.equal(latest.entries[0].releaseCheck.digest,next.digest)
})

test('宿主禁止通用追加发布记录和无根清单的工坊准备，保留开发记录',async t=>{
  const {host,project,home}=await workflowFixture()
  t.after(()=>rm(home,{recursive:true,force:true}))
  const call=async(action,body={})=>(await host.dispatch(action,{projectRoot:project,...body})).body
  const append=name=>call('project-record-append',{kind:'records',name,entry:{status:'已发布',version:'0.1.0'}})
  assert.match((await append('releases')).error.message,/核对正式包/)
  assert.ok((await append('resolved-issues')).ok)
  await rm(join(project,'ExampleMod.json'))
  await host.agent({action:'open',project})
  assert.match((await call('studio-workshop-prepare',{nativeDsh:true})).error.message,/工程清单/)
  await assert.rejects(readFile(join(project,'.modstudio','records','releases.json')),{code:'ENOENT'})
})

test('工坊从宿主准备独立快照，工程根清单外部变化后旧回执作废',async t=>{
  const {host,project,home}=await workflowFixture()
  t.after(()=>rm(home,{recursive:true,force:true}))
  const manifest={id:'ExampleMod',version:'1.0.0',name:'Example',has_dll:true,has_pck:false}
  const rootJson=join(project,'ExampleMod.json'),previewFile=join(project,'preview.png')
  const contentDir=join(project,'dist'),game=join(home,'mock-game')
  await mkdir(game)
  await writeFile(join(game,'release_info.json'),'{}')
  const cs=join(project,'ExampleMod.csproj')
  await writeFile(cs,(await readFile(cs,'utf8')).replace('</PropertyGroup>','<Sts2Dir>'+game+'</Sts2Dir></PropertyGroup>'))
  await writeFile(rootJson,JSON.stringify(manifest))
  await mkdir(contentDir)
  await writeFile(join(contentDir,'ExampleMod.json'),JSON.stringify(manifest))
  await writeFile(join(contentDir,'ExampleMod.dll'),'release')
  await writeFile(previewFile,'preview')
  await host.agent({action:'open',project})
  const call=async(action,args)=>(await host.dispatch('studio-workshop-'+action,{projectRoot:project,...args})).body
  const r=await call('prepare',{contentDir,previewFile})
  assert.ok(r.ok,r.error?.message)
  assert.equal(await readFile(join(r.uploadFolder,'ExampleMod.dll'),'utf8'),'release')
  await writeFile(rootJson,JSON.stringify({...manifest,version:'2.0.0'}))
  const failed=await call('publish',{confirm:true,preparationId:r.preparationId,vdf:r.vdf})
  assert.equal(failed.ok,false)
  assert.match(failed.error.message,/清单|重新/)
})

test('nested repository requires a fresh explicit choice',async t=>{
  const {root,call,current}=await fixture(t)
  const child=join(root,'child')
  await mkdir(child)
  execFileSync('git',['init','-q'],{cwd:root})
  const nested=(action,args={})=>releaseAction(child,'studio-git-'+action,{projectRoot:child,...args},{...current,root:child,project:{...current.project,root:child}})
  const state=await nested('status')
  assert.ok(state.parent)
  await assert.rejects(nested('init',{confirm:true,revision:state.revision}))
  assert.equal((await call('git-status')).repo,true)
  await writeFile(join(child,'Example.json'),JSON.stringify({id:'Example',version:'0.1.0'}))
  await writeFile(join(child,'child.cs'),'v1')
  await writeFile(join(root,'sibling.cs'),'other')
  execFileSync('git',['config','user.name','Fixture'],{cwd:root})
  execFileSync('git',['config','user.email','local@example.invalid'],{cwd:root})
  const parent=await nested('status',{parentRoot:state.parent})
  assert.deepEqual(parent.files.map(f=>f.path).sort(),['Example.json','child.cs'])
  await assert.rejects(nested('tag',{parentRoot:state.parent,confirm:true,revision:parent.revision,tag:'v1'}))
  await nested('commit',{parentRoot:state.parent,confirm:true,revision:parent.revision,files:['child.cs'],message:'scoped'})
  assert.equal(execFileSync('git',['ls-tree','-r','--name-only','HEAD'],{cwd:root,encoding:'utf8'}).trim(),'child/child.cs')
})
test('an edit after review invalidates a commit even when Git status is unchanged',async t=>{
  const {root,init,call}=await fixture(t)
  await writeFile(join(root,'file.cs'),'v1')
  const s=await init()
  await writeFile(join(root,'file.cs'),'v2 with changes')
  await assert.rejects(call('git-commit',{confirm:true,revision:s.revision,files:['file.cs'],message:'stale'}))
})
test('matching resolved issues and matching compile evidence stay version-specific',async t=>{
  const {root,current,call}=await fixture(t)
  const dir=join(root,'.modstudio','records')
  await mkdir(dir,{recursive:true})
  await writeFile(join(dir,'resolved-issues.json'),JSON.stringify({version:1,entries:['0.1.0','0.2.0'].map(version=>({id:version,version,status:'已解决',title:'sample'}))}))
  current.compile={at:new Date().toISOString(),projectRoot:root,library:'base',modVersion:'0.1.0',passed:true}
  const result=await call('release-status')
  assert.equal(result.issues.length,1)
  assert.equal(result.compile.passed,true)
  current.compile.modVersion='0.2.0'
  assert.equal((await call('release-status')).compile,null)
})
test('redirected refs and manifest links cannot write through the project boundary',async t=>{
  const {root,call,init}=await fixture(t)
  await init()
  const out=await mkdtemp(join(tmpdir(),'release-out-'))
  t.after(()=>rm(out,{recursive:true,force:true}))
  await writeFile(join(out,'redirect'),'0'.repeat(40)+'\n')
  await link(join(out,'redirect'),join(root,'.git','refs','heads','redirect'))
  await assert.rejects(call('git-status'))
  await link(join(root,'Example.json'),join(out,'copy.json'))
  await assert.rejects(call('release-status'))
})
test('commit skips hooks and leaves unrelated staged paths intact',async t=>{
  const {root,init,call,git}=await fixture(t)
  await init()
  await mkdir(join(root,'.git','hooks'),{recursive:true})
  await writeFile(join(root,'.git','hooks','pre-commit'),'#!/bin/sh\nexit 42\n',{mode:0o755})
  git('add','Example.json')
  await writeFile(join(root,'only.cs'),'example')
  const {revision}=await call('git-status')
  await call('git-commit',{confirm:true,revision,files:['only.cs'],message:'one'})
  assert.equal(git('ls-tree','-r','--name-only','HEAD'),'only.cs')
  assert.equal(git('diff','--cached','--name-only'),'Example.json')
})
test('UI bridge and read-only model see only the selected temporary Mod',async t=>{
  const {host,project,home}=await workflowFixture()
  t.after(()=>rm(home,{recursive:true,force:true}))
  const payload={projectRoot:project}
  const before=(await host.dispatch('studio-release-status',payload)).body
  assert.equal(before.ok,true,before.error?.message)
  assert.equal(before.file,'ExampleMod.json')
  const version=(await host.dispatch('studio-release-version',{...payload,version:'1.0.0',confirm:true,revision:before.revision})).body
  assert.equal(version.ok,true,version.error?.message)
  assert.equal((await host.dispatch('studio-release-status',payload)).body.version,'1.0.0')
  assert.equal((await host.agent({action:'git-status',...payload})).data.repo,false)
  assert.equal((await host.dispatch('studio-git-status',{projectRoot:home})).status,409)
})


for(const mode of ['MD','AD','recreated','duplicate']) test('index safety '+mode,async t=>{
  const {root,init,call,git}=await fixture(t)
  await init()
  const file=join(root,'partial.cs')
  await writeFile(file,'base')
  if(mode!=='AD'){git('add','partial.cs');git('commit','-q','-m','base')}
  await writeFile(file,'staged')
  git('add','partial.cs')
  if(mode==='recreated')git('rm','-q','--cached','-f','partial.cs')
  if(mode==='MD'||mode==='AD') await rm(file)
  const before=git('ls-files','--stage','--','partial.cs')
  const {revision}=await call('git-status')
  const files=mode==='duplicate'?['partial.cs','partial.cs']:['partial.cs']
  const error=await call('git-commit',{revision,files,message:'never',confirm:true}).then(()=>null,e=>e)
  assert.equal(git('ls-files','--stage','--','partial.cs'),before)
  assert.match(error?.message||'',/暂存|重复/)
})
test('release snapshots survive A to B to A without carrying game-test approval',async t=>{
  const {root,call,current,init}=await fixture(t)
  await init()
  const save=async entry=>{
    const s=await call('release-status')
    await call('release-save',{confirm:true,revision:s.revision,entry:{status:'开发中',version:'0.1.0',...entry}})
    return (await call('release-status')).entries
  }
  const [first]=await save({tested:true})
  assert.ok(first.testedAt)
  const [updated]=await save({...first,location:'note'})
  assert.equal(updated.testedAt,first.testedAt)
  const entries=[]
  for(const to of ['ritsu','base']){
    entries.push({from:current.project.library,to,at:new Date().toISOString()})
    current.project.library=to
    await writeFile(join(root,'.modstudio','records','migrations.json'),JSON.stringify({version:1,entries}))
    const s=await call('release-status')
    assert.equal(s.entries.find(x=>x.version===s.version&&x.library===s.library&&x.batch===s.batch),undefined)
    assert.match((await call('git-status')).message,/未进游戏实测/)
    await save({location:to})
  }
  const all=(await call('release-status')).entries
  assert.equal(all.length,3)
  assert.equal(all[0].testedAt,null)
  assert.equal(all[2].testedAt,first.testedAt)
})
test('sensitive studio records are opt in',async t=>{
  const {root,init}=await fixture(t)
  for(const name of ['design/original-drafts','design/ai-results','design/ai-history','design/issues','records/resolved-issues','records/attachments/screenshot']){
    const parts=name.split('/')
    const leaf=parts.pop()
    await mkdir(join(root,'.modstudio',...parts),{recursive:true})
    await writeFile(join(root,'.modstudio',...parts,leaf+'.json'),'{}')
  }
  const records=(await init()).files.filter(x=>x.path.startsWith('.modstudio/'))
  assert.equal(records.length,6)
  assert.deepEqual(records.filter(x=>x.selected),[])
})
test('gitlink changes prohibit tagging without executing nested Git commands',async t=>{
  const {root,init,call,git}=await fixture(t)
  await init()
  git('add','.')
  git('commit','-q','-m','first')
  const head=git('rev-parse','HEAD')
  git('update-index','--add','--cacheinfo','160000,'+head+',child')
  const s=await call('git-status')
  assert.equal(s.tagBlocked,true)
  await assert.rejects(call('git-tag',{tag:'v2',confirm:true,revision:s.revision}))
  assert.equal(git('tag'),'')
})
test('unverified history never inherits another branch or target',async()=>{
  const {remoteState}=await import('../src/shell/release.mjs')
  assert.equal(remoteState('a','main',{'refs/heads/main':'b'}),'未核对')
  assert.equal(remoteState('a','main',null),'未核对')
  assert.equal(remoteState('a','main',{'refs/heads/main':'a'}),'已推送')
  assert.equal(remoteState('',null,{}),'未核对')
})
test('resolution retries deduplicate by issue and version',async()=>{
  const {resolvedFor}=await import('../src/release-host.mjs')
  const x={id:'p',version:'0.1.0',status:'已解决',title:'甲'}
  assert.equal(resolvedFor([x,x,{...x,version:'0.2.0'}],'0.1.0').length,1)
})

test('release review expires after a new compile or a new migration batch',async t=>{
  const {root,call,current}=await fixture(t)
  const status=()=>call('release-status')
  const entry={version:'0.1.0',status:'开发中'}
  const initial=await status()
  current.compile={at:'2026-01-01T00:00:00.000Z',projectRoot:root,library:'base',modVersion:'0.1.0',passed:true}
  await assert.rejects(call('release-save',{entry,confirm:true,revision:initial.revision}),/刷新/)
  const before=await status()
  assert.equal(before.compile.passed,true)
  const dir=join(root,'.modstudio','records')
  await mkdir(dir,{recursive:true})
  const entries=[{from:'base',to:'ritsu',at:'2026-01-02T00:00:00.000Z'},{from:'ritsu',to:'base',at:'2026-01-03T00:00:00.000Z'}]
  await writeFile(join(dir,'migrations.json'),JSON.stringify({version:1,entries}))
  assert.equal((await status()).compile,null)
  await assert.rejects(call('release-save',{entry,confirm:true,revision:before.revision}),/刷新/)
})

test('history compares two reviewed local commits without touching staged or unstaged files',async t=>{
 const {root,call,git,init}=await fixture(t)
 await init()
 const file='[card].cs'
 await writeFile(join(root,file),'before\n')
 await writeFile(join(root,'private-token.cs'),'private')
 await writeFile(join(root,'retire.cs'),'old')
 const snapshot=message=>{git('add','--','.');git('-c','core.hooksPath=/dev/null','commit','-qm',message)}
 snapshot('base')
 await writeFile(join(root,file),'after\n')
 await writeFile(join(root,'private-token.cs'),'restricted')
 await rm(join(root,'retire.cs'))
 await writeFile(join(root,'new.cs'),'new')
 snapshot('target')
 await writeFile(join(root,file),'staged')
 git('add','--',file)
 await writeFile(join(root,file),'unstaged')
 const {revision,recent}=await call('git-status')
 const args={revision,from:recent[1].oid,to:recent[0].oid}
 const status=git('status','--porcelain')
 const result=await call('git-compare',args)
 assert.deepEqual(result.files.map(f=>f.path).sort(),[file,'new.cs','retire.cs'])
 const pair=await call('git-compare',{...args,file})
 assert.equal(pair.before,'before\n');assert.equal(pair.after,'after\n')
 assert.equal((await call('git-compare',{...args,file:'retire.cs'})).after,null)
 assert.equal((await call('git-compare',{...args,file:'new.cs'})).before,null)
 await assert.rejects(call('git-compare',{...args,file:'private-token.cs'}))
 await assert.rejects(call('git-compare',{...args,file:'../[card].cs'}))
 await assert.rejects(call('git-compare',{...args,from:'HEAD~'}))
 await assert.rejects(call('git-compare',{...args,revision:'old'}))
 assert.equal(git('status','--porcelain'),status)
 assert.equal(git('show',':'+file),'staged')
 assert.equal(await readFile(join(root,file),'utf8'),'unstaged')
})
test('comparison requires explicit parent reuse and never includes sibling paths',async t=>{
 const {root,current,init,git}=await fixture(t)
 await init()
 const child=join(root,'Demo')
 await mkdir(child)
 await writeFile(join(child,'Example.json'),JSON.stringify({id:'Example',version:'0.1.0'}))
 const nested=(action,args={})=>releaseAction(child,'studio-git-'+action,{projectRoot:child,...args},{...current,root:child,project:{...current.project,root:child}})
 for(const v of ['one','two']){
  await writeFile(join(root,'outside.cs'),v)
  await writeFile(join(child,'inside.cs'),v)
  git('add','--','.')
  git('-c','core.hooksPath=/dev/null','commit','-qm',v)
 }
 const {parent}=await nested('status')
 const {revision,recent}=await nested('status',{parentRoot:parent})
 const args={revision,from:recent[1].oid,to:recent[0].oid}
 await assert.rejects(nested('compare',args))
 const result=await nested('compare',{...args,parentRoot:parent})
 assert.deepEqual(result.files,[{path:'inside.cs',status:'M'}])
 await assert.rejects(nested('compare',{...args,parentRoot:parent,file:'../outside.cs'}))
 assert.equal((await nested('compare',{...args,parentRoot:parent,file:'inside.cs'})).after,'two')
})
