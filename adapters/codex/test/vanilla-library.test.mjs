import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdir,mkdtemp,realpath,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import path from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {vanillaService} from '../src/vanilla-library.mjs'
import {vanillaSettings} from '../src/vanilla-settings.mjs'
import {defaults} from '../src/shell/vanilla-prefs.mjs'

async function sandbox(t){
  const dir=await realpath(tmpdir())
  const root=await mkdtemp(path.join(dir,'studio-vanilla-'))
  t.after(async()=>{
    const target=await realpath(root)
    assert.equal(target,root)
    assert.equal(path.dirname(target),dir)
    await rm(target,{recursive:true,force:true,maxRetries:3})
  })
  return root
}

async function fixture(t){
  const root=await sandbox(t)
  const project=path.join(root,'project')
  let current=project
  const checked=[]
  function check(file){
    const rel=path.relative(root,file)
    assert.ok(!path.isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+path.sep))
    checked.push(rel.split(path.sep).join('/'))
  }
  const put=async(rel,text)=>{
    const file=path.join(root,rel)
    await mkdir(path.dirname(file),{recursive:true})
    await writeFile(file,text)
  }
  await put('project/project.godot','[dotnet]\nproject/assembly_name="sts2"\n')
  await put('release_info.json',JSON.stringify({version:'v1.2.3',commit:'abc1234'}))
  await put('code/sts2.csproj','<Project><PropertyGroup><AssemblyName>sts2</AssemblyName></PropertyGroup></Project>')
  await put('code/Core/Models/Cards/Wind.cs','public class Wind : CardModel {}')
  await put('project/Models/Cards/Stub.cs','public class Stub : CardModel {}')
  const service=vanillaService({mount:async()=>current,check})
  const call=(op,params={})=>service({op,sourceRoot:current,...params})
  const start=async(sibling=false)=>{
    const job=await call('start',{sibling})
    assert.equal(job.status,'building')
    const end=Date.now()+10000
    while(Date.now()<end){
      const state=await call('status')
      assert.equal(state.token,job.token)
      if(state.status!=='building')return state
      await delay(10)
    }
    assert.fail('Timed out waiting for temporary index')
  }
  async function ready(sibling=false){
    const job=await start(sibling)
    assert.equal(job.status,'ready',job.message)
    return (op,params={})=>call(op,{token:job.token,...params})
  }
  return {root,project,put,call,start,ready,checked,mount:x=>{current=x}}
}

test('standalone index only reads indexed virtual paths and does not follow sibling code implicitly',async t=>{
  const {put,ready,checked,project}=await fixture(t)
  await put('project/images/test.png',Buffer.from([1,2,3]))
  await put('project/.hidden/File.cs','private data')
  await put('project/cache/Skip.cs','cache data')
  await put('project/secret.cs','sensitive data')
  await put('project/note.json','{}')
  await put('project/Models/Skipped.cs','binary\0data')
  const query=await ready()
  const {report}=await query('report')
  assert.equal(report.source,'project')
  assert.equal(report.version,null)
  assert.ok(report.skipped>=3)
  assert.ok(!checked.some(p=>p.startsWith('code/')||p==='release_info.json'))
  const {rows}=await query('list',{section:'code'})
  assert.deepEqual(rows.map(x=>x.path),['project/Models/Cards/Stub.cs'])
  assert.equal((await query('read',{path:rows[0].path})).lines[0],'public class Stub : CardModel {}')
  assert.equal((await query('read',{path:'project/images/test.png'})).binary,true)
  for(const p of ['project/../release_info.json','code/Core/Models/Cards/Wind.cs','project/.hidden/File.cs',
    'project/cache/Skip.cs','project/secret.cs','project/note.json',path.join(project,'Models/Cards/Stub.cs'),
    'project\\Models\\Cards\\Stub.cs','project/Models/./Cards/Stub.cs',null])
    await assert.rejects(query('read',{path:p}),/未纳入/)
})

test('pairing requires the project name, Godot assembly, csproj and release version markers',async t=>{
  const {put,start,ready}=await fixture(t)
  const query=await ready(true)
  const {report}=await query('report')
  assert.equal(report.version,'v1.2.3 · abc1234')
  assert.equal(report.source,'code + project')
  assert.deepEqual((await query('list',{section:'code'})).rows.map(r=>r.name),['Wind.cs'])
  for(const [file,bad,restore] of [
    ['project/project.godot','project/assembly_name="Other"','project/assembly_name="sts2"'],
    ['code/sts2.csproj','<AssemblyName>Other</AssemblyName>','<AssemblyName>sts2</AssemblyName>'],
    ['release_info.json','{"version":"v1.2","commit":"abc1234"}','{"version":"v1.2.3","commit":"abc1234"}'],
    ['release_info.json','{"version":"v1.2.3","commit":"bad"}','{"version":"v1.2.3","commit":"abc1234"}']
  ]){
    await put(file,bad)
    const failed=await start(true)
    assert.equal(failed.status,'error',file)
    assert.match(failed.message,/标识|挂载/)
    await put(file,restore)
  }
})

