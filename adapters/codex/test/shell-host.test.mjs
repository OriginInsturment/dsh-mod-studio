import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, writeFile, readFile, readdir, rename, symlink, link } from 'node:fs/promises'
import path from 'node:path'
import { deflateRawSync } from 'node:zlib'
import { workflowFixture } from './fixtures.mjs'
import { createHost } from '../src/host.mjs'

// A compressed Word body entry; its extracted text can exceed its file size.
function docxWithText(text) {
  const name = Buffer.from('word/document.xml')
  const xml = Buffer.from(`<w:document><w:body><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:body></w:document>`)
  const body = deflateRawSync(xml)
  const local = Buffer.alloc(30)
  local.writeUInt32LE(0x04034b50, 0)
  local.writeUInt16LE(20, 4)
  local.writeUInt16LE(8, 8)
  local.writeUInt32LE(body.length, 18)
  local.writeUInt32LE(xml.length, 22)
  local.writeUInt16LE(name.length, 26)
  const central = Buffer.alloc(46)
  central.writeUInt32LE(0x02014b50, 0)
  central.writeUInt16LE(20, 6)
  central.writeUInt16LE(8, 10)
  central.writeUInt32LE(body.length, 20)
  central.writeUInt32LE(xml.length, 24)
  central.writeUInt16LE(name.length, 28)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(1, 8)
  end.writeUInt16LE(1, 10)
  end.writeUInt32LE(central.length + name.length, 12)
  end.writeUInt32LE(local.length + name.length + body.length, 16)
  return Buffer.concat([local, name, body, central, name, end])
}

for (const mode of ['picked path', 'dropped buffer']) {
  for (const [format, encode] of [['txt', Buffer.from], ['docx', docxWithText]]) {
    test(`external ${format} import via ${mode} rejects only text longer than 200000`, async () => {
      const { host, home, project } = await workflowFixture()
      const name = `design.${format}`
      const file = path.join(home, name)
      const loadDocument = async text => {
        const bytes = encode(text)
        if (mode === 'dropped buffer') return host.dispatch('import-external-buffer', { name, dataBase64: bytes.toString('base64') })
        await writeFile(file, bytes)
        return host.dispatch('read-external-doc', { path: file })
      }
      const workspace = { version: 1, items: [], docs: [{ id: 'saved', title: '已保存', text: '保留原文' }] }
      const target = { projectRoot: project, kind: 'design', name: 'workspace' }
      assert.equal((await host.dispatch('project-design-save', { ...target, value: workspace })).status, 200)

      const text = '文'.repeat(199999) + '尾'
      const valid = await loadDocument(text)
      assert.equal(valid.status, 200)
      assert.equal(valid.body.text, text)
      await assert.rejects(loadDocument(text + '超'), /超过\s*200000\s*字符.*分篇/)
      assert.deepEqual((await host.dispatch('project-record-read', target)).body.value, workspace)
    })
  }
}

test('external PDF import remains reference-only for a picked path and dropped buffer', async () => {
  const { host, home } = await workflowFixture()
  const name = 'reference.pdf'
  const file = path.join(home, name)
  const bytes = Buffer.from('%PDF-1.7\n' + 'x'.repeat(200001))
  await writeFile(file, bytes)
  for (const [action, input] of [
    ['read-external-doc', { path: file }],
    ['import-external-buffer', { name, dataBase64: bytes.toString('base64') }],
  ]) {
    const result = await host.dispatch(action, input)
    assert.equal(result.status, 200)
    assert.equal(result.body.unsupported, true)
    assert.equal(result.body.text, '')
  }
})

