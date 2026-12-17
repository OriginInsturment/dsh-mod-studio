import test from 'node:test'
import assert from 'node:assert/strict'
import { libraryRows, effectRows, patchEffect, starterRows, changeStarter, termUsers, levelVariable, attachLevel, termRows, designExcerpt } from '../src/shell/content-model.mjs'

test('library merges code and presets, keeps the preset intact and matches conflicts by full file',()=>{
  const drafts={cards:[{uid:'1',className:'Strike',title:'打击'},{uid:'2',className:'Only'}]}
  const project={cards:[{className:'Strike',file:'Scripts/Cards/Strike.cs'},{className:'Other',file:'Other.cs'}]}
  const rows=libraryRows('cards',drafts,project,['Scripts\\Cards\\Strike.cs','Other/Only.cs'])
  assert.equal(rows.length,3)
  assert.equal(rows[0].draft,drafts.cards[0])
  assert.equal(rows[0].code,project.cards[0])
  assert.deepEqual(rows.map(x=>x.conflict),[true,false,false])
})
test('effect upgrades roundtrip absolute values and preserve unrelated fields',()=>{
  const card={hasAttack:true,damage:6,upgradeDamage:3,draw:1,upgradeDraw:0,powers:[{name:'VulnerablePower',amount:2,upgrade:1,target:'card'}],semanticEffects:[{type:'x'}]}
  const rows=effectRows(card)
  assert.deepEqual(rows.map(x=>x.after),[9,1,3])
  assert.equal(patchEffect(card,rows[0],{after:12}).upgradeDamage,6)
  const next=patchEffect(card,rows[2],{after:4})
  assert.equal(next.powers[0].upgrade,2)
  assert.equal(next.powers[0].target,'card')
  assert.equal(next.semanticEffects,card.semanticEffects)
  assert.equal(card.powers[0].upgrade,1)
})
test('starter controls protect code-only items and other heroes',()=>{
  const code={startingCardCounts:[{className:'Strike',count:4},{className:'ReadOnly',count:2}]}
  const hero={className:'A',cardPool:'APool'}
  const cards=[{uid:'1',className:'Strike',starter:true,starterCount:3},{uid:'2',className:'Else',starter:true,starterFor:'B'}]
  assert.deepEqual(starterRows('cards',hero,code,cards).map(x=>[x.name,x.count]),[['Strike',3],['ReadOnly',2]])
  const changed=changeStarter(cards,'cards','1',2,hero)
  assert.equal(changed[0].starterCount,2)
  assert.equal(changed[0].starterFor,'A')
  assert.equal(changed[1],cards[1])
  assert.equal(changeStarter(changed,'cards','1',0,hero)[0].starter,false)
})
test('term references count one content once, include upgrades and distinguish exact keys',()=>{
  const cards=[{title:'A',keywords:['ModKeywords.Trail'],upgradeKeywordsRemoved:['ModKeywords.Trail']},{title:'B',keywords:['ModKeywords.Trails']},{title:'C',upgradeKeywordsAdded:['ModKeywords.Trail']}]
  assert.deepEqual(termUsers('keywords',{fieldName:'Trail',className:'ModKeywords'},{cards},{}).map(x=>x.title),['A','C'])
  assert.equal(termUsers('tips',{key:'T'},{relics:[{hoverTips:['custom:T']}]},{}).length,1)
  assert.equal(termRows('tips',{tips:[{key:'T'}]},{keywordLibrary:{tips:[{key:'T',source:'mod'},{key:'Block',source:'game'}]}}).filter(x=>x.key==='T').length,1)
})
test('keyword levels bind their own variable without overwriting existing variables',()=>{
  const keyword={uid:'k',fieldName:'Trail',className:'ModKeywords',label:'轨迹'}
  const variable=levelVariable(keyword,'v')
  const card={dynamicVars:[{className:'OtherVar',key:'Other',value:1}]}
  const next=attachLevel(card,variable,4)
  assert.equal(next.dynamicVars[1].value,4)
  assert.deepEqual(attachLevel(next,variable,''),card)
  assert.equal(card.dynamicVars.length,1)
})
test('design excerpts use actual text and avoid empty matches',()=>{
  assert.match(designExcerpt([{text:'第一段\n卡牌甲\n效果'}],{title:'卡牌甲'}),/效果/)
  assert.equal(designExcerpt([{text:'第一段'}],{}),'')
})

