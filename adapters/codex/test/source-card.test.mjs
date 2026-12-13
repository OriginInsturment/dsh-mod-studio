import test from 'node:test'
import assert from 'node:assert/strict'
import {createElement as h} from 'react'
import {renderToStaticMarkup as html} from 'react-dom/server'
import {SourceCardEditor,sourceCardModel} from '../src/shell/source-card.mjs'
import {cardCollections} from '../src/shell/source-card-collections.mjs'
import {revisionFields} from '../src/shell/card-revision-model.mjs'
import {editValues} from '../src/shell/entry-editor.mjs'

const card={className:'Test',file:'Test.cs',type:'Attack',title:'原卡',cost:1,
  description:'造成{Damage:diff()}点伤害',descriptionRich:'旧值',descriptionUpgradedRich:'旧升级值',
  damage:6,powers:[{name:'InnerStrengthPower',amount:15}],varUpgrades:{InnerStrengthPower:5},
  dynamicVars:[{name:'Damage',value:6},{name:'InnerStrengthPower',value:15},{name:'Other',value:4}]}
const num=(key,value)=>({key,value,label:key,type:'number',file:card.file})
const locale=(lang,suffix,value)=>({key:'locale:'+lang+':TEST.'+suffix,label:suffix+' '+lang,value,type:suffix==='title'?'text':'textarea'})
const raw=[num('Damage',6),num('UpgradeDamage',9),num('Power.InnerStrengthPower',15),num('UpgradePower.InnerStrengthPower',20),
  locale('eng','title','Card'),locale('zhs','title','原卡'),locale('zhs','description','获得{InnerStrengthPower:diff()}层'),
  {...num('Cost',null),readOnly:true,reason:'计算费用'}]