for (const excluded of [false,true]) test('recover saved project: '+(excluded?'excluded':'missing'), async()=>{
  const {project,config,load}=await workflowFixture()
  const file=path.join(config.data,'mod-studio/state.json'), before=await readFile(file)
  if (excluded) config.excludedRoots=[project]
  else await rename(project,project+'-moved')
  const host=await createHost(config,load)
  const {issue}=(await host.dispatch('startup-issue')).body
  assert.equal(issue.root,project)
  assert.match(issue.message,excluded?/排除/:/路径不存在/)
  assert.equal((await host.dispatch('state')).body.root,null)
  assert.deepEqual(await readFile(file+'.bak'),before)
  assert.equal(JSON.parse(await readFile(file)).root,null)
})
test('recent projects reflect availability and order',async()=>{
  const {host,project}=await workflowFixture()
  const next=project+'2'
  await mkdir(next)
  await writeFile(path.join(next,'project.godot'),'config_version=5')
  await writeFile(path.join(next,'Two.csproj'),'<Project><PropertyGroup><RootNamespace>Two</RootNamespace></PropertyGroup></Project>')
  for(const root of [project,next])assert.equal((await host.dispatch('set-project',{root})).body.ok,true)
  const list=async()=>(await host.dispatch('recent-list')).body.recent
  assert.deepEqual((await list()).map(x=>x.root),[next,project])
  assert.ok((await list()).every(x=>x.available))
  await rename(next,next+'-moved')
  assert.equal((await list())[0].available,false)
})
test('switching projects returns the target tab immediately, never the previous tab',async()=>{
  const {host,project}=await workflowFixture()
  const next=project+'2'
  await mkdir(next)
  await writeFile(path.join(next,'project.godot'),'config_version=5')
  await writeFile(path.join(next,'Two.csproj'),'<Project><PropertyGroup><RootNamespace>Two</RootNamespace></PropertyGroup></Project>')
  const select=async root=>(await host.dispatch('set-project',{root})).body
  await host.dispatch('ui-state',{projectRoot:project,tab:'cards'})
  const opened=await select(next)
  assert.equal(opened.ok,true)
  assert.equal(opened.lastTab,undefined)
  await host.dispatch('ui-state',{projectRoot:opened.root,tab:'design'})
  assert.equal((await select(project)).lastTab,'cards')
  assert.equal((await select(next)).lastTab,'design')
})

test('a malformed unrelated draft does not block startup, but linked drafts are rejected',async()=>{
  const {home,project,config,load}=await workflowFixture()
  const dir=path.join(config.data,'mod-studio','drafts')
  await mkdir(dir,{recursive:true})
  await writeFile(path.join(dir,'unused.json'),'{broken')
  const reopened=await createHost(config,load)
  assert.equal((await reopened.dispatch('state')).body.root,project)
  await writeFile(path.join(home,'other.json'),'{}')
  await link(path.join(home,'other.json'),path.join(dir,'linked.json'))
  await assert.rejects(reopened.dispatch('state'),/Linked JSON/)
  await assert.rejects(createHost(config,load),/Linked JSON/)
})

test('unavailable source mount shows a notice until remounted; excluded sources cannot be reused',async()=>{
  const {source,config,load}=await workflowFixture()
  await assert.rejects(createHost({...config,excludedRoots:[source]},load),/excluded/)
  const moved=source+'-moved'
  await rename(source,moved)
  const reopened=await createHost(config,load)
  assert.equal((await reopened.dispatch('startup-issue')).body.issue?.scope,'mount')
  assert.equal((await reopened.dispatch('source-configure',{path:moved})).body.ok,true)
  assert.equal((await reopened.dispatch('startup-issue')).body.issue,null)
})

test('forget removes only the selected recent entry',async()=>{
  const {host,project}=await workflowFixture()
  assert.equal((await host.dispatch('recent-list')).body.recent.length,1)
  assert.deepEqual((await host.dispatch('recent-forget',{root:project})).body.recent,[])
  assert.equal((await host.dispatch('state')).body.root,project)
})

test('rapid tab changes persist in arrival order even while state is being read',async()=>{
  const {host,project}=await workflowFixture()
  const tabs=Array.from({length:16},(_,i)=>['cards','character','design','code'][i%4])
  const writes=tabs.flatMap(tab=>[host.dispatch('ui-state',{projectRoot:project,tab}),host.dispatch('state')])
  const latest=host.dispatch('ui-state',{projectRoot:project,read:true})
  for (const reply of await Promise.all(writes)) assert.equal(reply.status,200,reply.body.error?.message)
  assert.equal((await latest).body.tab,tabs.at(-1))
  assert.equal((await host.dispatch('state')).body.lastTab,tabs.at(-1))
})

