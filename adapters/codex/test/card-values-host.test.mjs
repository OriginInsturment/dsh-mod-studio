import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile,writeFile,copyFile,link,rm,mkdir,rename,readdir,realpath} from 'node:fs/promises'
import path from 'node:path'
import {createHash} from 'node:crypto'
import {pathToFileURL} from 'node:url'
import {createHost} from '../src/host.mjs'
import {createLocalData} from '../src/local-data.mjs'
import {transformServer} from '../src/transform-server.mjs'
import {workflowFixture} from './fixtures.mjs'

const source=['\uFEFF// 数值 5，保留注释','public class Demo : CardModel {',
  '    protected override IEnumerable<DynamicVar> CanonicalVars => [new DamageVar(5, ValueProp.Move), new CardsVar(1)];',
  '    protected override void OnUpgrade() {',
  '        DynamicVars.Damage.UpgradeValueBy(2);','    }','}',''].join('\r\n')
async function fixture(t){
  const prev=process.env.DSH_HOME
  const f=await workflowFixture('base',true)
  t.after(async()=>{
    if(prev===undefined)delete process.env.DSH_HOME
    else process.env.DSH_HOME=prev
    await rm(f.home,{recursive:true,force:true})
  })
  const file='Scripts/Demo.cs',target=path.join(f.project,file)
  await writeFile(target,source)
  const upstream=name=>new URL('../../../'+name,import.meta.url)
  await writeFile(path.join(f.home,'package.json'),'{"type":"module"}')
  for(const name of ['design.js','semantic.js','scaffold.js','docx.js'])await copyFile(upstream(name),path.join(f.home,name))
  const engine=path.join(f.home,'engine.mjs')
  await writeFile(engine,transformServer(await readFile(upstream('index.js'),'utf8')))
  const host=await createHost(f.config,()=>import(pathToFileURL(engine).href))
  const call=(step,params={})=>host.dispatch('card-values-'+step,{projectRoot:f.project,modId:'ExampleMod',file,className:'Demo',...params})
  const ok=async(...params)=>{
    const {body}=await call(...params)
    assert.equal(body.ok,true,body.error?.message)
    return body
  }
  const {rows,revision}=await ok('read')
  assert.deepEqual(rows.map(r=>[r.name,r.before,r.after]),[['Damage',5,7],['Cards',1,1]])
  const changes=[{id:rows[0].id,before:8,after:12},{id:rows[1].id,before:1,after:2}]
  const {token,additions}=await ok('preview',{revision,changes})
  assert.ok(token)
  assert.match(additions.join(' '),/UpgradeValueBy\(1/)
  assert.equal(await readFile(target,'utf8'),source)
  return {...f,host,call,ok,file,target,params:{revision,changes,token,confirm:true}}
}

test('preview binds class, project and values; a confirmed edit preserves BOM, CRLF, comments and a byte-for-byte backup',async t=>{
  const {host,ok,call,target,params,config,project}=await fixture(t)
  for(const patch of [{confirm:false},{token:''},{className:'Other'},{file:'../Demo.cs'},{file:'Scripts/Demo.cs.bak'},
    {changes:params.changes.slice(0,1)},{changes:[{id:'missing',before:1,after:2}]}]){
    assert.equal((await call('apply',{...params,...patch})).body.ok,false)
  }
  assert.equal((await call('apply',{...params,projectRoot:'wrong'})).status,409)
  assert.equal(await readFile(target,'utf8'),source)
  const {backup}=await ok('apply',params)
  assert.equal(path.dirname(await realpath(backup)),await realpath(path.join(config.data,'card-backups')))
  assert.deepEqual(await readFile(backup),Buffer.from(source))
  const text=await readFile(target,'utf8')
  assert.equal(text.replace(/^ +[^\r\n]*UpgradeValueBy\(1[mM]?\);\r\n/m,''),source.replace('DamageVar(5','DamageVar(8').replace('By(2)','By(4)'))
  assert.equal((await call('apply',params)).body.ok,false)
  const scanned=await host.dispatch('scan',{projectRoot:project})
  const card=scanned.body.project.cards.find(x=>x.className==='Demo')
  assert.equal(card.damage,8)
  assert.equal(card.varUpgrades.Damage,4)
  assert.equal(card.varUpgrades.Cards,1)
  assert.deepEqual((await ok('read')).rows.map(x=>[x.before,x.after]),[[8,12],[1,2]])
})

test('external edits invalidate the preview even when only a comment changed',async t=>{
  const {call,target,params}=await fixture(t)
  await writeFile(target,source+'// external')
  for(const action of ['preview','apply'])assert.equal((await call(action,params)).status,409)
  assert.equal(await readFile(target,'utf8'),source+'// external')
})

test('stale scan cannot rebind a card to a replacement power class before first read',async t=>{
  const {call,target}=await fixture(t)
  await writeFile(target,source.replace('CardModel','PowerModel'))
  assert.equal((await call('read')).status,409)
})

test('inherited upgrade effects do not permit a new independent delta',async t=>{
  const {host,project,target,call}=await fixture(t)
  await writeFile(path.join(project,'Scripts','ParentCard.cs'),'public abstract class ParentCard : CardModel { protected override void OnUpgrade(){ DynamicVars.Cards.UpgradeValueBy(1); } }')
  await writeFile(target,source.replace('CardModel','ParentCard').replace('DynamicVars.Damage','base.OnUpgrade(); DynamicVars.Damage'))
  await host.dispatch('scan',{projectRoot:project})
  const {body}=await call('read')
  assert.ok(!body.ok||body.rows.every(r=>r.readonly))
})

test('project classes named like framework card bases cannot authorize a guessed inherited upgrade',async t=>{
  const {project,target,scan,ok,call}=await localized(t)
  for(const base of ['CustomCardModel','CardModel']){
    const parent='public abstract class '+base+' : Game.CardModel { protected override void OnUpgrade(){ DynamicVars.Damage.UpgradeValueBy(2); } }'
    await writeFile(path.join(project,'Scripts','Parent.cs'),parent)
    const child=source.replace('CardModel',base).replace('DynamicVars.Damage.UpgradeValueBy(2);','base.OnUpgrade();')
    await writeFile(target,child)
    await scan()
    const {rows,revision}=await ok('read')
    assert.ok(rows.some(row=>row.name==='Damage')&&rows.every(row=>row.readonly&&!row.canSplit),base)
    const changes=[{id:'var:Damage',before:5,after:8}]
    assert.equal((await call('preview',{revision,changes})).body.ok,false)
    const payload={revision,changes:[],description:'仍可编辑说明：'+base}
    const {token}=await ok('preview',payload)
    await ok('apply',{...payload,token,confirm:true})
    assert.equal((await scan()).description,payload.description)
    assert.equal(await readFile(target,'utf8'),child)
  }
})

test('indirect project variable types shadow native constructors and defaultName, including a separate base file',async t=>{
  const {project,target,scan,ok,call}=await localized(t)
  await writeFile(path.join(project,'Scripts','MyVarBase.cs'),'public class MyVarBase : DynamicVar { public MyVarBase(int n):base("Custom",n){} }')
  await writeFile(path.join(project,'Scripts','CardsVar.cs'),'public class CardsVar : MyVarBase { public const string defaultName="Custom"; public CardsVar(int n):base(n){} }')
  for(const expression of ['new CardsVar(1)','new DynamicVar(CardsVar.defaultName,1)']){
    const code=source.replace('new CardsVar(1)',expression)
    await writeFile(target,code)
    await scan()
    const {rows,revision}=await ok('read')
    assert.ok(rows.length&&rows.every(row=>row.readonly&&!row.canSplit),expression)
    const changes=[{id:'var:Cards',before:1,after:3}]
    assert.equal((await call('preview',{revision,changes})).body.ok,false)
    await ok('preview',{revision,changes:[],description:'仍可编辑说明'})
    assert.equal(await readFile(target,'utf8'),code)
  }
})

test('one-card preset update cannot overwrite concurrent changes or unrelated fields',async t=>{
  const {host,project,config,call,params,target}=await fixture(t)
  const save=async payload=>host.dispatch('card-values-preset',{projectRoot:project,modId:'ExampleMod',...payload})
  const cards=['A','B'].map(uid=>({uid,className:uid,hasAttack:true,damage:3,upgradeDamage:0,description:'manual'}))
  await host.dispatch('save-drafts',{projectRoot:project,drafts:{cards}})
  const [a,b]=(await host.dispatch('state',{})).body.drafts.cards
  const change={baseline:JSON.stringify(a),preset:{...a,damage:9,upgradeDamage:2}}
  assert.equal((await save({...change,preset:{...change.preset,description:'wrong'}})).body.ok,false)
  const saved=await save(change)
  assert.equal(saved.body.ok,true,saved.body.error?.message)
  assert.deepEqual(saved.body.drafts.cards,[change.preset,b])
  assert.equal((await save(change)).status,409)
  const manual={...change.preset,descriptionManual:true,description:'造成{Damage:diff()}点伤害。'}
  const revised=await save({baseline:JSON.stringify(change.preset),preset:manual})
  assert.deepEqual(revised.body.drafts.cards,[manual,b])
  const file=path.join(config.data,'mod-studio','drafts',createHash('sha1').update(project.toLowerCase()).digest('hex').slice(0,16)+'.json')
  const disk=JSON.parse(await readFile(file,'utf8'))
  disk.cards[1].damage=17
  disk.cards.push({uid:'C',className:'Demo'})
  await writeFile(file,JSON.stringify(disk))
  assert.equal((await save({baseline:JSON.stringify(manual),preset:a})).status,409)
  assert.equal((await call('apply',params)).status,409)
  assert.equal(await readFile(file,'utf8'),JSON.stringify(disk))
  assert.equal(await readFile(target,'utf8'),source)
})

test('fresh manifest ownership and hard links prevent writes even after preview',async t=>{
  const {call,file,project,target,params}=await fixture(t)
  const dir=path.join(project,'.modstudio')
  await mkdir(dir,{recursive:true})
  const manifest=path.join(dir,'manifest.json')
  await writeFile(manifest,JSON.stringify({version:2,files:{[file]:'hash'},localization:{}}))
  assert.equal((await call('apply',params)).body.ok,false)
  await rename(manifest,manifest+'.bak')
  await link(target,target+'.linked')
  assert.equal((await call('apply',params)).body.ok,false)
  assert.equal(await readFile(target,'utf8'),source)
})

test('backup failure leaves no partial source edit or temporary file',async t=>{
  const {config,call,target,params}=await fixture(t)
  await writeFile(path.join(config.data,'card-backups'),'not a directory')
  assert.equal((await call('apply',params)).body.ok,false)
  assert.equal(await readFile(target,'utf8'),source)
  assert.deepEqual(await readdir(path.dirname(target)),['Demo.cs'])
})

test('never add an upgrade from a commented or obsolete custom variable key',async t=>{
  const {host,project,target,ok,call}=await fixture(t)
  const def=path.join(project,'Scripts','CountVar.cs')
  const code='public class CountVar : DynamicVar { // const string Key = "Old";\n public const string Key = "Count-A"; public CountVar(decimal n) : base(Key,n) {} }'
  const custom=source.replace('new CardsVar(1)','new CountVar(1)')
  await writeFile(target,custom)
  await writeFile(def,code)
  await host.dispatch('scan',{projectRoot:project})
  const {rows,revision}=await ok('read')
  assert.equal(rows[1].name,'Count-A')
  const changes=[{id:rows[1].id,before:1,after:5}]
  const {token,additions}=await ok('preview',{revision,changes})
  assert.match(additions[0],/\["Count-A"\]/)
  await writeFile(def,code.replace('Count-A','Count-B'))
  assert.equal((await call('apply',{revision,changes,token,confirm:true})).status,409)
  assert.equal(await readFile(target,'utf8'),custom)
})

test('do not guess a native key for a shadowed type or cross-file global alias',async t=>{
  const {host,project,target,call}=await fixture(t)
  const def=path.join(project,'Scripts','Other.cs')
  for(const [other,expression] of [
    ['namespace Mod;\npublic class CardsVar : DynamicVar { public const string Key="Custom"; public CardsVar(decimal n):base(Key,n){} }','new Mod.CardsVar(1)'],
    ['public abstract class DynamicVar : Game.DynamicVar {}','new CardsVar(1)'],
    ['global using Weak = Game.WeakPower;','new DynamicVar(typeof(Weak).Name,1)'],
  ]){
    await writeFile(def,other)
    await writeFile(target,source.replace('new CardsVar(1)',expression))
    await host.dispatch('scan',{projectRoot:project})
    const {body}=await call('read')
    assert.ok(body.ok&&body.rows.length&&body.rows.every(r=>r.readonly),expression)
  }
})

test('recheck the active selection, source area and pending sync journal before writing',async t=>{
  const {project,config,params,call,target}=await fixture(t)
  const journal=path.join(project,'.modstudio','sync-journal.json')
  await mkdir(path.dirname(journal),{recursive:true})
  await writeFile(journal,'{}')
  assert.equal((await call('apply',params)).body.ok,false)
  await rename(journal,journal+'.bak')
  const mount=path.join(config.data,'source-area.json')
  await writeFile(mount,JSON.stringify({sourcePath:project}))
  assert.equal((await call('apply',params)).body.ok,false)
  assert.ok(!(await readdir(path.dirname(journal))).includes('design'),'a blocked write must not create a workspace lock directory')
  await writeFile(mount,'{}')
  await writeFile(path.join(config.data,'mod-studio','state.json'),'{}')
  assert.equal((await call('apply',params)).status,409)
  assert.equal(await readFile(target,'utf8'),source)
})

async function localized(t,noVars=false){
  const f=await fixture(t)
  const file=path.join(f.project,'ExampleMod','localization','zhs','cards.json')
  await mkdir(path.dirname(file),{recursive:true})
  if(noVars)await writeFile(f.target,'public class Demo : CardModel { protected override void OnUpgrade(){AddKeyword(CardKeyword.Innate);} }')
  const description=noVars?'原来的描述。':'造成{Damage:diff()}点伤害。'
  const json=`\uFEFF{\r\n  "DEMO.title": "样例", "DEMO.description": ${JSON.stringify(description)},\r\n  "NEIGHBOR.description":"保持原样"\r\n}\r\n`
  await writeFile(file,json)
  const scan=async()=> (await f.host.dispatch('scan',{projectRoot:f.project})).body.project.cards.find(x=>x.className==='Demo')
  const old=await scan()
  assert.equal(old.description,description)
  const data=await f.ok('read')
  assert.equal(data.description,description,data.descriptionIssue)
  assert.equal(data.localeKey,'DEMO.description')
  return {...f,data,old,json,locale:file,scan}
}

test('detail-only rich preview matches the gallery after confirmation; undo restores both files exactly',async t=>{
  const {data,old,params,scan,ok,call,host,locale,json,target}=await localized(t)
  const description='[gold]新版[/gold]：{Damage:diff()}，抽{Cards:diff()}张。\n{IfUpgraded:show:已升级|普通}'
  const payload={revision:data.revision,description,changes:params.changes}
  const rich=await ok('render',payload)
  assert.match(rich.descriptionRich,/新版.*8.*1.*\n普通/)
  assert.match(rich.descriptionUpgradedRich,/新版.*12.*2.*\n已升级/)
  assert.equal((await host.dispatch('state',{})).body.project.cards.find(c=>c.className==='Demo').descriptionRich,old.descriptionRich)
  const {token}=await ok('preview',payload)
  const apply={...payload,token,confirm:true}
  assert.equal((await call('apply',{...apply,description:'被替换'})).status,409)
  assert.equal((await call('apply',{...apply,confirm:false})).body.ok,false)
  assert.equal(await readFile(locale,'utf8'),json)
  assert.equal(await readFile(target,'utf8'),source)
  const {backups,undoToken}=await ok('apply',apply)
  assert.equal(backups.length,2)
  assert.ok(undoToken)
  const saved=await scan()
  assert.equal(saved.description,description)
  assert.equal(saved.descriptionRich,rich.descriptionRich)
  assert.equal(saved.descriptionUpgradedRich,rich.descriptionUpgradedRich)
  const undo={undoToken,confirm:true}
  for(const patch of [{undoToken:'fake'},{className:'Other'},{confirm:false}])assert.equal((await call('undo',{...undo,...patch})).body.ok,false)
  await ok('undo',undo)
  assert.equal(await readFile(locale,'utf8'),json)
  assert.equal(await readFile(target,'utf8'),source)
  assert.equal((await call('undo',undo)).body.ok,false)
})

test('description without numeric declarations edits only zhs and refuses stale undo',async t=>{
  const {data,ok,call,locale,json,target,scan}=await localized(t,true)
  assert.equal(data.rows.length,0)
  const code=await readFile(target,'utf8')
  const payload={revision:data.revision,description:'新的描述。',changes:[]}
  for(const description of ['  ',42,'x'.repeat(8193)])assert.equal((await call('preview',{...payload,description})).body.ok,false)
  const {token}=await ok('preview',payload)
  const {backups,undoToken}=await ok('apply',{...payload,token,confirm:true})
  assert.equal(backups.length,1)
  assert.equal(await readFile(backups[0],'utf8'),json)
  assert.equal((await scan()).description,payload.description)
  const external=(await readFile(locale,'utf8')).replace('保持原样','其他窗口')
  await writeFile(locale,external)
  assert.equal((await call('undo',{undoToken,confirm:true})).body.ok,false)
  assert.equal(await readFile(locale,'utf8'),external)
  assert.equal(await readFile(target,'utf8'),code)
})

test('stale locale and new key ownership invalidate confirmation before C# is written',async t=>{
  const {data,params,ok,call,locale,json,target,project}=await localized(t)
  const payload={revision:data.revision,description:'新描述',changes:params.changes}
  const {token}=await ok('preview',payload)
  const apply={...payload,token,confirm:true}
  await writeFile(locale,json+' ')
  assert.equal((await call('apply',apply)).status,409)
  await writeFile(locale,json)
  const folder=path.join(project,'.modstudio')
  await mkdir(folder,{recursive:true})
  await writeFile(path.join(folder,'manifest.json'),JSON.stringify({version:2,files:{},localization:{[data.localeFile]:['DEMO.description']}}))
  assert.equal((await call('apply',apply)).body.ok,false)
  assert.equal(await readFile(target,'utf8'),source)
  assert.equal(await readFile(locale,'utf8'),json)
})

test('fresh scan detects a new class sharing the description key and normalized ownership paths',async t=>{
  const {data,ok,call,project,file}=await localized(t)
  const change={revision:data.revision,description:'新描述',changes:[]}
  const {token}=await ok('preview',change)
  await writeFile(path.join(project,'Scripts','Duplicate.cs'),'namespace Other;\npublic class Demo : CardModel {}')
  assert.equal((await call('apply',{...change,token,confirm:true})).body.ok,false)
  const dir=path.join(project,'.modstudio')
  await mkdir(dir,{recursive:true})
  await writeFile(path.join(dir,'manifest.json'),JSON.stringify({version:2,files:{['./'+file]:'hash'},localization:{}}))
  assert.equal((await call('read')).body.ok,false)
})

test('live rendering preserves calculation metadata and regenerates an absent description',async t=>{
  const {host,project,target,ok}=await fixture(t)
  const code=source.replace('new DamageVar(5, ValueProp.Move), new CardsVar(1)','new CalculationBaseVar(2.5m), new CalculatedDamageVar(ValueProp.Move).WithMultiplier(Count)').replace('Damage.UpgradeValueBy(2)','CalculationBase.UpgradeValueBy(1m)')
  await writeFile(target,code)
  await host.dispatch('scan',{projectRoot:project})
  const data=await ok('read')
  const card=await ok('render',{revision:data.revision,changes:[{id:'var:CalculationBase',before:3.75,after:4.75}]})
  assert.match(card.descriptionRich,/\[blue\]3\[\/blue\]/)
  assert.match(card.descriptionUpgradedRich,/\[green\]4\[\/green\]/)
  await writeFile(target,source.replace('new DamageVar(5, ValueProp.Move), new CardsVar(1)','new EnergyVar(1)').replace('DynamicVars.Damage.UpgradeValueBy(2);',''))
  await host.dispatch('scan',{projectRoot:project})
  const {revision}=await ok('read')
  const empty=await ok('render',{revision,changes:[{id:'var:Energy',before:0,after:0}]})
  assert.doesNotMatch(empty.descriptionRich,/能量/)
})

test('manual preset preview sums power stacks and uses game branch modifiers',async t=>{
  const {ok}=await fixture(t)
  const result=await ok('render-preset',{preset:{hasAttack:true,damage:7,upgradeDamage:2,descriptionManual:true,
    description:'{WeakPower:diff()} {Damage:choose(2):甲|乙} {Damage:show:强|弱}',
    powers:[{name:'WeakPower',amount:1},{name:'WeakPower',amount:3,upgrade:1}]}})
  assert.match(result.descriptionRich,/4.*乙 弱/)
  assert.match(result.descriptionUpgradedRich,/5.*乙 强/)
})

test('quick edits require a mod identity and a preview cannot be replayed after undo or reopening',async t=>{
  const {ok,call,host,project,target,params}=await fixture(t)
  for(const modId of [undefined,'Different'])assert.equal((await call('apply',{...params,modId})).status,409)
  const {undoToken}=await ok('apply',params)
  await host.dispatch('scan',{projectRoot:project})
  await ok('undo',{confirm:true,undoToken})
  await host.dispatch('scan',{projectRoot:project})
  assert.equal((await call('apply',params)).status,409)
  const {token}=await ok('preview',params)
  await host.agent({action:'open',project})
  assert.equal((await call('apply',{...params,token})).status,409)
  assert.equal(await readFile(target,'utf8'),source)
})

test('pending entry recovery bars source writes, undo and preset saves',async t=>{
  const {ok,call,host,config,project,target,params}=await fixture(t)
  const local=createLocalData(config.data,async p=>p)
  const preset={uid:'A',className:'A',hasAttack:true,damage:3,upgradeDamage:0,description:'manual'}
  await host.dispatch('save-drafts',{projectRoot:project,drafts:{cards:[preset]}})
  const original=(await host.dispatch('state')).body.drafts.cards[0]
  const pending={version:1,root:project,modId:'ExampleMod',history:[],pending:{id:'pending'}}
  await local.entry.save(project,pending)
  assert.equal((await call('apply',params)).status,409)
  assert.equal((await call('preset',{baseline:JSON.stringify(original),preset:{...original,damage:4}})).status,409)
  assert.equal(await readFile(target,'utf8'),source)
  assert.deepEqual((await host.dispatch('state')).body.drafts.cards[0],original)
  await local.entry.save(project,{...pending,pending:null})
  const {undoToken}=await ok('apply',params)
  await host.dispatch('scan',{projectRoot:project})
  await local.entry.save(project,pending)
  assert.equal((await call('undo',{confirm:true,undoToken})).status,409)
  assert.match(await readFile(target,'utf8'),/DamageVar\(8/)
})

test('a changed on-disk mod identity blocks confirming an otherwise identical card',async t=>{
  const {project,target,call,params}=await fixture(t)
  await writeFile(path.join(project,'ExampleMod.json'),JSON.stringify({id:'Replaced',name:'Replacement'}))
  assert.equal((await call('apply',params)).status,409)
  assert.equal(await readFile(target,'utf8'),source)
})

test('preset saves enforce the same numeric bounds as the detail editor',async t=>{
  const {host,project,call}=await fixture(t)
  const preset={uid:'A',className:'A',hasAttack:true,damage:3,upgradeDamage:0,draw:1,upgradeDraw:0,
    powers:[{name:'TestPower',amount:1,upgrade:0}]}
  await host.dispatch('save-drafts',{projectRoot:project,drafts:{cards:[preset]}})
  const a=(await host.dispatch('state')).body.drafts.cards[0]
  for(const patch of [{damage:-1},{damage:2147483647,upgradeDamage:1},{draw:0,upgradeDraw:1},
    {powers:[{...a.powers[0],amount:0}]}]){
    assert.equal((await call('preset',{baseline:JSON.stringify(a),preset:{...a,...patch}})).body.ok,false)
  }
  assert.deepEqual((await host.dispatch('state')).body.drafts.cards[0],a)
})