const fields=revisionFields(card,raw)
test('原卡预览保留身份，使用本地化原文动态渲染而非扫描缓存，升级优先使用最终值',()=>{
  const input={Damage:'7','Power.InnerStrengthPower':'17','UpgradePower.InnerStrengthPower':'21','locale:zhs:TEST.title':'新名',Cost:'8'}
  const model=sourceCardModel(card,fields,input)
  assert.equal(model.card.file,card.file)
  assert.equal(model.card.uid,undefined)
  assert.equal(model.card.title,'新名')
  assert.equal(model.card.cost,'8')
  assert.equal(card.cost,1)
  assert.equal(model.card.descriptionRich,undefined)
  assert.equal(model.card.descriptionUpgradedRich,undefined)
  assert.equal(model.card.descriptionManual,true)
  assert.equal(model.card.description,'获得{InnerStrengthPower:diff()}层')
  assert.equal(model.card.dynamicVars.find(x=>x.name==='Damage').upgrade,3)
  assert.equal(model.card.dynamicVars.find(x=>x.name==='InnerStrengthPower').upgrade,4)
  assert.equal(model.card.powers[0].amount,17)
  assert.equal(model.card.powers[0].upgrade,4)
  assert.equal(card.powers[0].amount,15)
  assert.equal(model.card.dynamicVars.find(x=>x.name==='Other').value,4)
  assert.equal(model.value('UpgradeDamage'),10)
  assert.equal(sourceCardModel(card,fields,input,'eng').card.title,'Card')
})
test('明确保留旧最终值时必须提交，以免基础变更后自动增加；未编辑的升级不提交',()=>{
  assert.deepEqual(editValues(fields,{Damage:'7',UpgradeDamage:'9'}),{Damage:7,UpgradeDamage:9})
  assert.deepEqual(editValues(fields,{Damage:'7'}),{Damage:7})
  assert.deepEqual(editValues(fields,{'Power.InnerStrengthPower':'17','UpgradePower.InnerStrengthPower':'20'}),{'Power.InnerStrengthPower':17,'UpgradePower.InnerStrengthPower':20})
})
test('原卡编辑与完整表单同序同节，原公式字段与缺失字段可填写并标记手动合并，保留语言与实时预览',()=>{
  const ctx={state:{project:{modId:'Test'}},contentTools:{GameCard:({card})=>h('span',null,'预览：'+card.title)}}
  const page=fields=>html(h(SourceCardEditor,{ctx,card,entry:{file:card.file},fields,values:{HasBlock:true,Starter:true}}))
  const rendered=page(fields)
  assert.match(rendered,/ct-full.*ms2-presetGrid.*ms2-presetMain.*ms2-card ms2-form.*ms2-fields.*类名.*名称.*费用.*计算费用.*类型.*稀有度.*目标.*卡池类.*X 费/s)
  assert.deepEqual([...rendered.matchAll(/class="ms2-sectionTitle">([^<]+)/g)].map(m=>m[1]),
    ['攻击','格挡','抽牌与能量','施加 / 获得状态','语义效果','卡牌关键词','动态变量','悬浮提示（ExtraHoverTips）','卡图与卡框','描述'])
  assert.match(rendered,/ms2-presetSide.*ms2-cardPreviewWrap.*预览：原卡.*实时预览.*显示升级后预览.*预览语言/s)
  const keys=[...rendered.matchAll(/data-entry-field="([^"]+)"/g)].map(m=>m[1])
  for(const field of fields){
    if(['list','rows'].includes(field.type))assert.ok(rendered.includes('data-entry-collection="'+field.key+'"'))
    else assert.equal(keys.filter(k=>k===field.key).length,1,field.key)
  }
  assert.doesNotMatch(rendered,/保存预设|预计生成文件|role="dialog"|分区编辑|只读|readonly=|disabled=/i)
  assert.match(rendered,/手动合并.*data-entry-field="Cost".*data-entry-field="locale:eng:TEST.description"/s)
  const unbound=page(revisionFields(card,[]))
  assert.match(unbound,/Test.cs.*InnerStrengthPower.*手动合并.*预览：原卡/s)
  assert.match(unbound,/data-entry-field="Title".*data-entry-field="Description"/s)
  assert.doesNotMatch(unbound,/只读|readonly=|disabled=/i)
})
test('核对差异时不显示可编辑字段；确认控件与实时卡面保留',()=>{
  const ctx={state:{project:{modId:'Test'}},contentTools:{GameCard:({card})=>h('span',null,'预览：'+card.damage)}}
  const props={ctx,card,entry:{file:card.file},fields,values:{Damage:'11'},disabled:true,status:'检查原文',actions:'确认修改本卡'}
  const full=html(h(SourceCardEditor,props))
  assert.match(full,/<fieldset[^>]+disabled=.*升级后伤害.*data-entry-field="UpgradeDamage"[^>]*value="14"/s)
  const diff=html(h(SourceCardEditor,{...props,diff:{}}))
  assert.match(diff,/确认修改本卡.*检查原文.*预览：11/s)
  assert.doesNotMatch(diff,/data-entry-field/)
})
test('类型和稀有度显示完整选项，超出原文件权限时标为手动合并；格挡与升级后费用跟随输入',()=>{
  const ctx={state:{project:{modId:'Test'}},contentTools:{GameCard:()=>null,TYPE_LABEL:{Skill:'技能',Attack:'攻击'}}}
  const allowed=[{type:'select',key:'Type',value:'Attack',options:['Attack','Skill'],label:'类型'},
    {type:'select',key:'Rarity',value:'Common',options:['Common','Rare'],label:'稀有度'},
    num('Cost',2),num('Block',5),num('UpgradeBlock',8)]
  const source={...card,costUpgrade:-1,hasBlock:true}
  const render=values=>html(h(SourceCardEditor,{ctx,card:source,entry:{file:card.file},fields:revisionFields(source,allowed),values}))
  const page=render({Cost:'4',Type:'Skill',Block:'9'})
  const label=(html,key)=>html.match(/<label\b[^>]*>.*?<\/label>/gs).find(tag=>tag.includes('data-entry-field="'+key+'"'))
  assert.match(label(page,'Type'),/value="Skill" selected="">技能<\/option>/)
  const pending=render({Type:'Status',Rarity:'Quest'})
  for(const [key,value] of [['Type','Status'],['Rarity','Quest']]){
    const original=label(page,key)
    assert.doesNotMatch(original,/手动合并/)
    for(const extra of ['Status','Curse','Quest'])assert.ok(original.includes('value="'+extra+'"'))
    const changed=label(pending,key)
    assert.match(changed,/手动合并/)
    assert.ok(changed.includes('value="'+value+'" selected=""'))
  }
  assert.match(page,/升级后费用：3.*data-entry-field="Block"[^>]*value="9".*data-entry-field="UpgradeBlock"[^>]*value="12"/s)
  for(const f of allowed)assert.equal(page.split('data-entry-field="'+f.key+'"').length-1,1,f.key)
})
test('a uniquely scanned power supplies its localized label, never its identity',()=>{
  const project={modId:'Test',powers:[{className:'InnerStrengthPower',title:'底力'}]}
  const ctx={state:{project},contentTools:{GameCard:()=>null}}
  const render=()=>html(h(SourceCardEditor,{ctx,card,entry:{file:card.file},fields,values:{}}))
  assert.match(render(),/底力 · 15/)
  assert.match(render(),/data-entry-field="Power.InnerStrengthPower"/)
  project.powers.push({className:'InnerStrengthPower',title:'同名'})
  assert.doesNotMatch(render(),/底力 · 15/)
})
test('本卡修改稿回显开关、语言、卡图与替换后的状态和变量，不混入扫描缓存或改动原卡',()=>{
  const source={...card,image:'old.png',imageResPath:'res://old.png',imageExists:false}
  const expanded=revisionFields(source,raw)
  const input={ClassName:'Changed',Pool:'NewPool',CostX:true,CostUpgrade:-1,Hits:'3',Damage:'8',HasAttack:false,
    HasBlock:true,Block:'4',UpgradeBlock:'7',Cards:'2',UpgradeCards:'4',Energy:'1',
    Keywords:['Retain'],UpgradeKeywordsAdded:['Ethereal'],HoverTips:['energy'],
    Starter:true,StarterCount:'3',StarterFor:'Hero',Appearance:'generated',Portrait:'new.png',Frame:'new-frame.png',
    'Power.InnerStrengthPower':'12',Powers:[{key:'Power.InnerStrengthPower',name:'NewPower',target:'Self'},
      {key:'',name:'Ice',amount:2,after:1,target:'AnyEnemy'}],
    DynamicVars:[{name:'Charge',value:9,after:6,className:'ChargeVar'}],
    'locale:eng:TEST.description':'Deal {Charge:diff()}.'}
  const {card:draft}=sourceCardModel(source,expanded,input,'eng')
  assert.equal(draft.description,'Deal {Charge:diff()}.')
  assert.equal(draft.image,'new.png')
  assert.equal(draft.imageExists,undefined)
  assert.equal(draft.damage,0)
  assert.equal(draft.upgradeDraw,2)
  assert.equal(draft.upgradeBlock,3)
  assert.deepEqual(draft.powers,[{name:'NewPower',target:'Self',amount:12,upgrade:5},
    {name:'Ice',target:'AnyEnemy',amount:2,upgrade:-1}])
  assert.deepEqual(draft.dynamicVars.find(x=>x.name==='Charge'),{name:'Charge',value:9,upgrade:-3,className:'ChargeVar'})
  assert.ok(!draft.dynamicVars.some(x=>['Other','InnerStrengthPower','Damage'].includes(x.name)))
  for(const key of ['ClassName','Pool','CostX','CostUpgrade','Hits','Starter','StarterCount','StarterFor',
    'Appearance','Portrait','Frame','HoverTips','Keywords','UpgradeKeywordsAdded']){
    assert.deepEqual(draft[key[0].toLowerCase()+key.slice(1)],input[key])
  }
  assert.equal(source.image,'old.png')
  assert.equal(source.imageExists,false)
  assert.equal(sourceCardModel(source,expanded,{}).card.image,'old.png')
  assert.deepEqual(sourceCardModel(source,expanded,{Powers:[]}).card.powers,[])
})
test('原文件已移除状态后恢复旧修改稿，层数仍可编辑但不重新授予原文件写权限',()=>{
  const ctx={state:{project:{}},contentTools:{GameCard:()=>null}}
  const clean={file:'Test.cs',className:'Test'},current=revisionFields(clean,[])
  const values={Powers:[{key:'Power.Old',name:'Old',target:'Self'}],'Power.Old':'7','UpgradePower.Old':'11'}
  const page=html(h(SourceCardEditor,{ctx,card:clean,entry:{file:clean.file},fields:current,values}))
  assert.match(page,/手动合并.*data-entry-field="Power.Old"[^>]*value="7".*原状态已变更.*data-entry-field="UpgradePower.Old"[^>]*value="11"/s)
  assert.equal(sourceCardModel(clean,current,values).card.powers[0].upgrade,4)
  assert.deepEqual(editValues(current,values)['Power.Old'],undefined)
  assert.ok(!current.some(f=>f.key==='Power.Old'))
})