test('remembered page is stored per project and rejects foreign tabs',async()=>{
  const {host,project}=await workflowFixture()
  assert.equal((await host.dispatch('ui-state',{projectRoot:project,read:true})).body.tab,null)
  assert.equal((await host.dispatch('ui-state',{projectRoot:project,tab:'cards'})).body.ok,true)
  assert.equal((await host.dispatch('ui-state',{projectRoot:project,read:true})).body.tab,'cards')
  // The page also travels with the state so the panel restores before paint.
  assert.equal((await host.dispatch('state')).body.lastTab,'cards')
  assert.equal((await host.dispatch('ui-state',{projectRoot:project,tab:'NOT A TAB'})).status,400)
  assert.equal((await host.dispatch('ui-state',{projectRoot:'stale',read:true})).status,409)
  const summary=(await host.dispatch('pending-summary',{projectRoot:project})).body
  assert.equal(summary.ok,true)
  assert.equal(typeof summary.unwritten,'number')
})
test('new project actions reject absent and stale project identities',async()=>{
  const {host}=await workflowFixture()
  for(const action of ['compile-record','project-file-read','project-record-read','project-record-append','pending-summary','delete-character-preset','replace-character','delete-character','delete-card','mechanism-write','concept-text'])
    for(const projectRoot of [undefined,'stale']){
      const r=await host.dispatch(action,{projectRoot})
      assert.equal(r.status,409)
      assert.equal(r.body.error.code,'mod-studio/project-changed')
    }
})
test('compile records preserve missing dotnet failures',async()=>{
  const {host,project,home}=await workflowFixture()
  const old=process.env.PATH
  try {
    process.env.PATH=path.join(home,'empty')
    const r=await host.dispatch('compile-project',{projectRoot:project,compileId:'failed-attempt'})
    const {record}=(await host.dispatch('compile-record',{projectRoot:project})).body
    assert.equal(record.compileId,'failed-attempt')
    assert.equal(record.projectRoot,project)
    assert.equal(record.passed,false)
    assert.equal(record.error.code,'mod-studio/no-dotnet')
    assert.equal(r.body.recordedAt,record.at)
  } finally { process.env.PATH=old }
})
test('project text reads reject invalid, reserved, external, oversized and binary paths',async()=>{
  const {host,project,home}=await workflowFixture()
  const get=file=>host.dispatch('project-file-read',{projectRoot:project,path:file})
  await writeFile(path.join(project,'Scripts/A.cs'),'hello')
  assert.equal((await get('Scripts/A.cs')).body.text,'hello')
  await symlink(home,path.join(project,'link'),'junction')
  await writeFile(path.join(home,'outside.txt'),'outside')
  for(const file of ['../outside.txt','link/outside.txt',path.join(project,'Scripts/A.cs'),'.GIT/config','.modstudio/manifest.json','.modstudio/sync-journal.json']){
    const r=await get(file)
    assert.equal(r.status,400,file)
    assert.equal(r.body.error.code,'studio-codex/file-forbidden')
  }
  for(const [value,code] of [['a'.repeat(600*1024),'file-too-large'],['\0','binary-file']]){
    await writeFile(path.join(project,'test.txt'),value)
    assert.equal((await get('test.txt')).body.error.code,'studio-codex/'+code)
  }
})
test('migration records stay inside the project',async()=>{
  const {host,project}=await workflowFixture()
  const q={projectRoot:project,kind:'records',name:'migrations'}
  assert.equal((await host.dispatch('project-record-append',{...q,entry:{a:1}})).body.entries,1)
  const file=path.join(project,'.modstudio/records/migrations.json')
  assert.deepEqual((await host.dispatch('project-record-read',q)).body.value,JSON.parse(await readFile(file)))
  assert.equal((await host.dispatch('project-record-append',{...q,kind:'design',entry:{}})).status,400)
})
test('pending summary compares previews, skips conflicts and counts missing language keys',async()=>{
  const {host,project}=await workflowFixture()
  const pending=async()=>(await host.dispatch('pending-summary',{projectRoot:project})).body
  const text='## 卡牌\n### CodexStrike\n- 类名：CodexStrike\n- 类型：攻击\n- 费用：1\n- 目标：任意敌人\n- 效果：造成 9 点伤害。\n'
  await host.agent({action:'import',text,write:true})
  assert.ok((await pending()).unwritten>0)
  await host.agent({action:'sync',write:true})
  assert.equal((await pending()).unwritten,0)
  const en=path.join(project,'ExampleMod/localization/en')
  await mkdir(en,{recursive:true})
  await writeFile(path.join(en,'cards.json'),'{}')
  assert.ok((await pending()).missingLocalization.en>0)
  const file=(await host.agent({action:'preview'})).data.files.find(x=>x.path.endsWith('CodexStrike.cs'))
  await writeFile(path.join(project,file.path),'// custom')
  await host.agent({action:'sync',write:true})
  assert.deepEqual((await pending()).conflicts,[file.path])
  assert.equal((await pending()).unwritten,0)
})