import {createElement as h} from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
import {ContentPage} from '../src/shell/content.mjs'
import {Editor} from '../src/shell/content-editor.mjs'

function sample(tab){
  const project={modId:'Sample',library:'ritsu',characters:[],keywordLibrary:{keywords:[{label:'保留',source:'game',code:'Retain'}]}}
  const drafts={characters:[],keywords:[{uid:'a',label:'势',fieldName:'Momentum',className:'ModKeywords'}],tips:[],variables:[]}
  for(const kind of ['cards','powers','relics','potions','events','enchantments']){
    drafts[kind]=[{uid:'one',className:'Example',title:'示例',type:'Attack',powers:[],keywords:[],hoverTips:[],dynamicVars:[],hasAttack:true,damage:6,upgradeDamage:3}]
  }
  const contentTools={GameCard:({card,rich})=>h('span',null,card.title,rich),keywordLibraryIndex:()=>new Map(),generateCardDescription:()=>'',CARD_TYPES:['Attack'],CARD_RARITIES:['Common'],CARD_TARGETS:['Self'],TARGET_LABEL_KEY:{Self:'target.self'},TYPE_LABEL:{Attack:'攻击'},RARITY_LABEL:{},COMMON_POWERS:['Weak']}
  // Probe which host form was selected and what supplemental controls it receives.
  // test/ui/content and desktop mount all six real forms from the packaged client.
  for(const kind of ['Card','Power','Potion','Relic','Enchantment','Event'])
    contentTools[kind+'PresetForm']=({studio})=>h('section',{'data-upstream':kind},studio.extra,studio.preview)
  return {tab,state:{project,root:'sample'},drafts,t:x=>x,contentTools,Icon:()=>null,legacy:()=>h(({contentExtra})=>contentExtra,{characters:[],project}),pending:{conflicts:[]}}
}
test('卡池筛选与成员页能定位同一张多池卡，按卡计数并保留未知归属',()=>{
  const ctx=sample('cards')
  ctx.drafts.cards=[]
  ctx.state.project.cards=[
    {className:'Echo',title:'回响',file:'Echo.cs',pool:'OrdinaryPool',pools:['OrdinaryPool','BonusPool']},
    {className:'Mystery',title:'谜团',file:'Mystery.cs'}
  ]
  ctx.state.project.cardPools=[{className:'OrdinaryPool'}]
  ctx.state.project.extraCardPools=[
    {className:'BonusPool',label:'奇遇 · 回声',readOnly:true,kind:'other'},
    {className:'EmptyPool',label:'独立空池',readOnly:true,kind:'other'}
  ]
  const render=props=>renderToStaticMarkup(h(ContentPage,{...ctx,...props}))
  const library=render({view:{filters:{pool:'BonusPool'}}})
  assert.match(library,/aria-label="卡池筛选"/)
  assert.match(library,/value="EmptyPool"/)
  assert.match(library,/value="BonusPool" selected="">奇遇 · 回声</)
  assert.match(library,/归属与出现.*OrdinaryPool、奇遇 · 回声/)
  assert.match(render({view:{filters:{query:'回声'}}}),/data-id="code:Echo.cs"/)
  assert.doesNotMatch(render({focus:{pool:'OrdinaryPool'}}),/value="BonusPool"|value="EmptyPool"/)
  assert.match(library,/data-id="code:Echo.cs"/)
  assert.doesNotMatch(library,/data-id="code:Mystery.cs"/)
  const members=render({focus:{pool:'BonusPool'}})
  assert.match(members,/奇遇 · 回声 · 1/)
  assert.doesNotMatch(members,/目标池|>删除池</)
  assert.match(members,/查看卡牌/)
  assert.match(members,/回响/)
  assert.doesNotMatch(members,/谜团/)
  assert.match(members,/归属未识别 · 1/)
  assert.match(render({focus:{pool:'EmptyPool'}}),/当前工程未发现成员/)
})
test('详情中的显式排除不显示为归属，也不加入该池',()=>{
  const ctx=sample('cards')
  ctx.drafts.cards=[]
  ctx.state.project.cards=[{className:'Echo',title:'回响',file:'Echo.cs',pool:'HeroPool',excludedPools:['HeroPool']}]
  ctx.state.project.cardPools=[{className:'HeroPool'}]
  const html=renderToStaticMarkup(h(ContentPage,ctx))
  assert.match(html,/从 HeroPool 排除/)
  assert.doesNotMatch(html,/卡池<\/span><span>HeroPool/)
  const members=renderToStaticMarkup(h(ContentPage,{...ctx,focus:{pool:'HeroPool'}}))
  assert.doesNotMatch(members,/回响/)
})
test('扫描只读池不作移动目标；动态成员未识别不当作空池',()=>{
  const ctx=sample('cards')
  ctx.state.project.extraCardPools=[{className:'MysticPool',readOnly:true,unresolved:true}]
  const html=renderToStaticMarkup(h(ContentPage,{...ctx,focus:{pool:'MysticPool'}}))
  assert.match(html,/成员未识别/)
  assert.doesNotMatch(html,/当前工程未发现成员|value="MysticPool"|>删除池</)
})
test('React renders every library from the same project and shows both mod and game terms',()=>{
  for(const tab of ['cards','powers','relics','potions','events','enchantments','tips']){
    const html=renderToStaticMarkup(h(ContentPage,sample(tab)))
    if(tab==='tips'){assert.match(html,/原版 · 只读/);assert.match(html,/势/);assert.match(html,/保留/)}
    else {assert.match(html,/ct-tile/);assert.match(html,/示例/);assert.match(html,/编辑(卡牌|状态|遗物|药水|事件|附魔)/);assert.match(html,/以此新建/)}
  }
})
test('React card editor renders absolute upgrade value and realistic generated paths',()=>{
  const ctx=sample('cards')
  const html=renderToStaticMarkup(h(Editor,{ctx,draft:ctx.drafts.cards[0],props:{},keywordIndex:new Map()}))
  assert.match(html,/造成伤害 6 → 9/)
  assert.match(html,/Scripts\/Cards\/Example.cs/)
  assert.match(html,/Sample\/localization\/zhs\/cards.json/)
})
test('code-only character cards stay read-only without an active draft',()=>{
  const ctx=sample('character')
  ctx.state.project.characters.push({className:'Hero',startingCardCounts:[{name:'Evoke',count:3}]})
  const html=renderToStaticMarkup(h(ContentPage,ctx))
  assert.doesNotMatch(html,/仅代码 ×3/)
  assert.match(html,/class="cs-starterCount"[^>]*>3 张</)
  assert.match(html,/只读/)
  assert.doesNotMatch(html,/增加Evoke/)
})