test('新增、填写、删除各类集合，原状态改名仍按原始键关联，新增状态独立保存最终值',()=>{
  const ctx={state:{project:{}},contentTools:{}}
  const values={}
  const update=(key,v)=>{values[key]=v}
  function controls(){
    const {index,value}=sourceCardModel(card,fields,values)
    const groups=cardCollections({ctx,index,value,update,basic:()=>null})
    const byKey=new Map()
    function visit(child){
      if(Array.isArray(child))return child.forEach(visit)
      if(!child?.props)return
      const p=child.props
      if(p.onChange)byKey.set(p['data-entry-field'],raw=>p.onChange({target:{value:raw}}))
      if(p.onClick)byKey.set(p['aria-label']||p.children,p.onClick)
      visit(p.children)
    }
    visit([groups.powers,groups.variables,groups.semantic,groups.refs('Keywords','关键词'),groups.refs('HoverTips','悬浮提示')])
    return byKey
  }
  const change=(label,raw)=>controls().get(label)(raw)
  change('Powers.0.name','Revised')
  assert.equal(values.Powers[0].key,'Power.InnerStrengthPower')
  assert.equal(fields.find(f=>f.key==='Powers').value[0].name,'InnerStrengthPower')
  change('添加状态')
  change('Powers.1.name','Added')
  change('Powers.1.amount','5')
  change('Powers.1.after','9')
  change('移除状态 1')
  assert.deepEqual(values.Powers,[{key:'',name:'Added',target:'card',amount:5,after:9}])
  assert.equal(sourceCardModel(card,fields,values).card.powers[0].upgrade,4)
  change('移除动态变量 1')
  for(const [key,label,suffix,val] of [['DynamicVars','动态变量','.name','Count'],['SemanticEffects','语义效果','.action','block'],
    ['Keywords','关键词','','Retain'],['HoverTips','悬浮提示','','static:Block']]){
    change('添加'+label)
    change(key+'.0'+suffix,val)
    assert.equal(suffix?values[key][0][suffix.slice(1)]:values[key][0],val)
    change('移除'+label+' 1')
    assert.deepEqual(values[key],[])
  }
})