test('settings block external storage junctions before reopening or mutating',async()=>{
  const {config,load,host,project,home}=await workflowFixture()
  const storage=path.join(config.data,'mod-studio/projects')
  await rename(storage,storage+'-old').catch(e=>{if(e.code!=='ENOENT')throw e})
  await symlink(home,storage,'junction')
  await assert.rejects(host.dispatch('project-settings',{projectRoot:project,library:'base'}),/data directory/)
  await assert.rejects(host.agent({action:'status'}),/data directory/)
  await assert.rejects(createHost(config,load),/data directory/)
})
test('migration refuses a changed project root even with a matching identity string',async()=>{
  const {host,project}=await workflowFixture()
  await rename(project,project+'-moved')
  await symlink(project+'-moved',project,'junction')
  const result=await host.dispatch('project-settings',{projectRoot:project,library:'base'})
  assert.equal(result.status,400)
  assert.match(result.body.error.message,/路径已改变/)
})

test('only the matching project and compile ID can abort a running request', {timeout:5000},async()=>{
  const {project,config}=await workflowFixture()
  const started=Promise.withResolvers()
  const load=async()=>({apply(ctx){
    ctx.inject([],({connection,tools})=>{
      tools.register({})
      for(const suffix of ['','/asset','/frame'])connection.fetch.register({
        path:'/api/mod-studio'+suffix,async fetch(req){
          if((await req.json()).action!=='compile-project')return Response.json({ok:true,root:project,project:{root:project}})
          started.resolve(req.signal)
          await new Promise(resolve=>req.signal.addEventListener('abort',resolve,{once:true}))
          return Response.json({ok:false,error:{code:'mod-studio/compile-cancelled'}},{status:400})
        }
      })
    })
  }})
  const host=await createHost(config,load), args={projectRoot:project,compileId:'active'}
  const compiling=host.dispatch('compile-project',args)
  const signal=await started.promise
  for(const payload of [{...args,compileId:'wrong'},{...args,projectRoot:'wrong'}]){
    assert.equal((await host.dispatch('cancel-compile',payload)).status,409)
    assert.equal(signal.aborted,false)
  }
  assert.equal((await host.dispatch('cancel-compile',args)).status,200)
  assert.equal(signal.aborted,true)
  assert.equal((await compiling).body.error.code,'mod-studio/compile-cancelled')
  assert.equal((await host.dispatch('cancel-compile',args)).status,409)
})

test('design and settings guard the project and preserve the manifest',async()=>{
  const {host,project}=await workflowFixture()
  for(const action of ['sync-recover','studio-settings','project-design-save','sync-inspect','studio-git-status','studio-release-status','studio-manifest','project-file-open']){
    assert.equal((await host.dispatch(action,{projectRoot:'other'})).status,409)
  }
  const call=(action,args)=>host.dispatch(action,{projectRoot:project,...args})
  assert.equal((await call('project-design-save',{kind:'records',name:'workspace',value:{}})).status,400)
  const workspace={version:1,items:[],docs:[]}
  assert.equal((await call('project-design-save',{kind:'design',name:'workspace',value:workspace})).status,200)
  assert.deepEqual((await call('project-record-read',{kind:'design',name:'workspace'})).body.value,workspace)
  const old=(await call('studio-settings')).body
  const form={name:'示例',author:'测试',description:'示例说明',id:'other',version:'9'}
  assert.equal((await call('studio-manifest',{form,revision:old.revision})).status,200)
  assert.equal((await call('studio-manifest',{form,revision:old.revision})).status,400)
  const saved=JSON.parse(await readFile(path.join(project,'ExampleMod.json'),'utf8'))
  assert.equal(saved.name,'示例')
  assert.equal(saved.id,'ExampleMod')
  assert.equal(saved.version,undefined)
  assert.ok(saved.dependencies.length)
})
test('destructive content actions require confirmation for the active project',async()=>{
  const {host,project}=await workflowFixture()
  for(const action of ['delete-character-preset','delete-character','replace-character','delete-card']){
    const reply=await host.dispatch(action,{projectRoot:project,className:'Example'})
    assert.equal(reply.body.error?.code,'studio-codex/confirm',action)
  }
})

