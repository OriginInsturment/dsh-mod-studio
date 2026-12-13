import test from 'node:test'
import assert from 'node:assert/strict'
import {revisionFields,revisionDirty,revisionDirectFields,manualChanges,revisionOmitted} from '../src/shell/card-revision-model.mjs'

const card={file:'Scripts/Cloud.cs',className:'Cloud',title:'云',description:'获得{Mist:diff()}。',cost:1,costUpgrade:-1,
  pools:['CloudPool','SharedPool'],type:'Skill',rarity:'Uncommon',target:'Self',hasAttack:false,hits:2,block:5,
  draw:2,upgradeDraw:1,energy:1,upgradeEnergy:0,starter:true,starterCount:3,starterFor:'Sky',
  keywords:['Exhaust'],hoverTips:['power:Mist'],upgradeKeywordsAdded:['Retain'],upgradeKeywordsRemoved:['Exhaust'],
  powers:[{name:'Mist',amount:3,target:'Self'}],varUpgrades:{Mist:2,Extra:-1},
  dynamicVars:[{name:'Damage',value:6},{name:'Mist',value:3},{name:'Extra',value:8,className:'ExtraVar'}],
  semanticEffects:[{action:'draw',amount:1,times:2,target:'Self'}],portrait:'res://cloud.png',frame:'res://frame.png'}
const num=(key,value)=>({key,value,type:'number',label:key,file:card.file,line:7})
const locale=(lang,suffix,value)=>({key:'locale:'+lang+':DEMO-CLOUD.'+suffix,value,label:suffix,
  type:suffix==='title'?'text':'textarea',file:'Demo/localization/'+lang+'/cards.json'})
const raw=[num('Cost',1),num('Damage',6),num('UpgradeDamage',9),num('Block',5),
  num('Power.Mist',3),num('UpgradePower.Mist',5),locale('zhs','title','云'),locale('zhs','description',card.description),
  locale('eng','title','Cloud'),{key:'Target',label:'目标',type:'select',options:['Self','AnyAlly'],value:'Self'}]
const fields=revisionFields(card,raw)
const values=fields=>Object.fromEntries(fields.map(f=>[f.key,f.value]))
const all=values(fields)
const direct=input=>revisionDirectFields(fields,input).map(f=>f.key)
const manual=input=>manualChanges(card,fields,input).map(f=>f.key)

test('读取权限逐项继承，补齐未扫描字段、开关和缺少的语言键不赋予写权限',()=>{
  const byKey=new Map(fields.map(f=>[f.key,f]))
  assert.equal(byKey.size,fields.length)
  assert.ok(fields.every(f=>f.key&&f.label&&f.type&&f.guide&&!f.readOnly))
  assert.deepEqual(direct({}).sort(),raw.map(f=>f.key).sort())
  for(const row of raw)for(const [k,v] of Object.entries(row))assert.deepEqual(byKey.get(row.key)[k==='options'?'writeOptions':k],v)
  assert.equal(byKey.get('locale:eng:DEMO-CLOUD.description').manual,true)
  assert.equal(all['locale:eng:DEMO-CLOUD.description'],'')
  assert.equal(all.HasAttack,true)
  assert.equal(all.HasBlock,true)
  assert.equal(all.Pool,'CloudPool、SharedPool')
  assert.deepEqual([all.CostUpgrade,all.Hits,all.Cards,all.UpgradeCards,all.Energy,all.UpgradeEnergy],[-1,2,2,3,1,1])
  assert.deepEqual([all.Starter,all.StarterCount,all.StarterFor,all.Appearance],[true,3,'Sky','starter'])
  assert.deepEqual([all.Portrait,all.Frame],[card.portrait,card.frame])
  assert.deepEqual(all.DynamicVars,[{name:'Extra',className:'ExtraVar',value:8,after:7}])
  assert.deepEqual(all.Powers,[{key:'Power.Mist',name:'Mist',target:'Self'}])
  assert.deepEqual(all.SemanticEffects,card.semanticEffects)
  assert.deepEqual([all.Keywords,all.UpgradeKeywordsAdded,all.UpgradeKeywordsRemoved,all.HoverTips],
    [card.keywords,card.upgradeKeywordsAdded,card.upgradeKeywordsRemoved,card.hoverTips])
})