import {cardIssue,editKeyword,importPreset,identityChanged} from '../src/shell/content-model.mjs'
test('switching to code and loading a different saved character preserve the active draft first',()=>{
  const ctx=sample('character')
  const A={className:'HeroA',uid:'a'}, B={className:'HeroB',uid:'b',file:'HeroB.cs'}
  const calls=[]
  let handlers
  function Legacy(props){handlers=props;return null}
  ctx.focusFile=B.file
  ctx.state.project.characters=[B]
  ctx.legacy=()=>h(Legacy,{character:A,characters:[A],project:ctx.state.project,onSave:()=>calls.push('save'),onLoad:x=>calls.push('load'+x.uid),onChange:x=>calls.push('edit'+x.uid)})
  renderToStaticMarkup(h(ContentPage,ctx))
  handlers.onChange(B)
  handlers.onLoad(B)
  handlers.contentExtra.props.props.onLoad(A)
  handlers.contentExtra.props.props.onLoad(B)
  assert.deepEqual(calls,['save','editb','save','loadb','save','loadb'])
})
test('unrepresentable effects block save but lower cost is valid',()=>{
  assert.ok(cardIssue({upgradeDraw:-1}))
  assert.ok(cardIssue({dynamicVars:[{upgrade:-1}]}))
  assert.ok(cardIssue({powers:[{name:'Weak',target:'card',upgrade:-1}]}))
  assert.ok(cardIssue({powers:[{name:'Weak',target:'Self'},{name:'WeakPower',target:'card'}]}))
  assert.equal(cardIssue({costUpgrade:-1,powers:[{name:'Weak',target:'enemy'},{name:'WeakPower',target:'card'}]}),'')
  const ctx=sample('cards')
  const html=renderToStaticMarkup(h(Editor,{ctx,draft:{...ctx.drafts.cards[0],upgradeDamage:-1},props:{},keywordIndex:new Map()}))
  assert.match(html,/ct-save[^>]*disabled/)
})
test('identity edits and linked keyword levels do not silently drop references',()=>{
  const variable={uid:'v',className:'RankVar',key:'Rank'}
  const keyword={uid:'k',label:'词条',className:'ModKeywords',fieldName:'X',levelVariableUid:'v'}
  assert.deepEqual(termUsers('variables',variable,{keywords:[keyword]},{}),[keyword])
  assert.ok(identityChanged(keyword,{...keyword,fieldName:'Y'}))
  assert.ok(identityChanged(variable,{...variable,key:'Rank2'}))
  assert.equal(identityChanged(keyword,{...keyword,label:'新名称'}),false)
  const card={dynamicVars:[{...variable,value:2,upgrade:3}]}
  assert.equal(attachLevel(card,variable,5).dynamicVars[0].upgrade,3)
})
test('import maps scanned upgrades, custom dynamic values and icons without duplicating native values',()=>{
  const code={cards:2,upgradeCards:1,powers:[{name:"WeakPower",amount:2}],dynamicVars:[{name:'Cards',value:2},{name:'Charge',value:4}],varUpgrades:{Charge:2,WeakPower:1}}
  const x=importPreset('cards',code,{},[{className:'ChargeVar',key:'Charge'}])
  assert.equal(x.powers[0].upgrade,1);assert.equal(x.draw,2);assert.equal(x.upgradeDraw,1)
  assert.deepEqual(x.dynamicVars,[{className:'ChargeVar',key:'Charge',value:4,upgrade:2}])
  for(const kind of ['relics','potions'])assert.equal(importPreset(kind,{image:'a.png'},{}).icon,'a.png')
})
test('keyword add/remove transitions maintain consistent upgrade groups',()=>{
  const ref='ModKeywords.A'
  let x=editKeyword({},'upgradeKeywordsAdded',ref)
  x=editKeyword(x,'upgradeKeywordsRemoved',ref)
  assert.deepEqual(x.keywords,[ref]);assert.deepEqual(x.upgradeKeywordsAdded,[]);assert.deepEqual(x.upgradeKeywordsRemoved,[ref])
  x=editKeyword(x,'keywords',ref,false)
  assert.deepEqual(x.upgradeKeywordsRemoved,[])
  x=editKeyword(editKeyword(x,'keywords',ref),'upgradeKeywordsAdded',ref)
  assert.deepEqual(x.keywords,[]);assert.deepEqual(x.upgradeKeywordsAdded,[ref])
})