test('old tokens cannot leak references after refresh, mount replacement, detachment or clear',async t=>{
  const {project,root,call,ready,start,put,mount}=await fixture(t)
  const first=await ready()
  await assert.rejects(call('report'),/失效/)
  const second=await ready(true)
  await assert.rejects(first('report'),/失效/)
  await put('other/project.godot','project/assembly_name="sts2"')
  mount(path.join(root,'other'))
  await assert.rejects(second('report',{sourceRoot:project}),/挂载/)
  assert.equal((await call('status')).status,'idle')
  await assert.rejects(second('list'),/失效/)
  assert.equal((await start(true)).status,'error')
  const other=await ready()
  assert.equal((await other('list',{section:'code'})).total,0)
  mount(null)
  await assert.rejects(other('report'),/挂载/)
  mount(project)
  const last=await ready()
  await call('clear')
  await assert.rejects(last('report'),/失效/)
  assert.equal((await call('status')).status,'idle')
})

test('list, detail links and code search paginate independently, with exact lines and localization evidence',async t=>{
  const {put,ready}=await fixture(t)
  const files=Array.from({length:62},(_,i)=>'class Item'+i+' : RelicModel {}')
  await put('code/Core/Models/Relics/Items.cs',files.join('\r\n'))
  const refs=Array.from({length:62},(_,i)=>'ModelDb.Relic<Item'+i+'>();')
  const code=['public class Wind : CardModel {','// marker',...Array(140).fill(''),...refs,'// marker','}']
  const file='code/Core/Models/Cards/Wind.cs'
  await put(file,code.join('\r\n'))
  await put('project/localization/zhs/cards.json','{\n "WIND.title": "清风",\n "WIND.description": "获得[gold]格挡[/gold]"\n}')
  await put('project/localization/eng/cards.json','{"WIND.title":"Wind","WIND.description":"Gain Block.","FROST.title":"Frost"}')
  const query=await ready(true)
  const {report,audit}=await query('report')
  assert.equal(report.locale.tables,2)
  assert.equal(report.locale.keys,5)
  assert.ok(audit.locale.some(x=>x.language==='zhs'&&x.missing===1&&x.example==='FROST.title'))
  const filter={section:'models',kind:'model',group:'遗物'}
  const a=await query('list',{...filter,page:-9})
  const b=await query('list',{...filter,page:999})
  assert.equal(a.total,62)
  assert.equal(a.page,0)
  assert.equal(b.page,1)
  assert.equal(a.rows.length,a.per)
  assert.equal(new Set([...a.rows,...b.rows].map(r=>r.id)).size,62)
  const cards=await query('list',{section:'models',term:'格挡'})
  assert.equal(cards.total,1)
  const {id,name}=cards.rows[0]
  assert.equal(name,'清风')
  const detail=await query('detail',{id})
  assert.equal(detail.row.english,'Wind')
  assert.equal(detail.row.description,'获得[gold]格挡[/gold]')
  const tail=await query('detail',{id,page:500})
  assert.equal(tail.page,1)
  assert.equal(detail.links.length,detail.per)
  assert.equal(tail.links.length+detail.links.length,detail.total)
  const filtered=await query('detail',{id,term:'Item61'})
  assert.equal(filtered.total,1)
  assert.equal(filtered.links[0].line,62)
  await assert.rejects(query('detail',{id:'unknown'}),/找不到/)
  const hit=await query('read',{path:file,term:'MARKER',match:999})
  assert.equal(hit.totalMatches,2)
  assert.equal(hit.line,code.length-1)
  assert.equal(hit.lines[hit.line-hit.start],'// marker')
  assert.equal(hit.start,121)
  assert.equal(hit.end,code.length)
  assert.equal((await query('read',{path:file,line:-1})).line,1)
  assert.equal((await query('read',{path:file,line:9999})).line,code.length)
})

const modId='Synthetic'
const readSettings=(root,id=modId)=>vanillaSettings(root,id,{action:'b2-vanilla-read',modId:id},async()=>{})
const saveSettings=(root,revision,value,options={},guard=async()=>{})=>vanillaSettings(root,modId,
  {action:'b2-vanilla-save',modId,confirm:true,revision,value,...options},guard)
const stale={status:409,code:'studio-codex/review-stale'}

test('project settings need explicit confirmation and valid color, typography and bookmark fields',async t=>{
  const root=await sandbox(t)
  const initial=await readSettings(root)
  assert.equal(initial.value,null)
  const pin={id:'card/wind',section:'models',name:'清风',group:'卡牌',note:'试读',version:'v1.2.3'}
  const prefs={...defaults(),colors:{gold:'#12AB34'},pins:[pin]}
  await assert.rejects(saveSettings(root,initial.revision,prefs,{confirm:false}),/确认/)
  const invalid=[{colors:{gold:'gold'}},{colors:{gold:'#fff'}},{colors:{unknown:'#123456'}},{font:0},{space:99},
    {pins:[pin,pin]},{pins:[{...pin,section:'other'}]},{pins:[{...pin,note:'x'.repeat(1001)}]}]
  for(const bad of invalid)await assert.rejects(saveSettings(root,initial.revision,{...prefs,...bad}))
  assert.deepEqual(await readSettings(root),initial)
  const saved=await saveSettings(root,initial.revision,prefs)
  assert.deepEqual(saved.value,prefs)
  assert.notEqual(saved.revision,initial.revision)
  assert.deepEqual(await readSettings(root),saved)
  await assert.rejects(saveSettings(root,initial.revision,defaults()),stale)
  assert.deepEqual(await readSettings(root),saved)
})

