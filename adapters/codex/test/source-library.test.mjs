import test from 'node:test'
import assert from 'node:assert/strict'
import {createElement as h} from 'react'
import {renderToStaticMarkup as html} from 'react-dom/server'
import {SourceLibraryEditor,sourceLibraryModel} from '../src/shell/source-library.mjs'
import {beginForm} from '../src/shell/content-form.mjs'

const loc=(suffix,value,lang='zhs')=>({key:'locale:'+lang+':DEMO-FOG.'+suffix,value,type:'textarea'})
const fog={className:'Fog',file:'Fog.cs',title:'雾',namespace:'Demo',uid:'old',localizationKey:'DEMO-FOG'}
test('five original-file screens share the preview, render typed controls once and never offer a preset write',()=>{
  for(const [tab,key] of Object.entries({powers:'MaxStacks',potions:'OnUse.Heal',relics:'BeforeCombatStart.Block',events:'Pay.GoldCost',enchantments:'BonusDamage'})){
    const ctx={tab,drafts:{},state:{project:{modId:'Demo'}},contentTools:{TYPE_LABEL:{},RARITY_LABEL:{},GameCard:()=>null,generateCardDescription:()=>''}}
    const source={...fog,stages:[{id:'INITIAL',title:'入口',options:[{id:'PAY',title:'支付',target:'END'}]},{id:'END',terminal:true}]}
    const fields=[{key,label:key,value:3,type:'number'},loc('description','原始说明'),{...loc('title','原名'),type:'text'},
      {key:'Locked',label:'只读',readOnly:true,reason:'存在多个候选',value:7}]
    if(tab==='events')fields.push(loc('pages.INITIAL.options.PAY.title','岔路'),loc('pages.INITIAL.options.PAY','另一路'),
      loc('pages.INITIAL.options.PAY.description','支付说明'),loc('pages.SIDE.description','支路'))
    if(tab==='powers')fields.push({key:'Type',value:'Buff',options:['Buff','Debuff'],type:'select'})
    if(tab==='enchantments')fields.push(loc('extraCardText','附文'))
    const page=html(h(SourceLibraryEditor,{ctx,entry:fog,source,fields,values:{[key]:'9'},type:tab,actions:'预览本条目修改'}))
    for(const f of fields)assert.equal(page.split('data-entry-field="'+f.key+'"').length-1,f.readOnly?0:1,tab+' '+f.key)
    assert.match(page,/ct-full[^"]*ct-sourceLibrary|ct-sourceLibrary[^"]*ct-full/)
    assert.match(page,/ms2-presetGrid[\s\S]*ms2-presetMain[\s\S]*ms2-card ms2-form[\s\S]*ms2-fields[\s\S]*ms2-presetSide[\s\S]*ct-previewHead/)
    assert.doesNotMatch(page,/<details|ct-editGrid|分区编辑|完整表单/)
    if(tab==='events')assert.match(page,/ms2-eventStage[\s\S]*ct-stage-0[\s\S]*ct-option-0-0/)
    assert.match(page,/存在多个候选/)
    assert.match(page,/value="9"/)
    assert.doesNotMatch(page,/保存预设|预计生成文件|添加选项/)
  }
})
test('source form preserves language scope, field origins, disabled states and the original-file confirmation boundary',()=>{
  const ctx={tab:'powers',drafts:{},state:{project:{modId:'Demo'}},contentTools:{TYPE_LABEL:{},RARITY_LABEL:{}}}
  const title={...loc('title','晨雾'),file:'Demo/localization/zhs/powers.json',line:8,type:'text'}
  const en=loc('title','Fog','en')
  const desc={...loc('description','保留\n换行'),readOnly:true}
  const props={ctx,entry:fog,source:fog,fields:[en,title,desc],values:{[title.key]:'薄雾',[en.key]:'Mist'},type:'状态',disabled:true}
  const page=html(h(SourceLibraryEditor,{...props,actions:'内嵌源码'}))
  assert.match(page,/内嵌源码/)
  assert.match(page,/编辑与预览语言/)
  assert.match(page,/<fieldset[^>]*disabled/)
  assert.match(page,/powers.json · 第 8 行/)
  assert.match(page,/value="薄雾"/)
  assert.match(page,/<textarea[^>]*readonly[^>]*>保留\n换行<\/textarea>/i)
  assert.doesNotMatch(page,/Mist|data-entry-field="locale:en:/)
  const diff=html(h(SourceLibraryEditor,{...props,diff:{},actions:'确认修改本条目',status:'核对差异'}))
  assert.match(diff,/确认修改本条目[\s\S]*核对差异[\s\S]*ms2-presetSide[\s\S]*薄雾/)
  assert.doesNotMatch(diff,/data-entry-field|编辑与预览语言|保存预设/)
})
test('library preview uses current source, ignores orphaned and read-only edits and keeps each language separate',()=>{
  const zh=loc('title','晨雾'),en=loc('title','Fog','en'),desc=loc('description','说明')
  const fields=[en,zh,desc,{key:'Type',type:'select',value:'Buff'},{key:'StackType',readOnly:true,value:null,reason:'表达式'}]
  const inputs={Type:'Debuff',StackType:'Single',className:'Bad',[zh.key]:'新雾',[desc.key]:''}
  const model=sourceLibraryModel({...fog,stackType:'Counter'},fields,inputs)
  assert.equal(model.draft.title,'新雾')
  assert.equal(model.draft.description,'')
  assert.equal(model.draft.powerType,'Debuff')
  assert.equal(model.draft.stackType,'Counter')
  assert.equal(model.draft.className,'Fog')
  assert.equal(sourceLibraryModel(fog,fields,inputs,'en').draft.title,'Fog')
})
test('event option title is never the event title; routes and each method survive independently',()=>{
  const page=loc('pages.INITIAL.description','原始页'),option=loc('pages.INITIAL.options.PAY.title','支付')
  const price={key:'Pay.GoldCost',type:'number',value:12}
  const event={...fog,stages:[{id:'INITIAL',options:[{id:'PAY',title:'PAY',target:'ROAD'}]},{id:'ROAD',terminal:true}]}
  const {draft,effects}=sourceLibraryModel(event,[option,page,price],{[option.key]:'绕路',[page.key]:'岔路',[price.key]:'0'})
  assert.equal(draft.title,fog.title)
  assert.equal(draft.stages[0].description,'岔路')
  assert.deepEqual(draft.stages[0].options,[{id:'PAY',title:'绕路',target:'ROAD'}])
  assert.equal(event.stages[0].options[0].title,'PAY')
  assert.equal(effects[0].value,'0')
  const short=loc('pages.INITIAL.options.PAY','支付')
  const preview=sourceLibraryModel(event,[short],{[short.key]:'付款'}).draft.stages[0].options[0]
  assert.equal(preview.title,'付款')
  assert.equal(preview.description,undefined)
})
test('distinct relic hooks, potion target and healing, enchantment text and bonuses preview live',()=>{
  const keys=['BeforeCombatStart.Block','AfterCombatEnd.Block','BonusDamage']
  const source={...fog,hooks:['BeforeCombatStart','AfterCombatEnd'],timings:['combat-start','combat-end']}
  const fields=keys.map(key=>({key,value:3,type:'number'}))
  const {draft,effects}=sourceLibraryModel(source,fields,{[keys[0]]:'6'})
  assert.deepEqual(effects.map(f=>f.value),['6',3,3])
  assert.deepEqual(draft.timings,source.timings)
  const potion=sourceLibraryModel(fog,[{key:'Target',value:'Self'},{key:'OnUse.Heal',value:3}],{Target:'AnyEnemy','OnUse.Heal':'8'})
  assert.equal(potion.draft.target,'AnyEnemy')
  assert.equal(potion.draft.heal,'8')
  const text=loc('extraCardText','原附文')
  assert.equal(sourceLibraryModel(fog,[text],{[text.key]:'新附文'}).draft.extraText,'新附文')
})
test('import does not invent template values or retain file identity; nested route evidence stays independent',()=>{
  const defaults=()=>({powerType:'Buff',rarity:'Common',usage:'CombatOnly',showAmount:true,value:1,title:'模板',act:'Glory'})
  let uid=0
  const contentTools={newPower:defaults,newRelic:defaults,newSimple:defaults,uid:()=>String(++uid),uniqueClassName:n=>n}
  for(const [tab,key] of Object.entries({powers:'powerType',potions:'usage',enchantments:'showAmount',relics:'value',events:'act'})){
    const source={...fog,stages:[{id:'INITIAL',uid:'old1',options:[{id:'GO',uid:'old2',target:'END'}]},{id:'END',terminal:true}],timings:['combat-end','pickup'],hooks:['AfterCombatEnd','AfterObtained']}
    const {value}=beginForm({tab,contentTools,drafts:{},state:{project:{}}},source,'import')
    assert.notEqual(value[key],defaults()[key],tab)
    assert.notEqual(value.uid,source.uid)
    assert.notEqual(value.className,source.className)
    assert.equal(value.file,undefined)
    assert.equal(value.localizationKey,undefined)
    if(tab==='events'){
      assert.notEqual(value.stages[0].uid,'old1')
      assert.notEqual(value.stages[0].options[0].uid,'old2')
      assert.equal(value.stages[0].options[0].target,'END')
    }
    if(tab==='relics'){
      assert.deepEqual(value.timings,source.timings)
      assert.deepEqual(value.hooks,source.hooks)
      assert.notEqual(value.timings,source.timings)
    }
  }
  const missing=beginForm({tab:'events',contentTools,drafts:{},state:{project:{}}},fog,'import')
  assert.equal(missing.value.stages[0].options.length,0)
  assert.match(missing.manual.join(''),/初始页/)
})