test('gallery cards have corner sources and conflicts without a second caption',()=>{
  const ctx=sample('cards')
  ctx.pending.conflicts=['Scripts/Cards/Example.cs']
  const html=renderToStaticMarkup(h(ContentPage,ctx))
  const tile=html.match(/<button[^>]+class="ct-tile[^>]*>.*?<\/button>/s)[0]
  assert.match(tile,/ct-tile gc atk on/)
  assert.doesNotMatch(tile,/<strong|<small/)
  assert.match(tile,/aria-label="示例[^"]*冲突/)
  assert.match(tile,/class="ct-cardSource[^"]*"[^>]*>预设 · 冲突</)
  assert.match(html,/文件有冲突/)
})
test('relic details use the resolved icon and identify starting ownership even without a detected pool',()=>{
  const ctx=sample('relics')
  ctx.drafts.relics=[]
  ctx.state.project.characters=[{title:'旅人',startingRelicCounts:[{name:'Badge',count:1}]}]
  ctx.state.project.relics=[{className:'Badge',title:'徽章',icon:'res://wrong.png',image:'Icons/Badge.png',imageExists:true,rarity:'Starter',timings:['combat-start','turn-end'],timing:'multiple',hooks:['BeforeCombatStart','AfterTurnEnd'],flavor:'风味文字',file:'Badge.cs'}]
  ctx.contentTools.assetUrl=p=>'/assets/'+p
  const html=renderToStaticMarkup(h(ContentPage,ctx))
  for(const value of ['徽章','/assets/Icons/Badge.png','初始遗物','旅人','战斗开始','回合结束','风味文字','手写'])assert.ok(html.includes(value),value)
  assert.doesNotMatch(html,/wrong.png|回合开始/)
})
test('non-card libraries retain names and include type-specific details',()=>{
  for(const [tab,fields,label] of [
    ['potions',{usage:'AnyTime',target:'AnyEnemy'},'任意敌人'],
    ['events',{stages:[{id:'A',title:'路口',options:[{title:'休息',description:'恢复生命',target:'END'}]}]},'恢复生命'],
    ['enchantments',{showAmount:true,extraText:'额外效果'},'显示数值'],
    ['powers',{powerType:'Debuff',stackType:'Counter'},'减益']
  ]){
    const ctx=sample(tab)
    Object.assign(ctx.drafts[tab][0],fields)
    const html=renderToStaticMarkup(h(ContentPage,ctx))
    assert.match(html,/<b>示例<\/b>/)
    assert.ok(html.includes(label),tab)
  }
})

