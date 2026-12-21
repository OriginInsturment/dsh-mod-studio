import test from 'node:test'
import assert from 'node:assert/strict'
import {parseClass} from '../src/entry-csharp.mjs'
import {fingerprint} from '../src/entry-transaction.mjs'
import {flowCatalog} from '../src/flow-catalog.mjs'

const counter='public override PowerStackType StackType => PowerStackType.Counter;'
const instance='public override PowerInstanceType InstanceType => PowerInstanceType.None;'
const negative='public override bool AllowNegative => false;'
const source='namespace Demo.Powers;\npublic sealed class Frost : PowerModel {\n public override PowerType Type => PowerType.Buff;\n '+counter+'\n}'
const add=member=>source.replace(counter,counter+'\n '+member)
const path='Scripts/Powers/Frost.cs'
async function scan(sources){
 const info=await parseClass('',{kind:'structureBatch'},sources)
 assert.ok(Array.isArray(info),info.error)
 return sources.map((text,i)=>({path:i?'Scripts/More'+i+'.cs':path,origin:'手写',fingerprint:fingerprint(text),...info[i]}))
}
const query=(files,read)=>flowCatalog({files},{text:async file=>({text:read(file)})})

test('catalog reads a verified Counter model and both preset shapes without requiring write access',async()=>{
 const sources=[
  '\uFEFF// class Fake : PowerModel { }\r\n'+add(instance+'\n '+negative)
   .replace('PowerModel','global::MegaCrit.Sts2.Core.Models.PowerModel')
   .replace('Powers;','Powers {').replace('class Frost','class\n Frost').replaceAll('\n','\r\n')+'}',
  ['using MegaCrit.Sts2.Core.Entities.Powers;','using BaseLib.Abstracts;',
   'namespace ModStudio.Generated;','public class Snow : CustomPowerModel {',
   'public override PowerType Type => PowerType.Buff;',counter,
   'public override string? CustomPackedIconPath => "res://Demo/images/powers/Snow.png";','}'].join('\n'),
  ['using STS2RitsuLib.Interop.AutoRegistration;','using STS2RitsuLib.Scaffolding.Content;',
   'namespace Demo;','[RegisterPower]','public sealed class Tempest : ModPowerTemplate {',
   'public override PowerType Type => PowerType.Debuff;',counter,
   'public override PowerAssetProfile AssetProfile => new(IconPath: "res://Demo/p.png", BigIconPath: "res://Demo/p.png");','}'].join('\n')
 ]
 const files=await scan(sources)
 files[1].origin=files[2].origin='预设生成'
 files[1].path='Scripts/ModStudio/Generated/Powers/Snow.cs'
 assert.deepEqual(await query(files,f=>sources[files.findIndex(x=>x.path===f)]),[
  {type:'Demo.Powers.Frost',file:path,line:4,powerType:'Buff'},
  {type:'Demo.Tempest',file:files[2].path,line:5,powerType:'Debuff'},
  {type:'ModStudio.Generated.Snow',file:files[1].path,line:4,powerType:'Buff'}
 ])
})

test('catalog rejects lookalikes, missing and computed stacking, unsafe identities and ambiguous declarations',async()=>{
 const bad=[
  ...['abstract','partial','static'].map(m=>source.replace('sealed',m)),
  ...['Frost<T>','Frost()','@Frost','@class','雪'].map(n=>source.replace('Frost',n)),
  ...['Other.PowerModel','MyBase','ModTemporaryAppliedPowerTemplate','PowerModel<int>'].map(b=>source.replace('PowerModel',b)),
  source.replace('namespace Demo.Powers;',''),source.replace('Demo.Powers','MegaCrit.Sts2.Core.Models.Powers'),
  source.replace('Demo.Powers','Demo.@namespace'),source.replace('Demo.Powers','Demo.例'),
  source+'\nclass Other {}',add('class Inner {}'),'using PowerModel = Fraud.Model;\n'+source,
  'global using PowerModel = Fraud.Model;\n'+source,'#if DEBUG\nclass Other {}\n#endif\n'+source,
  '/* '+source+' */\n'+source.replace('PowerModel','CardModel'),
  source.replace(counter,'// '+counter),source.replace(counter,'string Text => "'+counter+'";'),
  source.replace(counter,'/* '+counter+' */'),source.replace('override PowerStackType','new PowerStackType'),
  source.replace('Counter','None'),source.replace('Counter','Single'),source.replace('=> PowerStackType','=> ok ? PowerStackType.Single : PowerStackType'),
  add(counter),add(instance.replace('None','Instanced')),add(instance.replace('None','InstancedPerApplier')),
  add(instance.replace('PowerInstanceType.None','Other.None')),add(negative.replace('false','true')),
  add(negative.replace('false','Check()')),add(negative.replace('false','true').replace('AllowNegative','@AllowNegative')),
  add(negative.replace('false','true').replace('AllowNegative','AllowNegat\\u0069ve'))
 ]
 const files=await scan(bad)
 for(const [i,file] of files.entries())assert.deepEqual(await query([file],()=>bad[i]),[],bad[i])
})

test('catalog checks the current hash, source location, unique short name and file boundaries',async()=>{
 const [file,other,shadow]=await scan([source,source.replace('Demo.Powers','Other'), 'namespace Demo; class PowerModel {}'])
 const read=()=>source
 assert.deepEqual(await query([file],read),[{type:'Demo.Powers.Frost',file:path,line:2,powerType:'Buff'}])
 assert.deepEqual(await query([file,other],read),[])
 assert.deepEqual(await query([file,shadow],read),[])
 assert.deepEqual(await query([file],()=>source+' '),[])
 assert.deepEqual(await query([file],()=>{throw Error('deleted')}),[])
 for(const edit of [{namespace:'Other'},{line:1},{className:'Other'},{kind:'RecordDeclaration'},{partial:true}]){
  assert.deepEqual(await query([{...file,declarations:[{...file.declarations[0],...edit}]}],read),[])
 }
 let reads=0
 for(const edit of [{large:true},{parseFailed:true},{declarations:[]},
  ...['Other.cs','Scripts/../Other.cs','Scripts/C:/x.cs','Scripts/x.cs.txt','Scripts/./x.cs','Scripts/..\\x.cs'].map(path=>({path}))]){
  assert.deepEqual(await query([{...file,...edit}],()=>{reads++;return source}),[])
 }
 assert.equal(reads,0)
})