test('完整的类型、稀有度、目标选项仅扩展修改稿，不扩展主机白名单',()=>{
  const input=[
    {key:'Type',value:'Attack',type:'select',options:['Attack','Skill','Power']},
    {key:'Rarity',value:'Common',type:'select',options:['Basic','Common','Uncommon','Rare','Event','Ancient','Token']},
    {key:'Target',value:'Self',type:'select',options:['Self','AnyEnemy']}]
  const snapshot=structuredClone(input)
  const rows=revisionFields(card,input)
  for(const source of input){
    const row=rows.find(f=>f.key===source.key)
    assert.deepEqual(row.writeOptions,source.options)
    assert.equal(row.options.length,new Set(row.options).size)
    for(const option of source.key==='Target'?['Osty']:['Status','Curse','Quest']){
      const change={[source.key]:option}
      assert.ok(row.options.includes(option))
      assert.ok(!revisionDirectFields(rows,change).some(f=>f.key===source.key))
      assert.deepEqual(manualChanges(card,rows,change).map(d=>d.key),[source.key])
    }
  }
  const mixed={Type:'Skill',Rarity:'Quest',Target:'AnyEnemy'}
  assert.deepEqual(revisionDirectFields(rows,mixed).map(f=>f.key),['Type','Target'])
  assert.deepEqual(manualChanges(card,rows,mixed).map(d=>d.key),['Rarity'])
  assert.equal(revisionDirty(rows,values(input)),false)
  const again=revisionFields(card,rows)
  assert.deepEqual(manualChanges(card,again,mixed).map(d=>d.key),['Rarity'])
  assert.deepEqual(input,snapshot)
})

test('取消勾选、清空文字和数字、删除最后一行不等于没有输入，恢复原值后不再标记',()=>{
  const initial=revisionFields({...card,hits:0},raw)
  for(const [key,after] of [['Starter',false],['CostX',true],['ClassName',''],['Hits',''],['Cost',''],
    ['locale:zhs:DEMO-CLOUD.title',''],['Keywords',[]],['DynamicVars',[{...all.DynamicVars[0],value:''}]]]){
    const edits={[key]:after}
    assert.equal(revisionDirty(initial,edits),true,key)
    assert.deepEqual(manualChanges(card,initial,edits).map(d=>d.key),[key])
    const back={[key]:values(initial)[key]}
    assert.equal(revisionDirty(initial,back),false,key)
    assert.deepEqual(manualChanges(card,initial,back),[])
  }
  assert.equal(revisionDirty(initial,{Hits:'0',Starter:true,CostX:false,CustomText:''}),false)
  assert.equal(revisionDirty(initial,{}),false)
})

test('只读的公式或归属受保护项可填，原值优先于扫描值，不改变源对象',()=>{
  const original=[{...num('Cost',null),reason:'计算费用',readOnly:true},
    {...num('Block',11),reason:'登记冲突',readOnly:true},{...num('UpgradeBlock',null),readOnly:true},
    {...locale('zhs','title','原文'),readOnly:true,reason:'归属冲突'}]
  const source={...card,varUpgrades:{Block:2}}
  const snapshot=structuredClone([source,original])
  const rows=revisionFields(source,original),initial=values(rows)
  assert.deepEqual([initial.Cost,initial.Block,initial.UpgradeBlock,initial['locale:zhs:DEMO-CLOUD.title']],[1,11,13,'原文'])
  assert.equal(rows.find(f=>f.key==='Cost').reason,'计算费用')
  assert.ok(rows.every(f=>!f.readOnly&&f.manual))
  const edits={Cost:3,Block:'12','locale:zhs:DEMO-CLOUD.title':'新名'}
  assert.deepEqual(revisionDirectFields(rows,edits),[])
  const diff=manualChanges(source,rows,edits)
  assert.equal(diff.length,3)
  assert.match(diff.find(d=>d.key==='Block').guide,/Cloud.cs.*第 7 行.*BlockVar/)
  assert.match(diff.find(d=>d.key.startsWith('locale:')).guide,/zhs\/cards.json/)
  assert.deepEqual([source,original],snapshot)
})

test('空扫描也能新增整卡字段，但不产生预设或可写字段',()=>{
  const rows=revisionFields({},[])
  const empty=values(rows)
  for(const key of ['ClassName','Title','Description','CustomText','Pool','CostX','Damage','Hits','Block',
    'UpgradeDamage','UpgradeBlock','Energy','UpgradeEnergy','Cards','UpgradeCards','Powers','DynamicVars',
    'Keywords','HoverTips','SemanticEffects','Portrait','Frame','Starter','StarterFor','Appearance']){
    assert.ok(Object.hasOwn(empty,key),key)
  }
  assert.equal(empty.uid,undefined)
  const edits={Title:'新名',ClassName:'Mist',Description:'说明',CustomText:'备注',HasAttack:true,Damage:0,
    Powers:[{key:'',name:'Frost',target:'Self',amount:2,after:3}]}
  assert.deepEqual(revisionDirectFields(rows,edits),[])
  const diff=manualChanges({},rows,edits)
  assert.deepEqual(diff.map(d=>d.key).sort(),Object.keys(edits).sort())
  assert.match(diff.find(d=>d.key==='Powers').after,/Frost.*Self.*2.*3/)
})