test('who applies a power includes semantic effects and excludes stale or tooltip-only references',()=>{
  const relics=[{className:'Old',effect:'draw',powerName:'PulsePower'},{className:'Tip',hoverTips:['power:PulsePower']},{className:'Active',effect:'power',powerName:'Pulse'}]
  const cards=[{className:'Source',semanticEffects:[{action:'power',power:'PulsePower'}]}]
  assert.deepEqual(termUsers('powers',{className:'PulsePower'},{relics,cards},{}).map(x=>x.className),['Source','Active'])
})
test('potions distinguish a shared default draft pool from unknown scanned ownership',()=>{
  const ctx=sample('potions')
  ctx.state.project.potionPool='OtherPool'
  assert.match(renderToStaticMarkup(h(ContentPage,ctx)),/SharedPotionPool/)
  ctx.drafts.potions=[]
  ctx.state.project.potions=[{className:'Drink',file:'Drink.cs',attributes:['[RegisterPotion(typeof(MyPotionPool))]']}]
  assert.match(renderToStaticMarkup(h(ContentPage,ctx)),/MyPotionPool/)
  ctx.state.project.potions[0].attributes=[]
  assert.doesNotMatch(renderToStaticMarkup(h(ContentPage,ctx)),/OtherPool|SharedPotionPool/)
})

test('current preset overrides starter data from the last scan',()=>{
  for(const tab of ['cards','relics']){
    const ctx=sample(tab)
    ctx.state.project.characters=[{className:'Hero',startingCardCounts:[{name:'Example',count:2}],startingRelicCounts:[{name:'Example',count:1}]}]
    ctx.state.project[tab]=[{className:'Example',file:'Example.cs'}]
    ctx.drafts[tab][0].starter=false
    assert.doesNotMatch(renderToStaticMarkup(h(ContentPage,ctx)),/初始遗物|起始牌 ×/)
    if(tab==='cards'){
      Object.assign(ctx.drafts.cards[0],{starter:true,starterFor:'Hero',starterCount:3})
      assert.match(renderToStaticMarkup(h(ContentPage,ctx)),/起始牌 ×3/)
    }
  }
})
test('relic imports keep the verified icon instead of a broken declaration',()=>{
  assert.equal(importPreset('relics',{icon:'bad.png',image:'Badge.png',imageExists:true},{}).icon,'Badge.png')
})