test('AI graph writeback checks the design and retains earlier graphs after 20 other batches',async()=>{
  const {host,project}=await workflowFixture()
  const {designDigest}=await import('../src/shell/design-model.mjs')
  const {writeRecord,readRecord}=await import('../src/project-data.mjs')
  const graph={id:'graph',designDigest:await designDigest({docs:[]}),dataflow:{nodes:[{id:'a',label:'A'}]}}
  const send=(batch,extra)=>host.agent({action:'ai-result',projectRoot:project,batch,...extra})
  await assert.rejects(send({...graph,designDigest:'0'.repeat(64)}),/摘要/)
  const previous=Array.from({length:20},(_,i)=>({id:'batch-'+i,items:[]}))
  await writeRecord(project,'design','ai-history',{version:1,batches:[...previous,graph]})
  const batch={id:'new',designDigest:graph.designDigest,hierarchy:{layers:[{id:'ui',label:'UI'}],nodes:[{id:'b',label:'B',layer:'ui'}]}}
  const {data:{token}}=await send(batch)
  await send(batch,{token,write:true})
  const {batches}=await readRecord(project,'design','ai-history')
  assert.deepEqual(batches.slice(1),[...previous,graph])
  assert.deepEqual(batches[0].hierarchy,batch.hierarchy)
})

test('AI handback requires matching selection and a preview of the same batch',async()=>{
  const {host,project}=await workflowFixture()
  const q={action:'ai-result',projectRoot:project,batch:{id:'one',items:[]}}
  const preview=await host.agent(q)
  assert.ok(preview.data.token)
  await assert.rejects(host.agent({...q,write:true,token:'wrong'}))
  await assert.rejects(host.agent({...q,projectRoot:project+'-stale',write:true,token:preview.data.token}))
  await host.agent({...q,write:true,token:preview.data.token})
  const {savedAt,...saved}=(await host.dispatch('project-record-read',{projectRoot:project,kind:'design',name:'ai-results'})).body.value
  assert.equal(new Date(savedAt).toISOString(),savedAt)
  assert.deepEqual(saved,q.batch)
})
test('AI accepts only explicit code files and retains distinct, valid batches',async()=>{
  const {host,project}=await workflowFixture()
  const read=path=>host.dispatch('ai-code-read',{projectRoot:project,path})
  await writeFile(path.join(project,'Test.cs'),'class Test{}')
  assert.equal((await read('Test.cs')).body.text,'class Test{}')
  for(const file of ['.env','.modstudio/design/workspace.json','.hidden/Test.cs','foo.cs/../.env','Test.cs.txt'])
    assert.equal((await read(file)).status,400)
  const send=batch=>host.agent({action:'ai-result',projectRoot:project,batch})
  await assert.rejects(send({id:'bad',items:[{}]}))
  for(const id of ['one','two']){
    const batch={id,items:[]}
    const {data:{token}}=await send(batch)
    await host.agent({action:'ai-result',projectRoot:project,batch,token,write:true})
  }
  await assert.rejects(send({id:'one',items:[]}))
  const history=await host.dispatch('project-record-read',{projectRoot:project,kind:'design',name:'ai-history'})
  assert.deepEqual(history.body.value.batches.map(x=>x.id),['two','one'])
})

test('dependency edits require the displayed manifest revision, keep manually added dependencies on framework switch',async()=>{
 const {project,host}=await workflowFixture()
 const send=async(action,args={})=>(await host.dispatch(action,{projectRoot:project,...args})).body
 const {revision,manifest}=await send('studio-settings')
 const file=path.join(project,'ExampleMod.json')
 manifest.dependencies.push({id:'LocalHandwritten',min_version:'1.3'})
 await writeFile(file,JSON.stringify(manifest))
 assert.equal((await send('project-settings',{library:'ritsu',externalDependencies:['New'],manifestRevision:revision})).ok,false)
 assert.equal((await send('project-settings',{library:'base'})).ok,true)
 assert.deepEqual(JSON.parse(await readFile(file,'utf8')).dependencies.find(x=>x.id==='LocalHandwritten'),{id:'LocalHandwritten',min_version:'1.3'})
})
