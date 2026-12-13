import test from 'node:test'
import assert from 'node:assert/strict'
import {createElement as h} from 'react'
import {renderToStaticMarkup as html} from 'react-dom/server'
import {CharacterPage,newCharacterDraft,characterCopy,readCharacterStats,saveCharacterDraft} from '../src/shell/content-character.mjs'
import {TermEditor,termCopy,keywordLevel} from '../src/shell/content-terms.mjs'
import {RoleSource} from '../src/shell/role-page.mjs'

const hero={uid:'old',className:'Hero',title:'黎明',maxHp:70,startingGold:0,description:'破晓',gender:'Feminine',color:'#345678',file:'Hero.cs',cardPool:'HeroCardPool'}
const ctx={state:{root:'example',project:{modId:'M',characters:[hero]}},drafts:{character:hero},
  contentTools:{uid:()=>'new',uniqueClassName:()=> 'Hero2',derivedPools:n=>({cardPool:n+'CardPool',relicPool:n+'RelicPool',potionPool:n+'PotionPool'}),
    newKeywordDraft:()=>({uid:'new',className:'MyKeywords',fieldName:'New',key:'New',locKey:'M-NEW'}),
    newVariableDraft:()=>({uid:'new',className:'NewVar',key:'New',value:0}),newTipDraft:()=>({uid:'new',key:'M-NEW'})},
  Modal:({children})=>h('dialog',null,children)}