test('integrated content prototype renders the library, editor and terminology structures',()=>{
  for(const tab of ['cards','relics','powers','potions','enchantments','events']){
    const ctx=sample(tab)
    const html=renderToStaticMarkup(h(ContentPage,ctx))
    assert.doesNotMatch(html,/class="diffs"/)
    for(const marker of ['class="hero ct-libraryTitle"','class="bar3 ct-primary"','class="seg2"','id="ct-filters"','id="ct-tools"','class="libg','class="dp','class="dsec"',tab==='events'?'panel evl':'cgrid'])assert.ok(html.includes(marker),tab+': '+marker)
    const form=renderToStaticMarkup(h(Editor,{ctx,draft:ctx.drafts[tab][0],props:{},keywordIndex:new Map()}))
    assert.match(form,/ct-editor.*ct-full/)
    assert.ok(form.toLowerCase().includes('data-upstream="'+tab.slice(0,-1)+'"'),tab)
    assert.doesNotMatch(form,/完整表单|分区编辑|ct-editGrid/)
  }
  const terms=renderToStaticMarkup(h(ContentPage,sample('tips')))
  assert.match(terms,/class="kl".*class="panel".*class="kt"/s)
})

test('tip sections explain their source in the group and detail; built-ins stay native',()=>{
  const ctx=sample('tips')
  ctx.drafts.tips=[{uid:'m',key:'M',label:'计时',mechanism:'计时器'},{uid:'c',key:'C',label:'时刻'}]
  for(const [id,copy] of [['m','解释手写机制'],['c','不赋予能力'],['ref:power:Example','自带的说明'],['ref:keyword:Retain','游戏自带，只读']]){
    const html=renderToStaticMarkup(h(ContentPage,{...ctx,focus:{kind:'tips',id}}))
    assert.equal(html.split(copy).length,3,id)
    const row=html.match(/<tr [^>]*aria-selected="true"[^>]*>.*?<\/tr>/s)[0]
    if(id==='ref:keyword:Retain'){assert.match(row,/原版提示/);assert.doesNotMatch(row,/引用提示/)}
  }
})

test('scan imports native effects and their upgrades, never inventing actions from localized text',()=>{
  const ctx=sample('cards'),defaults=ctx.drafts.cards[0]
  const item=importPreset('cards',{description:'造成 6 点伤害。',hasAttack:true,damage:0,type:'Attack',dynamicVars:[]},defaults)
  assert.deepEqual(effectRows(item),[])
  const html=renderToStaticMarkup(h(Editor,{ctx,draft:item,props:{},keywordIndex:new Map()}))
  assert.match(html,/卡面描述是本地化文本，不会自动生成效果/)
  const card=importPreset('cards',{damage:0,block:0,cards:0,hasBlock:false,upgradeBlock:0,upgradeCards:0,
    dynamicVars:[{name:'Damage',value:6},{name:'Block',value:0},{name:'Cards',value:2}],varUpgrades:{Damage:3,Block:4,Cards:1}},defaults)
  assert.deepEqual(effectRows(card).map(r=>[r.field,r.value,r.after]),[['damage',6,9],['block',0,4],['draw',2,3]])
  assert.deepEqual(card.dynamicVars,[])
})

