import test from 'node:test'
import assert from 'node:assert/strict'
import {createElement as h} from 'react'
import {renderToStaticMarkup as render} from 'react-dom/server'
import {PendingList,savePending} from '../src/shell/review-pending.mjs'
import {designDigest} from '../src/shell/design-model.mjs'
import {workflowFixture} from './fixtures.mjs'
import {suggestPendingClassNames,fillClassSuggestions,rememberPendingClass,newPresetNamer} from '../src/shell/class-suggestions.mjs'

function fixture(tab='cards'){
  const uniqueClassName=(base,items)=>{
    const taken=new Set(items.map(item=>item.className))
    let name=base,index=2
    while(taken.has(name))name=base+index++
    return name
  }
  const derivedPools=name=>({cardPool:name+'CardPool',relicPool:name+'RelicPool',potionPool:name+'PotionPool'})
  return {desktopAI:true,tab,drafts:{},state:{root:'demo',project:{library:'ritsu'},scan:{items:[]}},
    contentTools:{uniqueClassName,derivedPools},edits:{loaded:true,list:()=>[]},view:{},reviewWarnings:new Set()}
}
const row=(id,name='solar rain',kind='cards',className='')=>({id,name,kind,revision:2,missing:className?[]:['类名'],values:{className}})

const types={cards:'Card',relics:'Relic',character:'Character',potions:'Potion',powers:'Power',events:'Event',enchantments:'Enchantment'}
test('名称建议涵盖七种类型，中文标题使用英文类名，无有效标题或无法核对时跳过',()=>{
  for(const [kind,suffix] of Object.entries(types)){
    const ctx=fixture(kind),entries=[row('a','星火',kind),row('b','灯盏',kind),row('c','!?',kind)]
    const names=suggestPendingClassNames(ctx,entries,new Map())
    assert.deepEqual([...names],[['a','Starfire'+suffix],['b','Lamp'+suffix]])
    assert.deepEqual(suggestPendingClassNames(ctx,entries.toReversed(),new Map()),names)
    for(const extra of [{desktopAI:false},{state:{...ctx.state,scan:null}},{edits:{loaded:false}},{isCurrentProject:()=>false}])
      assert.equal(suggestPendingClassNames({...ctx,...extra},entries,new Map()).size,0)
  }
})
test('新建时按名称重新建议，不占用自身草稿，手填或清空后保留作者输入，编辑与恢复不自动改名',()=>{
  for(const [kind,suffix] of Object.entries(types)){
    const ctx=fixture(kind)
    const value={uid:'new',title:'初始',className:'New'+suffix},renamed={...value,title:'星火'}
    ctx.edits.list=()=>[{value:{uid:'new',className:'Starfire'+suffix}}]
    for(const mode of ['new','copy','import']){
      const suggest=newPresetNamer(mode)
      const first=suggest(ctx,value,renamed)
      assert.deepEqual(first,{...renamed,className:'Starfire'+suffix})
      const second=suggest(ctx,first,{...first,title:'灯盏'})
      assert.equal(second.className,'Lamp'+suffix)
      const typed=suggest(ctx,second,{...second,className:'MyOwnName'})
      assert.equal(suggest(ctx,typed,{...typed,title:'微光'}).className,'MyOwnName')
      const clear=newPresetNamer(mode),empty=clear(ctx,value,{...value,className:''})
      assert.equal(clear(ctx,empty,{...empty,title:'微光'}).className,'')
    }
    for(const mode of ['edit','resume'])assert.equal(newPresetNamer(mode)(ctx,value,renamed),renamed)
    ctx.state.scan.items=[{file:'Scripts/starfire'+suffix+'.cs'}]
    assert.equal(newPresetNamer('new')(ctx,value,renamed).className,'Starfire'+suffix+'2')
  }
})
test('待补全优先用英文提示，仅替换与中文标题匹配的旧编码，隔离原文类名和已绑定的工程内容',()=>{
  for(const [kind,type] of Object.entries(types)){
    const ctx=fixture(kind),className=type+'661F706B'
    const old={...row('a','星火',kind,className),preset:{uid:'a',className},item:{englishName:'stellar ember'}}
    const edits=new Map(),entries=[old]
    const names=suggestPendingClassNames(ctx,entries,edits)
    assert.deepEqual([...names],[['a','StellarEmber'+type]])
    assert.equal(fillClassSuggestions(ctx,entries,entries,edits,names,(id,working)=>edits.set(id,working)),1)
    assert.equal(edits.get('a').patch.className,'StellarEmber'+type)
    assert.equal(old.values.className,className)
    assert.equal(suggestPendingClassNames(ctx,entries,edits).size,0)
    for(const override of [{name:'微光'},{item:{className}},{item:{candidate:{fields:{className}}}},
      {preset:{uid:'other',className}},{preset:{className:'FormalName'}},{values:{className:'Custom'+type}}])
      assert.equal(suggestPendingClassNames(ctx,[{...old,...override}],new Map()).size,0)
    ctx.state.scan.items=[{file:'Scripts/'+className+'.cs'}]
    assert.equal(suggestPendingClassNames(ctx,entries,new Map()).size,0)
    ctx.state.scan.items=[]
    ctx.drafts.cards=[{className:className.toUpperCase()}]
    assert.equal(suggestPendingClassNames(ctx,entries,new Map()).size,0)
  }
})
test('避让不区分大小写的工程类名、文件名、草稿、本地化键、编辑缓存和其他页未存输入',()=>{
  const ctx=fixture()
  ctx.state.scan.items=[{className:'SOLARRAINCARD'},{className:'Other',file:'Scripts/solarRainCard2.cs'}]
  ctx.drafts.character={className:'SolarRainCard3'}
  ctx.drafts.variables=[{className:'SolarRainCard4'}]
  ctx.state.project.powers=[{className:'SolarRainCard5'}]
  ctx.edits.list=()=>[{value:{className:'SolarRainCard6'}},{value:{uid:'buffered'}}]
  const entries=[row('a'),row('b'),row('c','旧项','events','SolarRainCard7'),row('d'),row('buffered'),row('other','New','events')]
  const edits=new Map([['d',{revision:2,patch:{className:'SolarRainCard8'}}]])
  rememberPendingClass({...ctx,tab:'events'},'other',{patch:{className:'SolarRainCard9'}})
  ctx.drafts.cards=[{className:'SOLAR_RAIN_CARD10'}]
  assert.deepEqual([...suggestPendingClassNames(ctx,entries,edits)],[['a','SolarRainCard11'],['b','SolarRainCard12']])
  rememberPendingClass({...ctx,tab:'events'},'other',null)
  assert.equal(suggestPendingClassNames(ctx,entries,edits).get('a'),'SolarRainCard9')
})
test('不改已有值、刻意清空、过期或重复记录。批量只填筛选中的空项，保留其他字段，不调用保存',()=>{
  const ctx=fixture(),entries=[row('a'),row('b'),row('c'),row('d'),row('e','旧项','cards','OldCard'),row('f'),row('f')]
  const edits=new Map([['a',{name:'solar rain',revision:2,patch:{cost:'0'}}],['c',{revision:1,patch:{cost:'X'}}],['d',{revision:2,patch:{className:''}}]])
  const before=structuredClone(entries)
  const names=suggestPendingClassNames(ctx,entries,edits)
  assert.deepEqual([...names.keys()],['a','b'])
  const save=(id,working)=>edits.set(id,working)
  assert.equal(fillClassSuggestions(ctx,entries,[{...entries[0],revision:1}],edits,names,save),0)
  assert.equal(fillClassSuggestions({...ctx,busy:true},entries,entries,edits,names,save),0)
  assert.equal(fillClassSuggestions(ctx,entries,[entries[0]],edits,names,save),1)
  assert.deepEqual(edits.get('a'),{name:'solar rain',revision:2,patch:{cost:'0',className:'SolarRainCard'}})
  assert.equal(edits.has('b'),false)
  assert.deepEqual(entries,before)
  ctx.state.scan.items=[{className:names.get('b')}]
  assert.equal(fillClassSuggestions(ctx,entries,entries,edits,names,save),0)
  assert.equal(edits.has('b'),false)
})