const page=(markup,kind,mode)=>{
  assert.match(markup,new RegExp('data-role-kind="'+kind+'"'))
  assert.match(markup,new RegExp('data-role-mode="'+mode+'"'))
  assert.match(markup,/ct-full.*ct-editActions.*ms2-presetGrid.*ms2-presetMain.*ms2-form.*ms2-section.*ms2-presetSide.*ct-rolePreview.*ms2-liveCard/s)
  assert.doesNotMatch(markup,/<dialog|<details|分区编辑|完整表单/)
}
test('角色预设编辑与副本页预填基础信息，副本单独派生池，不能启用',()=>{
  for(const copy of [true,false]){
    const m=html(h(CharacterPage,{ctx,hero,copy}))
    page(m,'character',copy?'copy':'preset')
    for(const v of ['黎明','破晓','Feminine','#345678',copy?'Hero2CardPool':'HeroCardPool'])assert.ok(m.includes(v),v)
    assert.equal(m.includes('保存新角色预设'),copy)
    assert.equal(m.includes('type="checkbox"'),!copy)
  }
  const draft=characterCopy(ctx,hero)
  assert.equal(draft.enabled,false)
  assert.equal(draft.file,undefined)
  assert.equal(draft.uid,'new')
})
test('全新角色在确认前不动档案，自动避开重名角色和池；保存采用最终类名创建起始牌',async()=>{
  const previous={...hero,className:'MyCharacter'}
  const first={uid:'first',starterFor:previous.className}
  const before={character:previous,characters:[],cards:[first]}
  let drafts=before
  const scope={...ctx,drafts,state:{...ctx.state,project:{...ctx.state.project,cardPools:[{className:'MYCHARACTER2CARDPOOL'}]}},
    contentTools:{...ctx.contentTools,
      newCharacter:()=>({...previous,uid:'fresh',...ctx.contentTools.derivedPools('MyCharacter')}),
      saveCharacterPreset:current=>({...current,characters:[current.character]}),
      defaultStarterCards:(owner,cards,reserved)=>{
        assert.ok(reserved.includes(owner.className)&&reserved.includes(owner.cardPool))
        return ['Strike','Defend'].map(uid=>({uid,starterFor:owner.className,starterCount:4}))
      }},
    updateDrafts:fn=>{drafts=fn(drafts)},flushDrafts:async()=>true}
  const fresh=newCharacterDraft(scope),creation={hero:fresh,previous}
  assert.equal(fresh.className,'MyCharacter3')
  assert.equal(fresh.cardPool,'MyCharacter3CardPool')
  const render=value=>html(h(CharacterPage,{ctx:scope,hero:value,creation}))
  page(render(fresh),'character','new')
  assert.match(render(fresh),/取消不会更改当前角色/)
  assert.match(render({...fresh,className:'mycharacter'}),/disabled=""[^>]*>保存角色预设/)
  assert.equal(drafts,before)
  const saved={...fresh,className:'NewHero',...scope.contentTools.derivedPools('NewHero')}
  const save=()=>saveCharacterDraft(scope,fresh,saved,false,creation)
  await save()
  assert.equal(drafts.character.className,'NewHero')
  assert.deepEqual(drafts.characters.map(x=>x.uid),['old','fresh'])
  assert.deepEqual(drafts.cards.map(x=>x.starterFor),['MyCharacter','NewHero','NewHero'])
  await assert.rejects(save(),/当前角色已变化/)
  drafts=before
  scope.flushDrafts=async()=>{
    drafts={...drafts,cards:[...drafts.cards,{uid:'other'}],tips:[{key:'concurrent'}]}
    return false
  }
  await assert.rejects(save(),/保存失败/)
  assert.deepEqual(drafts,{...before,cards:[first,{uid:'other'}],tips:[{key:'concurrent'}]})
  drafts={...before,characters:[{uid:'incoming',className:'newhero'}]}
  await assert.rejects(save(),/已占用/)
  assert.equal(drafts.character,previous)
})
test('角色代码摘要的默认生命和金币不可当作真值；只接收唯一、已证实的固定值，包括零',async()=>{
  const source={className:'Hero',file:'Scripts/Hero.cs',maxHp:80,startingGold:99}
  const seed=characterCopy(ctx,source)
  assert.deepEqual([seed.maxHp,seed.startingGold],['',''])
  assert.deepEqual([characterCopy(ctx,hero).maxHp,characterCopy(ctx,hero).startingGold],[70,0])
  const data=fields=>readCharacterStats({...ctx,api:async(action,body)=>{
    assert.equal(action,'entry-read')
    assert.equal(body.mode,'source')
    assert.equal(body.ref.file,source.file)
    return {fields}
  }},source)
  const hp={key:'StartingHp',value:80},gold={key:'StartingGold',value:99}
  assert.deepEqual(await data([hp,gold]),{maxHp:80,startingGold:99})
  assert.deepEqual(await data([{...gold,value:0}]),{maxHp:'',startingGold:0})
  assert.deepEqual(await data([{...hp,readOnly:true},gold,gold]),{maxHp:'',startingGold:''})
  const markup=html(h(CharacterPage,{ctx,hero:source,copy:true}))
  assert.doesNotMatch(markup,/value="80"|value="99"/)
  assert.match(markup,/disabled=""[^>]*>保存新角色预设/)
  const preview=html(h(RoleSource,{ctx,source,entry:{kind:'character',file:source.file},fields:[],values:{}}))
  assert.doesNotMatch(preview,/>80<|>99</)
})
function poolFixture(project){
  let drafts={character:hero,characters:[hero],cards:[]}
  const scope={...ctx,state:{...ctx.state,project:{...ctx.state.project,...project}},drafts,
    contentTools:{...ctx.contentTools,newCharacter:()=>({...hero,uid:'new',className:'MyCharacter',...ctx.contentTools.derivedPools('MyCharacter')}),
      saveCharacterPreset:current=>current,defaultStarterCards:()=>[]},
    updateDrafts:fn=>{drafts=fn(drafts)},flushDrafts:async()=>true}
  return {scope,current:()=>drafts,creation:{previous:hero}}
}
test('Ritsu 新建与副本按最终类名派生三池，不能通过填写其他池名绕过占用检查',async()=>{
  for(const copy of [false,true]){
    const {scope,creation,current}=poolFixture({library:'ritsu',cardPools:[{className:'TakenCardPool'}]})
    const fresh=copy?characterCopy(scope,hero):newCharacterDraft(scope)
    const form=html(h(CharacterPage,{ctx:scope,hero:copy?hero:fresh,copy,creation:copy?null:creation}))
    assert.match(form,/不能单独修改/)
    assert.equal(form.match(/readOnly=""/g).length,3)
    const manual={...fresh,cardPool:'OtherCards',relicPool:'OtherRelics',potionPool:'OtherPotions'}
    const save=className=>saveCharacterDraft(scope,copy?hero:fresh,{...manual,className},copy,copy?null:creation)
    await assert.rejects(save('Taken'),/已占用/)
    assert.equal(current().characters.length,1)
    await save('Final')
    const result=current().characters.at(-1)
    for(const [k,v] of Object.entries(scope.contentTools.derivedPools('Final')))assert.equal(result[k],v)
  }
})
test('BaseLib 新建及副本使用工程卡池、复用已有遗物药水池；无工程池时采用生成器的共享池',async()=>{
  const known={cardPool:'ExistingCards',relicPool:'ExistingRelics',potionPool:'ExistingPotions',
    relicPools:[{className:'OtherRelics'}],potionPools:[{className:'OtherPotions'}]}
  for(const project of [known,{}])for(const copy of [false,true]){
    const {scope,current,creation}=poolFixture({library:'base',...project})
    const fresh=copy?characterCopy(scope,hero):newCharacterDraft(scope)
    const form=html(h(CharacterPage,{ctx:scope,hero:copy?hero:fresh,copy,creation:copy?null:creation}))
    assert.match(form,/BaseLib 使用工程默认卡池/)
    assert.equal(form.match(/readOnly=""/g).length,1)
    assert.equal(fresh.cardPool,project.cardPool||'ColorlessCardPool')
    assert.equal(fresh.relicPool,project.relicPool||'SharedRelicPool')
    assert.equal(fresh.potionPool,project.potionPool||'SharedPotionPool')
    assert.doesNotMatch(form,/disabled=""[^>]*>保存/)
    const save=patch=>saveCharacterDraft(scope,copy?hero:fresh,{...fresh,...patch},copy,copy?null:creation)
    await assert.rejects(save({relicPool:'UnknownRelics'}),/已有的资源池/)
    if(project===known)await save({cardPool:'Unrelated',relicPool:'OtherRelics',potionPool:'OtherPotions'})
    else await save({})
    const result=current().characters.at(-1)
    assert.equal(result.cardPool,fresh.cardPool)
    assert.equal(result.relicPool,project===known?'OtherRelics':fresh.relicPool)
    assert.equal(result.potionPool,project===known?'OtherPotions':fresh.potionPool)
  }
})
test('角色副本自动避开未生成类，保存瞬间复核后来新增的卡牌和状态冲突',async()=>{
  const {scope,current}=poolFixture({library:'ritsu'})
  scope.drafts.cards.push({className:'Hero2'})
  const copy=characterCopy(scope,hero)
  assert.equal(copy.className,'Hero3')
  for(const key of ['cards','powers']){
    const previous=current()
    scope.updateDrafts(d=>({...d,[key]:[{className:'hERo3'}]}))
    await assert.rejects(saveCharacterDraft(scope,hero,copy,true),/已占用/)
    assert.equal(current().characters.length,1)
    scope.updateDrafts(()=>previous)
  }
})
test('保存角色失败撤回原角色、已保存记录和起始牌的改名，保留未保存草稿和并发修改',async()=>{
  const old={...hero,title:'旧预设',className:'First'}
  const next={...hero,className:'Renamed',title:'新名称'}
  const a={uid:'a',starterFor:'First',title:'原卡'},b={uid:'b',starterFor:'First'}
  let drafts={character:hero,characters:[old],cards:[a,b]}
  const scope={...ctx,drafts,updateDrafts:fn=>{drafts=fn(drafts)},flushDrafts:async()=>{
    assert.equal(drafts.character.className,'Renamed')
    assert.equal(drafts.characters[0].title,'新名称')
    assert.equal(drafts.cards[0].starterFor,'Renamed')
    drafts={...drafts,character:{...drafts.character,description:'并发文案'},characters:[...drafts.characters,{uid:'other'}],
      cards:[{...drafts.cards[1],starterFor:'Other'},{...drafts.cards[0],title:'新卡'}],tips:[{key:'X'}]}
    throw Error('模拟失败')
  }}
  await assert.rejects(saveCharacterDraft(scope,hero,next,false),/模拟失败/)
  assert.deepEqual(drafts.character,{...hero,description:'并发文案'})
  assert.deepEqual(drafts.characters,[old,{uid:'other'}])
  assert.deepEqual(drafts.cards,[{...b,starterFor:'Other'},{...a,title:'新卡'}])
  assert.deepEqual(drafts.tips,[{key:'X'}])
  assert.equal(next.title,'新名称')
})
test('角色已切换时不保存旧草稿，保存失败不回写新工程',async()=>{
  let drafts={character:{...hero,uid:'other'},characters:[]},writes=0,current=true
  const scope={...ctx,updateDrafts:fn=>{drafts=fn(drafts)},isCurrentProject:()=>current,flushDrafts:async()=>{
    writes++;current=false;drafts={character:{uid:'third'}}
    throw Error('切换中断')
  }}
  await assert.rejects(saveCharacterDraft(scope,hero,hero,false),/当前角色已变化/)
  assert.equal(writes,0)
  drafts={character:hero,characters:[]}
  await assert.rejects(saveCharacterDraft(scope,hero,hero,false),/切换中断/)
  assert.deepEqual(drafts,{character:{uid:'third'}})
})
test('首次保存及复制失败不遗留新预设；成功保存原预设或未启用副本',async()=>{
  for(const copy of [false,true]){
    const before={character:hero,characters:[],cards:[]}
    let drafts=before
    const scope={...ctx,drafts,updateDrafts:fn=>{drafts=fn(drafts)},flushDrafts:async()=>false}
    const next=copy?characterCopy(ctx,hero):{...hero,title:'新名称'}
    await assert.rejects(saveCharacterDraft(scope,hero,next,copy),/保存失败/)
    assert.deepEqual(drafts,before)
    await saveCharacterDraft({...scope,flushDrafts:async()=>true},hero,next,copy)
    assert.equal(drafts.characters.length,1)
    assert.equal(drafts.characters[0].uid,next.uid)
    assert.equal(drafts.character.title,copy?hero.title:next.title)
    if(copy)assert.equal(drafts.characters[0].enabled,false)
  }
})
test('首次保存改名与二次改名均迁移工作中及已保存角色的起始牌，失败精确还原，复制不迁移',async()=>{
  for(const prior of [null,{...hero,className:'First'}]){
    const cards=['Hero','First','Other',undefined].map((starterFor,i)=>({uid:'card'+i,starterFor}))
    const before={character:hero,characters:prior?[prior]:[],cards}
    let drafts=before
    const renamed={...hero,className:'Hero2'}
    const expected=['Hero2',prior?'Hero2':'First','Other',undefined]
    const scope={...ctx,updateDrafts:fn=>{drafts=fn(drafts)},flushDrafts:async()=>{
      assert.deepEqual(drafts.cards.map(c=>c.starterFor),expected)
      return false
    }}
    await assert.rejects(saveCharacterDraft(scope,hero,renamed,false),/保存失败/)
    assert.deepEqual(drafts,before)
    const success={...scope,flushDrafts:async()=>true}
    await saveCharacterDraft(success,hero,characterCopy(ctx,hero),true)
    assert.deepEqual(drafts.cards,cards)
    drafts=before
    await saveCharacterDraft(success,hero,renamed,false)
    assert.deepEqual(drafts.cards.map(c=>c.starterFor),expected)
  }
})
test('关键词自动生成等级变量前检查类名、键名和同表提示；只复用唯一已绑定 UID',()=>{
  const keyword={uid:'kw',label:'等级词',key:'X',fieldName:'X',className:'K',levelVariableUid:'missing'}
  const taken={uid:'other',className:'K_XLevelVar',key:'K_XLevel'}
  const bound={...keyword,levelVariableUid:taken.uid}
  const scope={...ctx,drafts:{variables:[taken]}}
  assert.deepEqual(keywordLevel(scope,bound,true),{uid:taken.uid})
  const off=keywordLevel(scope,bound,false)
  assert.equal(off.uid,null)
  assert.match(keywordLevel(scope,{...bound,levelVariableUid:off.uid},true).issue,/已占用/)
  const fresh={...keyword,levelVariableUid:undefined}
  assert.match(keywordLevel(scope,fresh,true).issue,/已占用/)
  assert.match(keywordLevel({...ctx,state:{...ctx.state,scan:{items:[{className:taken.className}]}}},fresh,true).issue,/已占用/)
  assert.deepEqual(keywordLevel({...ctx,drafts:{variables:[taken,taken]}},bound,true),{issue:'等级变量绑定不唯一，请先核对动态数值。'})
  assert.equal(keywordLevel(ctx,fresh,true).candidate.key,taken.key)
  const render=(drafts,existing=keyword)=>html(h(TermEditor,{ctx:{...ctx,drafts},kind:'keywords',existing,page:true}))
  for(const drafts of [{variables:[taken]},{variables:[{...taken,key:'Different'}]},
    {variables:[{...taken,className:'Different'}]},{tips:[{key:'k_xlevel'}]}]){
    const m=render(drafts)
    assert.match(m,/等级变量.*K_XLevelVar.*已占用/)
    assert.match(m,/disabled=""[^>]*>保存<\/button>/)
  }
  for(const m of [render({variables:[taken]},{...keyword,levelVariableUid:'other'}),
    render({variables:[taken]},{...keyword,levelVariableUid:null}),render({})]){
    assert.doesNotMatch(m,/已占用|disabled=""[^>]*>保存<\/button>/)
  }
})
test('三个词条分型编辑页保持标识；副本仅复制展示属性，内嵌小弹窗仍可使用',()=>{
  for(const kind of ['keywords','tips','variables']){
    page(html(h(TermEditor,{ctx,kind,page:true})),kind,'new')
    const existing={uid:'old',label:'晨光',description:'说明文字',className:'Before',fieldName:'Glow',key:'Glow',locKey:'M-GLOW',
      position:'after',behavior:'display',value:8,levelVariableUid:'level'}
    const seed=termCopy(ctx,kind,existing)
    assert.notEqual(seed.key,existing.key)
    assert.equal(seed.levelVariableUid,undefined)
    if(kind==='keywords')assert.deepEqual([seed.position,seed.behavior],['after','display'])
    if(kind==='variables')assert.equal(seed.value,8)
    for(const opt of [{existing},{seed}]){
      const m=html(h(TermEditor,{ctx,kind,...opt,page:true}))
      page(m,kind,opt.seed?'copy':'preset')
      assert.equal(m.includes('readOnly=""'),!!opt.existing)
      assert.match(m,/ct-rolePreview[\s\S]+晨光[\s\S]+说明文字/)
    }
    assert.match(html(h(TermEditor,{ctx,kind,existing})),/<dialog>/)
  }
})
test('提示与动态数值共享语言键时，副本避开原键及大小写别名，未知默认值不伪造为零',()=>{
  const collision={...ctx,drafts:{variables:[{key:'m-new',uid:'existing'}]}}
  const original={key:'old',label:'原提示'}
  const seed=termCopy(collision,'tips',original)
  assert.equal(seed.key,'M-NEW2')
  assert.equal(termCopy(ctx,'variables',original).value,'')
  const m=html(h(TermEditor,{ctx:collision,kind:'tips',page:true,seed:{...seed,key:'new'}}))
  assert.match(m,/disabled=""[^>]*>保存<\/button>/)
})
test('原件仅开放已核实字段，预览按语言和数值更新，不显示预设数据',()=>{
  for(const kind of ['character','keywords','tips','variables']){
    const key='locale:zhs:M-DEMO.title'
    const fields=[{key,type:'text',label:'名称（zhs）',value:'原文'},
      {key:'locale:en:M-DEMO.title',value:'English',type:'text',label:'名称（en）'},
      {key:'StartingGold',value:0,readOnly:true,reason:'只读候选'}]
    const numeric=kind==='character'?'StartingHp':kind==='variables'?'DefaultValue':null
    if(numeric)fields.push({key:numeric,label:'数值',type:'number',value:4})
    const m=html(h(RoleSource,{ctx,source:{className:'Demo',label:'扫描',key:'M-DEMO'},entry:{kind,key:'M-DEMO'},fields,
      values:{[key]:'源文件新名',[numeric]:'26',StartingGold:88},actions:'操作',status:'状态'}))
    page(m,kind,'source')
    assert.ok(m.includes('data-entry-field="'+key+'"'))
    assert.match(m,/ct-rolePreview[\s\S]*源文件新名/)
    if(numeric)assert.match(m,/ct-rolePreview[\s\S]*26/)
    assert.doesNotMatch(m,/黎明|data-entry-field="StartingGold"/)
  }
})
