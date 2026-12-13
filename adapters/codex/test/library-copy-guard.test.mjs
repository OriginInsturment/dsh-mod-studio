import test from 'node:test'
import assert from 'node:assert/strict'
import {beginForm,preparePreset,commitPreset} from '../src/shell/content-form.mjs'
import {inspectFields} from '../src/entry-fields.mjs'

let seq=0
const contentTools={uid:()=>String(++seq),uniqueClassName:n=>n+'2',normalizeEventDraft:x=>({...x,stages:x.stages.map(s=>({...s,
  options:s.options.map(({effects,...o})=>o)}))})}
const initial={uid:'old',className:'MyBuff',title:'晨雾'}
const context=(tab,rows=[],code=[])=>({tab,drafts:{[tab]:rows},state:{root:'temporary',project:{modId:'Demo',[tab]:code}},contentTools})
test('a missing inferred image is not converted into a broken preset icon when source metadata is stripped',()=>{
 for(const tab of ['powers','relics','potions','enchantments']){
   const row={...initial,image:'Missing.png',imageExists:false}
   const {value}=beginForm(context(tab),row,'import')
   assert.equal(value.icon,'')
   assert.ok(!value.image)
   const resource={...row,image:'Demo/images/Gone.png',icon:'res://Demo/images/Gone.png'}
   for(const icon of [resource.icon,'/Demo/images/Gone.png','Demo\\images\\Gone.png'])
     assert.equal(beginForm(context(tab),{...resource,icon},'import').value.icon,'')
   assert.equal(beginForm(context(tab),{...row,icon:'Explicit.png'},'import').value.icon,'Explicit.png')
   assert.equal(beginForm(context(tab),{...row,imageExists:true},'import').value.icon,'Missing.png')
 }
})
test('new names are distinct in the generated table and case-insensitive file system even at commit time',async()=>{
  for(const name of ['mybuff','MYBUFF','My_Buff','My__Buff','_MY_BUFF_']){
    const next={uid:'new',className:name,title:'夜雾'}
    for(const ctx of [context('powers',[initial]),context('powers',[],[initial])]){
      assert.match(preparePreset(ctx,next).issue,/类名|本地化/)
    }
    let prev={powers:[initial]}
    assert.equal(await commitPreset({...context('powers'),updateDrafts:f=>{prev=f(prev)},flushDrafts:async()=>true},next),false)
    assert.deepEqual(prev.powers,[initial])
  }
  assert.equal(preparePreset(context('powers',[initial],[initial]),{...initial,title:'新名'}).issue,'')
  const independent=context('powers')
  independent.drafts.relics=[initial]
  assert.equal(preparePreset(independent,{uid:'new',className:'My_Buff',title:'夜雾'}).issue,'')
})
const effects=[{action:'heal',amount:8}]
const event={...initial,stages:[{id:'INITIAL',uid:'start',title:'入口',options:[
  {uid:'a',id:'ONE',title:'选择一',target:'END',effects},
  {uid:'b',id:'TWO',title:'选择二',target:'END',effects:[{action:'gold',amount:3}]}
]},{id:'END',uid:'end',title:'结束',terminal:true,options:[]}]}
test('event edit and independent copy preserve structured option effects through normalization',()=>{
  const ctx=context('events',[event])
  for(const mode of ['edit','copy']){
    const {value}=beginForm(ctx,event,mode)
    const {preset,issue}=preparePreset(ctx,{...value,title:'新名称'})
    assert.equal(issue,'')
    assert.deepEqual(preset.stages[0].options.map(o=>o.effects),event.stages[0].options.map(o=>o.effects))
    assert.notEqual(preset.stages[0].options[0].effects,effects)
  }
})
test('full form preserves effects when options are renamed or reordered; ambiguous loss is rejected',async()=>{
  const {keepEventEffects}=await import('../src/shell/copy-guard.mjs')
  const next=contentTools.normalizeEventDraft(event)
  next.stages[0].options.reverse()
  next.stages[0].options[1].id='NEW_NAME'
  const result=keepEventEffects(event,next)
  assert.equal(result.issue,'')
  assert.deepEqual(result.preset.stages[0].options[1].effects,effects)
  next.stages[0].options.pop()
  assert.match(keepEventEffects(event,next).issue,/选项效果/)
  assert.ok(preparePreset({...context('events'),contentTools:{normalizeEventDraft:()=>next}},event).issue)
})
test('source copy reads the original binding and uses verified literal healing instead of a scanner zero',async()=>{
  const {readLibraryCopy}=await import('../src/shell/library-copy.mjs')
  const ctx=context('potions'),file='Scripts/Dew.cs'
  const source={className:'Dew',namespace:'Demo',file,title:'露珠',heal:0,cards:0,energy:0}
  const ref={kind:'potions',className:'Dew',namespace:'Demo',file}
  let calls=0
  ctx.api=async(action,args)=>{
    calls++
    assert.equal(action,'entry-read')
    assert.equal(args.mode,'source')
    assert.deepEqual(args.ref,ref)
    return inspectFields({ref,modId:'Demo',files:{[file]:'namespace Demo; public class Dew : CustomPotionModel { protected override async Task OnUse() { await CreatureCmd.Heal(Owner.Creature, 12); } }'}})
  }
  const copy=await readLibraryCopy(ctx,ref,source)
  assert.equal(calls,1)
  assert.equal(copy.heal,12)
  assert.equal(source.heal,0)
  assert.equal(beginForm(ctx,copy,'import').value.heal,12)
  ctx.api=async()=>({fields:[{key:'OnUse.Heal',readOnly:true,value:null}]})
  assert.ok([null,undefined,''].includes((await readLibraryCopy(ctx,ref,source)).heal))
  ctx.api=async()=>({fields:[{key:'OnUse.Heal',value:0}]})
  assert.equal((await readLibraryCopy(ctx,ref,source)).heal,0)
  ctx.api=async()=>({fields:[],recoveryId:'unfinished'})
  await assert.rejects(readLibraryCopy(ctx,ref,source),/恢复/)
})
test('single supported trigger copies a verified value; a second hook requires manual review and never becomes the effect',async()=>{
  const {readLibraryCopy}=await import('../src/shell/library-copy.mjs')
  const source={className:'Bell',title:'钟',file:'Bell.cs',timing:'turn-start',timings:['turn-start'],hooks:['AfterPlayerTurnStart'],effect:'none',value:1}
  const ctx=context('relics'),ref={kind:'relics',file:source.file,className:source.className}
  const fields=[{key:'AfterPlayerTurnStart.Block',value:8},{key:'Rarity',value:'Rare'}]
  ctx.api=async()=>({fields})
  const simple=beginForm(ctx,await readLibraryCopy(ctx,ref,source),'import').value
  assert.deepEqual([simple.value,simple.effect,simple.rarity],[8,'block','Rare'])
  fields.push({key:'AfterCombatVictory.Block',value:4})
  const multi={...source,timing:'multiple',timings:['turn-start','combat-victory'],hooks:['AfterPlayerTurnStart','AfterCombatVictory']}
  const {value,copyNotes}=beginForm(ctx,await readLibraryCopy(ctx,ref,multi),'import')
  assert.deepEqual([value.effect,value.timing,value.value],['','',''])
  assert.deepEqual(value.timings,multi.timings)
  assert.match(copyNotes,/AfterPlayerTurnStart.Block：8.*AfterCombatVictory.Block：4/)
  assert.equal(value.copyNotes,undefined)
  ctx.api=async()=>({fields:[]})
  const fallback={...source,effect:'draw',cards:0,value:1}
  assert.equal((await readLibraryCopy(ctx,ref,fallback)).value,'')
  assert.equal((await readLibraryCopy(ctx,ref,{...fallback,cards:1})).value,1)
})
test('missing power declarations are not evidence of generator defaults',async()=>{
  const {readLibraryCopy}=await import('../src/shell/library-copy.mjs')
  const ctx=context('powers')
  const source={...initial,powerType:'Buff',stackType:'Counter'}
  ctx.api=async()=>({fields:[]})
  const missing=await readLibraryCopy(ctx,{kind:'powers'},source)
  assert.deepEqual([missing.powerType,missing.stackType],['',''])
  ctx.api=async()=>({fields:[{key:'Type',value:'Buff'},{key:'StackType',value:'Counter'}]})
  const declared=await readLibraryCopy(ctx,{kind:'powers'},source)
  assert.deepEqual([declared.powerType,declared.stackType],['Buff','Counter'])
})
test('source copy fills actual stage, option and enchantment text; a late project switch never opens a copy',async()=>{
  const {readLibraryCopy}=await import('../src/shell/library-copy.mjs')
  const ctx=context('events')
  const locale=(key,value)=>({key:'locale:zhs:DEMO-FOG.'+key,value})
  ctx.api=async()=>({fields:[locale('pages.INITIAL.description','入口'),locale('pages.INITIAL.options.ONE.title','新选项')]})
  const seed=await readLibraryCopy(ctx,{kind:'events'},event)
  assert.equal(seed.stages[0].description,'入口')
  assert.equal(seed.stages[0].options[0].title,'新选项')
  assert.equal(seed.stages[0].options[0].target,'END')
  const enchant=context('enchantments')
  let active=true
  enchant.isCurrentProject=()=>active
  enchant.api=async()=>({fields:[locale('extraCardText','已核实'),{key:'BonusDamage',value:5}]})
  const copy=beginForm(enchant,await readLibraryCopy(enchant,{kind:'enchantments'},{...initial,extraText:'旧文字'}),'import')
  assert.equal(copy.value.extraText,'已核实')
  assert.match(copy.copyNotes,/BonusDamage：5/)
  const late=readLibraryCopy(enchant,{kind:'enchantments'},initial)
  active=false
  await assert.rejects(late,/切换/)
})
