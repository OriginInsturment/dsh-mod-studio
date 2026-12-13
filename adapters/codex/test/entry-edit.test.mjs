import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdir,readFile,writeFile,link} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import path from 'node:path'
import {workflowFixture} from './fixtures.mjs'
import {createHost} from '../src/host.mjs'
const file='Scripts/Hero.cs'
const source='\uFEFF// 独立逻辑: 70\r\npublic class Hero : CustomCharacterModel {\r\n  public override int StartingHp => 70;\r\n  public override int StartingGold => 99;\r\n}\r\n'
const hero={kind:'character',className:'Hero',file,name:'Hero'}
const doc={id:'d',category:'设计',title:'记录',content:'清晨\n观星\n每回合 1 次\n结束'}
const design={kind:'mechanism',docId:'d',designId:'star',name:'观星'}
async function fixture(){
  const f=await workflowFixture()
  const target=path.join(f.project,file)
  await writeFile(target,source)
  const call=async(action,payload={},host=f.host)=>(await host.dispatch(action,{projectRoot:f.project,modId:'ExampleMod',...payload})).body
  const ok=async(...args)=>{const r=await call(...args);assert.ok(r.ok,r.error?.message);return r}
  await ok('scan')
  const value={version:1,docs:[doc],items:[{id:'star',docId:'d',name:'观星',kind:'mechanism',excerpt:'观星\n每回合 1 次',line:2}]}
  await ok('project-design-save',{kind:'design',name:'workspace',value})
  const stage=async(ref=hero,mode='source',values={StartingHp:75})=>{
    const {revision,fields}=await ok('entry-read',{ref,mode})
    assert.ok(fields.some(f=>Object.hasOwn(values,f.key)&&!f.readOnly),JSON.stringify(fields))
    return ok('entry-preview',{ref,mode,revision,values})
  }
  const read=async()=>(await ok('project-record-read',{kind:'design',name:'workspace'})).value
  return {...f,ok,call,stage,target,read}
}
test('original: preview never writes; host identity, single-use confirmation, undo and original bytes',async()=>{
  const {ok,call,target,stage}=await fixture()
  const {token,changes}=await stage()
  assert.deepEqual(changes.map(v=>v.file),[file])
  assert.equal((await call('entry-apply',{ref:hero,token})).ok,false)
  assert.equal((await call('entry-apply',{ref:hero,token,confirm:true,modId:'Other'})).ok,false)
  assert.equal(await readFile(target,'utf8'),source)
  const {undoId}=await ok('entry-apply',{ref:hero,token,confirm:true})
  assert.equal(await readFile(target,'utf8'),source.replace('=> 70','=> 75'))
  assert.equal((await call('entry-apply',{ref:hero,token,confirm:true})).ok,false)
  await ok('entry-undo',{ref:hero,undoId,confirm:true})
  assert.equal(await readFile(target,'utf8'),source)
})
test('reject wrong entry, parent escape, external edits, hardlinks and undo after an outside edit',async()=>{
  const {ok,call,target,stage,project}=await fixture()
  for(const ref of [{...hero,className:'Missing'},{...hero,file:'../Hero.cs'},{...hero,kind:'relics'}])
    assert.equal((await call('entry-read',{ref,mode:'source'})).ok,false)
  const {token}=await stage()
  await writeFile(target,source+'// Rider')
  assert.equal((await call('entry-apply',{ref:hero,token,confirm:true})).ok,false)
  assert.ok((await readFile(target,'utf8')).endsWith('Rider'))
  const p=await stage()
  const {undoId}=await ok('entry-apply',{ref:hero,token:p.token,confirm:true})
  await writeFile(target,source+'// retained')
  assert.equal((await call('entry-undo',{ref:hero,undoId,confirm:true})).ok,false)
  await link(target,path.join(project,'alias.txt'))
  assert.equal((await call('entry-read',{ref:hero,mode:'source'})).ok,false)
  assert.ok((await readFile(target,'utf8')).endsWith('retained'))
})
test('editing a design cannot leave its obsolete excerpt bound to a prefix or a different paragraph',async()=>{
  const {read,stage,ok}=await fixture()
  const {value,revision}=await ok('project-record-read',{kind:'design',name:'workspace'})
  const excerpt=value.items[0].excerpt
  await assert.rejects(stage(design,'design',{content:excerpt+'\n另一行'}),/旧摘录/)
  value.docs[0].content+='\n'+excerpt
  await ok('project-design-save',{kind:'design',name:'workspace',value,revision})
  await assert.rejects(stage(design,'design',{content:'观星\n每回合 3 次'}),/旧摘录/)
  assert.deepEqual(await read(),value)
})
test('shrinking an earlier excerpt cannot rebind a neighbouring item to another identical line',async()=>{
  const {stage,ok}=await fixture()
  const {value,revision}=await ok('project-record-read',{kind:'design',name:'workspace'})
  value.docs[0].content='清晨\n观星\n每回合 1 次\n薄雾\n薄雾'
  value.items.push({id:'fog',docId:'d',name:'薄雾',kind:'mechanism',excerpt:'薄雾',line:4})
  await ok('project-design-save',{kind:'design',name:'workspace',value,revision})
  await assert.rejects(stage(design,'design',{content:'观星 3 次'}),/其他条目/)
  assert.ok((await stage(design,'design',{content:'观星\n每回合 3 次'})).token)
})
test('edit just a design paragraph, undo, or derive a new design without mutating evidence/links',async()=>{
  const {call,ok,stage,read}=await fixture()
  const original=await read()
  const {token}=await stage(design,'design',{content:'观星\n每回合 2 次'})
  assert.deepEqual(await read(),original)
  const {undoId}=await ok('entry-apply',{token,confirm:true,ref:design})
  const after=await read()
  assert.equal(after.docs[0].content,doc.content.replace('1','2'))
  assert.deepEqual(after.items,original.items)
  await ok('entry-undo',{undoId,confirm:true,ref:design})
  assert.deepEqual(await read(),original)
  const copy={ref:design,title:'副本',content:'其他'}
  assert.equal((await call('entry-design-copy',copy)).ok,false)
  const {docId}=await ok('entry-design-copy',{...copy,confirm:true})
  assert.notEqual(docId,doc.id)
  assert.equal((await read()).docs.find(d=>d.id===docId).content,'其他')
  assert.deepEqual((await read()).items,original.items)
})
test('generated file without preset has no implicit ownership and changed generated card is protected',async()=>{
  const {call,project,ok}=await fixture()
  const card='Scripts/Glass.cs'
  const text='public class Glass : CustomCardModel {}'
  await writeFile(path.join(project,card),text)
  await mkdir(path.join(project,'.modstudio'),{recursive:true})
  await writeFile(path.join(project,'.modstudio/manifest.json'),JSON.stringify({version:2,files:{[card]:createHash('sha256').update(text+'!').digest('hex')},localization:{}}))
  await ok('scan')
  assert.equal((await call('delete-card',{className:'Glass',confirm:true,preset:false,code:true})).ok,false)
  assert.equal((await call('delete-card',{className:' Glass ',confirm:true,preset:false,code:true})).ok,false)
  assert.equal((await call('replace-character',{className:' Hero ',confirm:true})).ok,false)
  assert.equal(await readFile(path.join(project,card),'utf8'),text)
})
test('a failed second file rolls back the first; interrupted recovery preserves later author changes',async()=>{
  const {home,project,config,load,ok,call,target}=await fixture()
  const locale='ExampleMod/localization/zhs/characters.json'
  const file=path.join(project,locale)
  await mkdir(path.dirname(file),{recursive:true})
  const original='{\r\n "EXAMPLEMOD-HERO.title" : "甲", "other": "保留"\r\n}\r\n'
  await writeFile(file,original)
  let fail='rollback'
  const host=await createHost({...config,entryCheckpoint:async index=>{
    if(index!==0)return
    if(fail==='rollback')throw Error('second file failed')
    if(fail==='interrupted'){
      await writeFile(file,'{"else":"independent"}')
      throw Error('interrupted')
    }
  }},load)
  const send=async()=>{
    const args={ref:hero,mode:'source'}
    const {revision,fields}=await ok('entry-read',args,host)
    const name=fields.find(f=>f.file===locale)
    assert.ok(name,JSON.stringify(fields))
    const {token,changes}=await ok('entry-preview',{...args,revision,values:{StartingHp:90,[name.key]:'乙'}},host)
    assert.equal(changes.length,2)
    return call('entry-apply',{...args,confirm:true,token},host)
  }
  assert.equal((await send()).ok,false)
  assert.equal(await readFile(target,'utf8'),source)
  assert.equal(await readFile(file,'utf8'),original)
  fail='interrupted'
  assert.equal((await send()).ok,false)
  const {recoveryId}=await ok('entry-read',{ref:hero,mode:'source'})
  assert.ok(recoveryId)
  const recover={ref:hero,recoveryId,confirm:true}
  assert.equal((await call('entry-recover',recover)).ok,false)
  assert.equal(await readFile(file,'utf8'),'{"else":"independent"}')
  await writeFile(file,original)
  await ok('entry-recover',recover)
  assert.equal(await readFile(target,'utf8'),source)
  fail=false
  const saved=await send()
  assert.ok(saved.ok,saved.error?.message)
  assert.equal(await readFile(file,'utf8'),original.replace('甲','乙'))
  await ok('entry-undo',{ref:hero,undoId:saved.undoId,confirm:true})
  assert.equal(await readFile(file,'utf8'),original)
  assert.equal(await readFile(target,'utf8'),source)
})
test('replace only the selected raw JSON segment; duplicate implementation links lock mechanism edits',async()=>{
  const {project,stage,ok,call}=await fixture()
  const target=path.join(project,'.modstudio/design/workspace.json')
  const raw=(await readFile(target,'utf8')).replace('清晨','\\u6e05晨')
  await writeFile(target,raw)
  const {token}=await stage(design,'design',{content:'观星\n每回合 2 次'})
  await ok('entry-apply',{ref:design,token,confirm:true})
  assert.equal(await readFile(target,'utf8'),raw.replace('每回合 1 次','每回合 2 次'))
  const data=JSON.parse(raw)
  data.items[0].files=['Scripts/Count.cs']
  data.items.push({...data.items[0],id:'echo'})
  await writeFile(target,JSON.stringify(data))
  await writeFile(path.join(project,'Scripts/Count.cs'),'public class Count {private const int Counter = 4; public int Get()=>Counter;}')
  const r=await call('entry-read',{mode:'source',ref:{...design,className:'Count',file:'Scripts/Count.cs'}})
  assert.equal(r.ok,false)
  assert.match(r.error.message,/共用/)
})
test('colliding normalized identifiers cannot authorize shared localizations',async()=>{
  const {project,ok}=await fixture()
  const loc=path.join(project,'ExampleMod/localization/zhs')
  await mkdir(loc,{recursive:true})
  await writeFile(path.join(loc,'cards.json'),'{"EXAMPLEMOD-FOG_LIGHT.title":"共用"}')
  for(const name of ['FogLight','Fog_Light'])
    await writeFile(path.join(project,'Scripts/'+name+'.cs'),'public class '+name+' : CustomCardModel {}')
  const s=await ok('entry-read',{mode:'source',ref:{kind:'cards',file:'Scripts/FogLight.cs',className:'FogLight'}})
  assert.equal(s.fields.some(f=>f.key.startsWith('locale:')),false)
  assert.match(s.warnings.join(' '),/同一语言键/)
})
test('unchanged generated implementation stays locked when only its owned translation was hand-edited',async()=>{
  const {ok,stage,project,target}=await fixture()
  const locale='ExampleMod/localization/zhs/characters.json'
  const name='EXAMPLEMOD-HERO.title'
  const original=await ok('state')
  const c={uid:'role',enabled:true,className:'Hero',maxHp:70,startingGold:99,title:'角色'}
  await ok('save-drafts',{drafts:{...original.drafts,character:c,characters:[c]}})
  const locPath=path.join(project,locale)
  await mkdir(path.dirname(locPath),{recursive:true})
  await writeFile(locPath,JSON.stringify({[name]:'作者修改过'}))
  const digest=x=>createHash('sha256').update(x).digest('hex')
  const manifest={version:2,files:{[file]:digest(source)},localization:{[locale]:{[name]:{hash:digest(JSON.stringify('角色'))}}}}
  const ownership=path.join(project,'.modstudio/manifest.json')
  await writeFile(ownership,JSON.stringify(manifest))
  const {fields}=await ok('entry-read',{ref:hero,mode:'source'})
  assert.equal(fields.find(f=>f.key==='StartingHp')?.readOnly,true)
  const {token}=await stage(hero,'source',{['locale:zhs:'+name]:'只改文案'})
  await ok('entry-apply',{ref:hero,token,confirm:true})
  assert.equal(JSON.parse(await readFile(locPath,'utf8'))[name],'只改文案')
  assert.equal(await readFile(target,'utf8'),source)
  assert.deepEqual(JSON.parse(await readFile(ownership,'utf8')),manifest)
})