test('角色建议同时避开自动派生的资源池，不跨工程借用未存输入',()=>{
  const ctx=fixture('character'),hero=row('a','Sun','character')
  ctx.state.scan.items.push({className:'SunCharacterCardPool'})
  rememberPendingClass({...ctx,state:{...ctx.state,root:'another'}},'other',{patch:{className:'SunCharacter2'}})
  assert.equal(suggestPendingClassNames(ctx,[hero],new Map()).get('a'),'SunCharacter2')
})
test('仅 Codex 待补全列表提供单项、批量建议，明确逐项保存方式，按筛选计数',()=>{
  const ctx=fixture(),entries=[row('a','星火'),row('b','灯盏')]
  ctx.focus={pendingId:'a'}
  const page=(query='')=>render(h(PendingList,{ctx,kind:'cards',entries,query}))
  assert.match(page(),/采用建议.*StarfireCard/)
  assert.match(page(),/批量填入类名.*2/)
  assert.match(page(),/逐项.*保存/)
  assert.match(page(),/建议 · LampCard/)
  assert.doesNotMatch(page('星火'),/批量填入类名.*2/)
  ctx.desktopAI=false
  assert.doesNotMatch(page(),/采用建议|批量填入类名|StarfireCard/)
  ctx.classSuggestions=true
  assert.match(page(),/采用建议.*StarfireCard/)
  assert.match(page(),/批量填入类名.*2/)
})

