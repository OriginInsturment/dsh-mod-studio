import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import {pathToFileURL} from 'node:url'
import {transformServer} from '../src/transform-server.mjs'
import {transformClient} from '../src/transform-client.mjs'
import {powerDurationIssue} from '../src/power-duration.mjs'

const upstream=name=>new URL('../../../'+name,import.meta.url)
const original=await fs.readFile(upstream('index.js'),'utf8')
const adapted=transformServer(original)
const power={uid:'timer',className:'TimerPower',title:'计时',powerType:'Debuff',stackType:'Counter',instanceType:'None'}
const drafts=patch=>({version:2,powers:[{...power,...patch}]})

test('the existing power form owns one duration slot and generator drift stops the transform',async()=>{
  const client=transformClient(await fs.readFile(upstream('client.js'),'utf8'))
  assert.equal(client.match(/studio\?\.duration,/g)?.length,1)
  assert.match(client,/function PowerPresetForm\([^]*?studio\?\.duration,\s*h\(ImageInput, \{ label: t\('power.icon'\)/)
  assert.throws(()=>transformServer(original.replace('function powerCode(','function renamed(')),/power generator anchor/)
})

for(const library of ['base','ritsu'])test(library+' preview, confirmed sync and legacy byte compatibility',async t=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'studio-duration-'))
  t.after(()=>fs.rm(dir,{recursive:true,force:true}))
  await fs.writeFile(path.join(dir,'package.json'),'{"type":"module"}')
  for(const name of ['semantic.js','design.js','docx.js','scaffold.js'])await fs.copyFile(upstream(name),path.join(dir,name))
  const project=path.join(dir,'TestMod')
  const sourcePath=path.join(dir,'GameSource')
  await fs.mkdir(sourcePath)
  await fs.writeFile(path.join(sourcePath,'project.godot'),'config_version=5\n')
  await fs.writeFile(path.join(dir,'source-area.json'),JSON.stringify({version:1,sourcePath}))
  await fs.mkdir(project)
  await fs.writeFile(path.join(project,'project.godot'),'config_version=5\n')
  const dep=library==='base'?'Alchyr.Sts2.BaseLib':'STS2.RitsuLib'
  await fs.writeFile(path.join(project,'TestMod.csproj'),'<Project><ItemGroup><PackageReference Include="'+dep+'" Version="1.0.0"/></ItemGroup></Project>')
  await fs.writeFile(path.join(project,'TestMod.json'),JSON.stringify({id:'TestMod',name:'Test',dependencies:[{id:library==='base'?'BaseLib':'STS2-RitsuLib'}]}))
  const home=process.env.DSH_HOME
  process.env.DSH_HOME=dir
  t.after(()=>{if(home===undefined)delete process.env.DSH_HOME;else process.env.DSH_HOME=home})
  async function load(name,code){
    const filename=path.join(dir,name+'.mjs')
    await fs.writeFile(filename,code)
    return import(pathToFileURL(filename).href)
  }
  const engine=await load('engine',adapted)
  const old=await load('old',original)
  const store=engine.createStore()
  await store.setProject(project)
  const {project:config,scan}=store.snapshot()
  assert.equal(config.library,library)
  const generate=(module,patch)=>module.previewGeneration(config,module.normalizeDrafts(drafts(patch)),scan).files.find(f=>f.path.endsWith('TimerPower.cs')).content
  for(const patch of [{},{instanceType:'Instanced'},{stackType:'Single'},{stackType:'None'}]){
    assert.equal(generate(engine,patch),generate(old,patch))
    assert.equal(generate(engine,{...patch,durationTick:'none'}),generate(old,patch))
  }
  for(const patch of [{durationTick:'owner',instanceType:'Instanced'},{durationTick:'enemy',stackType:'Single'},
    {durationTick:'enemy',instanceType:'InstancedPerApplier'},{durationTick:'x); throw new Exception();'},{durationTick:['owner']},{durationTick:null}]){
    assert.ok(powerDurationIssue(patch,library))
    assert.throws(()=>generate(engine,patch),{code:'mod-studio/bad-request'})
  }
  for(const durationTick of ['enemy','owner','none']){
    const code=generate(engine,{durationTick})
    if(durationTick==='none')assert.equal(code,generate(old,{}))
    else{
      assert.equal(code.match(/AfterSideTurnEnd\(/g)?.length,1)
      assert.match(code,/PlayerChoiceContext choiceContext,\s*global::MegaCrit.Sts2.Core.Combat.CombatSide side,\s*global::System.Collections.Generic.IEnumerable<global::MegaCrit.Sts2.Core.Entities.Creatures.Creature> participants\)/)
      assert.match(code,durationTick==='enemy'?/if \(side == global::MegaCrit.Sts2.Core.Combat.CombatSide.Enemy\)/:/if \(side == Owner.Side\)/)
      assert.match(code,/await global::MegaCrit.Sts2.Core.Commands.PowerCmd.TickDownDuration\(this\);/)
      assert.doesNotMatch(code,/SkipNextDurationTick|Decrement\(/)
    }
    const preview=await store.sync(drafts({durationTick}),{preview:true})
    assert.equal(preview.changes.find(x=>x.path.endsWith('TimerPower.cs')).previewCode,code)
    await store.sync(null,{token:preview.token})
    assert.equal(await fs.readFile(path.join(project,'Scripts/Powers/TimerPower.cs'),'utf8'),code)
    assert.equal(store.snapshot().drafts.powers[0].durationTick,durationTick)
  }
})