test('改回原值时，数字字符串、集合副本、同一行键序变化均不产生差异',()=>{
  const reset={...structuredClone(all),Damage:'06',Hits:'2',DynamicVars:[{after:'7',value:'8',className:'ExtraVar',name:'Extra'}]}
  assert.equal(revisionDirty(fields,reset),false)
  assert.deepEqual(manual(reset),[])
  const edits={...reset,DynamicVars:[{...reset.DynamicVars[0],value:9}],Keywords:[]}
  assert.equal(revisionDirty(fields,edits),true)
  assert.deepEqual(manual(edits).sort(),['DynamicVars','Keywords'])
  const diff=manualChanges(card,fields,edits)
  assert.ok(diff.every(d=>!d.after.includes('[object Object]')))
  assert.match(diff.find(d=>d.key==='DynamicVars').after,/Extra.*9/)
})

test('开关改变时对应直接数值只进修改稿，不影响其他字段',()=>{
  const edits={HasAttack:false,Damage:7,UpgradeDamage:10,HasBlock:false,Block:'6',CostX:true,Cost:2,Target:'AnyAlly'}
  const unsafe=['Cost','Block','Damage','UpgradeDamage']
  assert.ok(unsafe.every(key=>!direct(edits).includes(key)))
  assert.ok(direct(edits).includes('Target'))
  assert.deepEqual(manual(edits).sort(),Object.keys(edits).filter(k=>k!=='Target').sort())
  assert.deepEqual(manual({...edits,HasAttack:true,HasBlock:true,CostX:false}),[])
})

test('状态更名、转目标、移除或新行重名均不能借用原行的直接写权限',()=>{
  const old=all.Powers[0],extra={key:'',name:'Rain',target:'Self',amount:3,after:5}
  for(const Powers of [[],[{...old,name:'Fog'}],[{...old,target:'AnyAlly'}],[old,{...extra,name:'Mist'}]]){
    const edits={Powers,'Power.Mist':'6','UpgradePower.Mist':'8'}
    assert.deepEqual(manual(edits).sort(),Powers.length?Object.keys(edits).sort():['Powers'])
    assert.ok(!direct(edits).includes('Power.Mist'))
    assert.ok(!direct(edits).includes('UpgradePower.Mist'))
  }
  assert.deepEqual(manual({Powers:[extra,old],'Power.Mist':'5'}),['Powers'])
  assert.deepEqual(manual({Powers:[old],'Power.Mist':'5'}),[])
  assert.deepEqual(revisionOmitted(fields,{Powers:[extra]}),new Set(['Power.Mist','UpgradePower.Mist']))
  assert.deepEqual(revisionOmitted(fields,{Powers:[{...old,name:'Rain'}]}),new Set())
})

test('保留字面量既有权限，语言标签、越界数字、升级减值只能进入手工稿',()=>{
  const description='locale:zhs:DEMO-CLOUD.description'
  assert.deepEqual(manual({[description]:'获得{Mist:diff()}层。',Target:'AnyAlly',Cost:'0',Damage:'7',UpgradeDamage:'9'}),[])
  const edits={[description]:'获得{Fog:diff()}层。',Target:'None',Cost:'',Damage:8,UpgradeDamage:7}
  assert.deepEqual(manual(edits).sort(),Object.keys(edits).sort())
  assert.deepEqual(manual({Damage:'1.5'}),['Damage'])
  assert.deepEqual(manual({Damage:'99999'}),['Damage'])
  assert.deepEqual(manual({Cost:'100'}),['Cost'])
})

test('无升级语句时仅改基础仍可直写，显式保留旧最终值则要留在同一卡的修改稿',()=>{
  assert.deepEqual(manual({Block:'6'}),[])
  assert.deepEqual(manual({Block:'6',UpgradeBlock:'5'}),['Block','UpgradeBlock'])
  const changes=manualChanges(card,fields,{Block:'6',UpgradeBlock:'5'})
  assert.match(changes[1].after,/增量 -1/)
  assert.deepEqual(manual({Block:'5',UpgradeBlock:'5'}),[])
})

test('来源重复或无法确认的状态字段不开放写入；只有原文而未扫描到状态时仍可编辑',()=>{
  const rows=revisionFields({file:card.file,dynamicVars:[{name:'Sun',value:0}],varUpgrades:{Sun:2}},
    [num('Damage',3),num('Damage',9),{...num('Power.Sun',null),readOnly:true},num('Power.Rain',1)])
  const initial=values(rows)
  assert.equal(initial['Power.Sun'],0)
  assert.equal(initial['UpgradePower.Sun'],2)
  assert.deepEqual(initial.Powers.map(p=>p.name),['Sun','Rain'])
  const edits={'Power.Sun':1,'Power.Rain':2,Damage:5}
  assert.deepEqual(revisionDirectFields(rows,edits).map(f=>f.key),['Power.Rain'])
  assert.deepEqual(manualChanges({},rows,edits).map(d=>d.key),['Damage','Power.Sun'])
})