test('临时工程的两张无类名卡牌只有在逐项确认后才保存进度或进入预设',async()=>{
  const f=await workflowFixture(),ctx=fixture()
  const call=async(action,args={})=>{
    const {body}=await f.host.dispatch(action,{projectRoot:f.project,...args})
    assert.equal(body.ok,true,body.error?.message)
    return body
  }
  const content='基础：\n星火\n普通，攻击\n1费\n造成6点伤害\n微光\n普通，技能\n0费\n抽1张牌'
  const value={version:1,items:[],docs:[{id:'doc',title:'设计',category:'设计',content}]}
  await call('project-design-save',{kind:'design',name:'workspace',value})
  const {token,rows}=await call('review-inspect',{local:true,docIds:['doc'],designDigest:await designDigest(value,['doc'])})
  const {pending}=await call('review-apply',{token,confirm:true,decisions:rows.map(({id})=>({id}))})
  assert.equal(pending.length,2)
  ctx.state=await call('state')
  ctx.drafts=ctx.state.drafts
  ctx.api=ctx.commitReview=call
  const edits=new Map(),names=suggestPendingClassNames(ctx,pending,edits)
  assert.equal(fillClassSuggestions(ctx,pending,pending,edits,names,(id,working)=>edits.set(id,working)),2)
  assert.deepEqual((await call('review-state')).pending,pending)
  const [first,second]=pending
  const {entry}=await savePending(ctx,first,edits.get(first.id).patch,false)
  assert.equal(entry.values.className,names.get(first.id))
  assert.equal((await call('state')).drafts.cards.length,0)
  const saved=await savePending(ctx,entry,{},true)
  assert.deepEqual(saved.drafts.cards.map(c=>c.className),[names.get(first.id)])
  assert.deepEqual(saved.pending,[second])

  // Reproduce an older client's accepted suggestion without touching the
  // ledger directly. Accepting its replacement must reuse the original UID.
  const {entry:old}=await savePending(ctx,second,{className:'Card5FAE5149'},false)
  assert.equal(old.name,'微光')
  const targets=[old],working=new Map(),shown=suggestPendingClassNames(ctx,targets,working)
  assert.equal(shown.get(old.id),'GlimmerCard')
  assert.equal(fillClassSuggestions(ctx,targets,targets,working,shown,(id,edit)=>working.set(id,edit)),1)
  assert.deepEqual((await call('review-state')).pending,targets)
  const {entry:renamed}=await savePending(ctx,old,working.get(old.id).patch,false)
  assert.equal(renamed.designId,second.designId)
  assert.equal(renamed.id,second.id)
  assert.equal(renamed.preset.title,'微光')
  const completed=await savePending(ctx,renamed,{},true)
  assert.equal(completed.drafts.cards.find(c=>c.uid===second.id)?.className,'GlimmerCard')
  assert.deepEqual(completed.pending,[])
})