test('card appearance is a separate three-way note, not a replacement for starter count',()=>{
  const ctx=sample('cards')
  const draft=Object.assign(ctx.drafts.cards[0],{appearance:'generated',starter:true,starterCount:3})
  const html=renderToStaticMarkup(h(Editor,{ctx,draft,props:{},keywordIndex:new Map()}))
  const field=html.match(/<select aria-label="出现方式".*?<\/select>/s)[0]
  assert.equal(field.match(/<option/g).length,3)
  assert.match(field,/value="generated" selected=""/)
  const detail=renderToStaticMarkup(h(ContentPage,ctx))
  assert.match(detail,/只由其他牌或效果生成/)
  assert.match(detail,/起始牌 ×3/)
})

test('six full forms keep a single save beside the title, not below the preview',()=>{
  for(const tab of ['cards','relics','powers','potions','enchantments','events']){
    const ctx=sample(tab)
    const html=renderToStaticMarkup(h(Editor,{ctx,draft:ctx.drafts[tab][0],props:{},keywordIndex:new Map()}))
    assert.ok(html.indexOf('保存预设')<html.indexOf('data-upstream='),tab)
    assert.equal(html.split('>保存预设<').length,2)
    assert.match(html,/放弃草稿/)
    assert.doesNotMatch(html,/预览并写入/)
    if(tab!=='cards')assert.doesNotMatch(html,/升级值写在/)
  }
})
test('content-specific previews distinguish prose, timing omissions, potion effects and event routes',()=>{
  for(const [tab,patch,checks] of [
    ['cards',{cost:null,descriptionManual:true,description:'造成 6 点伤害。',hasAttack:false},['费用未识别','不会自动生成效果','出现方式仅作记录']],
    ['powers',{},['叠层','独立实例','手写触发']],
    ['relics',{timings:['pickup','turn-end'],timing:'pickup'},['原代码','当前预设','未覆盖：回合结束']],
    ['potions',{usage:'AnyTime',target:'Self',cards:0,energy:0,heal:0},['随时 · 自身 · 未配置基础效果','药水池']],
    ['potions',{usage:'CombatOnly',target:'AnyEnemy',heal:2},['战斗中 · 任意敌人 · 回复生命 2']],
    ['events',{stages:[{id:'A',title:'岔口',options:[{id:'GO',title:'去商店',target:'B'}]},{id:'B',title:'市集'}]},['岔口 → 去商店 → 市集']],
    ['enchantments',{showAmount:false,extraText:'附文'},['卡面示意','附魔前','附魔后','附文']]
  ]){
    const ctx=sample(tab),draft={...ctx.drafts[tab][0],className:'Different'+tab,...patch}
    const html=renderToStaticMarkup(h(Editor,{ctx,draft,props:{},keywordIndex:new Map()}))
    for(const check of checks)assert.ok(html.includes(check),tab+': '+check)
  }
})
test('power appliers and tip scope are actionable, missing results are bounded',()=>{
  const ctx=sample('powers')
  assert.match(renderToStaticMarkup(h(ContentPage,ctx)),/扫描范围内未发现/)
  ctx.drafts.cards[0].powers=[{name:'Example'}]
  assert.match(renderToStaticMarkup(h(ContentPage,ctx)),/<button[^>]+>卡牌 · 示例<\/button>/)
  const html=renderToStaticMarkup(h(ContentPage,{...ctx,tab:'tips',focus:{kind:'tips',id:'ref:energy'}}))
  assert.match(html,/仅可引用/)
  assert.match(html,/状态、药水.*手写/)
})

test('未写入的条目显示黄点，删除或已写入的不显示',()=>{
  const ctx=sample('cards')
  const render=props=>renderToStaticMarkup(h(ContentPage,{...ctx,...props}))
  ctx.changedItems=[{kind:'cards',className:'Example',type:'create'}]
  const withDot=render({})
  assert.match(withDot,/ct-dirty-dot/)
  assert.equal((withDot.match(/ct-dirty-dot/g)||[]).length,1)
  ctx.changedItems=[{kind:'cards',className:'Example',type:'remove'}]
  assert.doesNotMatch(render({}),/ct-dirty-dot/)
  ctx.changedItems=[{kind:'relics',className:'Example',type:'update'}]
  assert.doesNotMatch(render({}),/ct-dirty-dot/)
})