test('swatches use named six-digit colors and reject duplicate names or invalid palette entries',async t=>{
  const root=await sandbox(t)
  const initial=await readSettings(root)
  const wind={name:'Wind',color:'#A0B1C2'}
  const save=swatches=>saveSettings(root,initial.revision,{...defaults(),swatches})
  for(const invalid of [
    [{...wind,name:'   '}],[{...wind,color:'red'}],[{...wind,color:'#fff'}],
    [wind,{...wind,name:' wind '}],Array.from({length:25},(_,i)=>({...wind,name:'色'+i}))
  ])await assert.rejects(save(invalid))
  assert.deepEqual(await readSettings(root),initial)
  const saved=await save([{name:' Wind ',color:'#a0b1c2'}])
  assert.deepEqual(saved.value.swatches,[wind])
  assert.deepEqual(await readSettings(root),saved)
})

test('workspace revision, mod identity and last-moment guard prevent cross-project writes',async t=>{
  const a=await sandbox(t),b=await sandbox(t)
  const {revision}=await readSettings(a)
  await assert.rejects(saveSettings(b,revision,defaults()),stale)
  await assert.rejects(saveSettings(a,revision,defaults(),{modId:'Foreign'}),stale)
  let checks=0
  await assert.rejects(saveSettings(a,revision,defaults(),{},async()=>{
    if(++checks===2)throw Error('project changed before write')
  }),/project changed before write/)
  assert.equal((await readSettings(a)).value,null)
  assert.equal((await readSettings(b)).value,null)
  const saved=await saveSettings(a,revision,defaults())
  await assert.rejects(readSettings(a,'Foreign'),stale)
  assert.deepEqual(await readSettings(a),saved)
})

test('收藏绑定挂载和版本，旧版设置可读；关键词独立覆盖只接受原版标识和十六进制',async t=>{
 const a=await fixture(t),b=await fixture(t)
 const report=async f=>(await (await f.ready())('report')).report
 const first=await report(a),second=await report(b)
 assert.notEqual(first.scope,second.scope)
 assert.equal((await report(a)).scope,first.scope)
 const pin={id:'card/1',section:'models',group:'卡牌',name:'牌',note:'',version:'project'}
 const root=await sandbox(t)
 const init=await readSettings(root)
 const legacy={...defaults(),pins:[pin]}
 delete legacy.keywords
 const stored=await saveSettings(root,init.revision,legacy)
 assert.deepEqual(stored.value.keywords,{})
 const save=opts=>saveSettings(root,stored.revision,{...stored.value,...opts})
 for(const keywords of [null,[],{Retain:'red'},{Other:'#AABBCC'},{Innate:'#ABCDEZ'}])await assert.rejects(save({keywords}))
 await assert.rejects(save({pins:[{...pin,scope:'unknown'}]}))
 const pins=[pin,{...pin,scope:first.scope},{...pin,scope:second.scope}]
 assert.deepEqual((await save({pins,keywords:{Exhaust:'#33BBAA'}})).value.pins,pins)
})


test('同文件两种卡牌不共享数值、关键词和升级位置',async t=>{
 const f=await fixture(t)
 await f.put('code/Core/Models/Cards/Wind.cs',[
  'public class Wind : CardModel {',
  ' CanonicalVars => [new CardsVar(1)];',
  ' CanonicalKeywords => [CardKeyword.Retain];',
  ' protected override void OnUpgrade(){ DynamicVars.Cards.UpgradeValueBy(1m); }',
  '}',
  'public class Fire : CardModel {',
  ' CanonicalVars => [new DamageVar(7m, ValueProp.Move)];',
  ' CanonicalKeywords => [CardKeyword.Exhaust];',
  ' protected override void OnUpgrade(){ DynamicVars.Damage.UpgradeValueBy(3m); }',
  '}'
 ].join('\n'))
 const query=await f.ready(true)
 const list=await query('list',{section:'models',group:'卡牌'})
 for(const [key,values,upgrades,kw,line] of [['Wind',{Cards:1},{Cards:2},'Retain',4],['Fire',{Damage:7},{Damage:10},'Exhaust',9]]){
  const {row,links}=await query('detail',{id:list.rows.find(r=>r.className===key).id})
  assert.deepEqual(row.preview.values,values)
  assert.deepEqual(row.preview.upgrades,upgrades)
  assert.deepEqual(row.keywords,[kw])
  assert.equal(links.find(l=>l.label==='升级').line,line)
 }
})
