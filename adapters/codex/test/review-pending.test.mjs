import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import path from 'node:path'
import {createElement as h} from 'react'
import {renderToStaticMarkup as render} from 'react-dom/server'
import {ContentPage} from '../src/shell/content.mjs'
import {createHost} from '../src/host.mjs'
import {workflowFixture} from './fixtures.mjs'

const context=(tab='cards')=>{
  const project={characters:[],library:'ritsu'}
  const drafts={characters:[],cards:[],powers:[],potions:[],events:[],relics:[],enchantments:[],keywords:[]}
  const contentTools={CARD_TYPES:['Attack'],CARD_RARITIES:['Common'],keywordLibraryIndex:()=>new Map(),TYPE_LABEL:{Attack:'攻击'},RARITY_LABEL:{}}
  return {tab,drafts,state:{root:'sample',project},focus:{pendingId:'spark',section:'pending'},t:x=>x,contentTools,
    legacy:()=>h(({contentExtra})=>contentExtra,{project,characters:drafts.characters,character:drafts.character})}
}
test('七类内容页均能直接打开待补全，不要求已有角色或正式预设',()=>{
  for(const kind of ['cards','character','powers','relics','potions','events','enchantments']){
    const html=render(h(ContentPage,context(kind)))
    assert.match(html,/待补全/,kind)
    assert.doesNotMatch(html,/ct-dirty-dot|ct-tile|目标条目不存在/)
  }
})
test('定位已补全角色时，显示已保存记录但不切换当前角色',()=>{
  const ctx=context('character')
  ctx.focus={id:'saved'}
  ctx.drafts.characters=[{uid:'saved',className:'Other',title:'新角色'}]
  for(const current of [null,{uid:'hero',className:'Active',title:'当前角色'}]){
    ctx.drafts.character=current
    const html=render(h(ContentPage,ctx))
    assert.match(html,/data-character-uid="saved"/)
    assert.doesNotMatch(html,/<h2>新角色/)
    if(current)assert.match(html,/<h2>当前角色/)
  }
})

const spark='## 卡牌\n### 星火\n类名：Spark\n类型：攻击\n效果：造成 3 点伤害。'
test('不会把旧输入覆盖在新记录上，切工程或传入跨类记录均拒绝保存',async()=>{
  const {PendingList,savePending}=await import('../src/shell/review-pending.mjs')
  const ctx=context(),entry={id:'spark',kind:'cards',name:'星火',revision:2,
    item:{docId:'doc',excerpt:'星火'},missing:['费用'],values:{className:'Spark',cost:'',type:'Attack'}}
  const direct=render(h(PendingList,{ctx,kind:'cards',entries:[entry],compact:true}))
  assert.match(direct,/aria-expanded="true" aria-controls="ct-pending-body"/)
  assert.doesNotMatch(direct,/id="ct-pending-body" hidden/)
  assert.match(direct,/ct-pendingForm/)
  const patch={cost:'0'}
  ctx.view={pendingEdits:new Map([['spark',{revision:1,patch}]])}
  const html=render(h(PendingList,{ctx,kind:'cards',entries:[entry,{...entry,id:'hero',kind:'character',name:'不应出现'}],query:''}))
  assert.doesNotMatch(html,/不应出现/)
  const malformed=render(h(PendingList,{ctx,kind:'cards',entries:[{...entry,id:'other',missing:null}]}))
  assert.match(malformed,/role="alert"/)
  assert.doesNotMatch(malformed,/补全并保存/)
  assert.match(html,/记录已更新/)
  for(const label of ['保存进度','补全并保存'])
    assert.match(html,new RegExp('<button [^>]*disabled=""[^>]*>'+label))
  const moved=render(h(PendingList,{ctx,kind:'cards',entries:[],query:''}))
  assert.match(moved,/未保存的输入/)
  assert.match(moved,/费用.*0/s)
  assert.doesNotMatch(moved,/补全并保存/)
  assert.equal(entry.values.cost,'')
  await assert.rejects(savePending(ctx,{...entry,kind:'character'},patch,true),/切换/)
  await assert.rejects(savePending(ctx,{...entry,revision:undefined},patch,true),/核对/)
  ctx.isCurrentProject=()=>false
  await assert.rejects(savePending(ctx,entry,patch,false),/切换/)
  await assert.rejects(savePending(ctx,entry,patch,true),/切换/)
  let active=true
  ctx.isCurrentProject=()=>active
  ctx.api=async()=>{active=false;return {ok:true,entry:{...entry,revision:3}}}
  await assert.rejects(savePending(ctx,entry,patch,false),/切换/)
})
async function fixture(){
  const f=await workflowFixture(),ctx=context()
  ctx.state.root=f.project
  ctx.api=async(action,params)=>{
    const {status,body}=await f.host.dispatch(action,params)
    if(!body.ok)throw Object.assign(Error(action+' '+body.error?.message),{status})
    return body
  }
  const call=ctx.commitReview=(name,args)=>ctx.api(name,{...args,projectRoot:f.project})
  async function extract(content){
    const doc={kind:'design',name:'workspace'}
    const {value,revision}=await call('project-record-read',doc)
    const docs=ctx.designDocs=[{id:'a',category:'设计',title:'火系设计稿',content}]
    await call('project-design-save',{...doc,revision,value:{version:1,items:[],...value,docs}})
    const {token,rows}=await call('review-inspect',{docIds:['a']})
    return call('review-apply',{token,confirm:true,decisions:rows.map(({id})=>({id}))})
  }
  return {ctx,f,call,extract}
}

test('缺费留空，0 与 X 是显式费用；半填可恢复，旧进度不得覆盖新值',async()=>{
  const {ctx,f,call,extract}=await fixture()
  const {pending:[entry]}=await extract(spark)
  const {PendingList,savePending}=await import('../src/shell/review-pending.mjs')
  ctx.focus.pendingId=entry.id
  const view=(query='',item=entry)=>render(h(PendingList,{ctx,kind:'cards',entries:[item],query}))
  const html=view('spark')
  assert.match(html,/星火/)
  assert.match(html,/火系设计稿/)
  assert.match(html,/缺.*费用/s)
  assert.match(html,/<input [^>]*aria-label="费用"[^>]*value=""/)
  assert.match(html,/<button [^>]*disabled=""[^>]*>补全并保存/)
  assert.doesNotMatch(view('其他卡牌'),/星火/)
  await assert.rejects(savePending(ctx,entry,{cost:''},true),/费用/)
  await savePending(ctx,entry,{damage:'4'},false)
  f.host=await createHost(f.config,f.load)
  const {pending:[partial]}=await call('review-state')
  assert.equal(partial.values.damage,4)
  assert.ok(partial.missing.includes('费用'))
  assert.equal(partial.id,entry.id)
  await assert.rejects(savePending(ctx,entry,{cost:'0'},true),{status:409})
  const {entry:zero}=await savePending(ctx,partial,{cost:'0'},false)
  assert.match(view('',zero),/<input [^>]*aria-label="费用"[^>]*value="0"/)
  const {entry:x}=await savePending(ctx,zero,{cost:'X'},false)
  assert.match(view('',x),/<input [^>]*aria-label="费用"[^>]*value="X"/)
  assert.equal((await call('state')).drafts.cards.length,0)
  const done=await savePending(ctx,x,{},true)
  assert.equal(done.drafts.cards[0].costX,true)
  assert.equal(done.uid,entry.id)
  assert.equal(done.pending.length,0)
})

test('复提补齐费用后仍需在内容页保存，预览不改已有代码、本地化和写入归属',async()=>{
  const {ctx,f,call,extract}=await fixture()
  const existing='## 卡牌\n### 已有卡\n类名：OldCard\n类型：攻击\n费用：1\n效果：造成 6 点伤害。'
  await f.host.agent({action:'import',text:existing,write:true})
  await f.host.agent({action:'sync',write:true})
  const files=()=>Promise.all(['Scripts/Cards/OldCard.cs','ExampleMod/localization/zhs/cards.json','.modstudio/manifest.json']
    .map(file=>readFile(path.join(f.project,file),'utf8')))
  const before=await files()
  const summary=await call('pending-summary')
  const {pending:[entry]}=await extract(spark)
  const result=await extract(spark+'\n费用：0')
  assert.deepEqual(result.pending.map(x=>[x.id,x.missing]),[[entry.id,[]]])
  assert.equal(result.drafts.cards.length,1)
  const {savePending}=await import('../src/shell/review-pending.mjs')
  const preview=async()=>(await f.host.agent({action:'preview'})).data.files.filter(file=>file.path.endsWith('Spark.cs'))
  assert.deepEqual(await preview(),[])
  assert.deepEqual(await call('pending-summary'),summary)
  const done=await savePending(ctx,result.pending[0],{},true)
  assert.deepEqual(done.drafts.cards.filter(x=>x.className==='Spark').map(x=>[x.uid,x.cost]),[[entry.id,0]])
  assert.equal((await preview()).length,1)
  assert.equal((await call('pending-summary')).writeCounts.cards,1)
  assert.deepEqual(await files(),before)
})

test('每个内容页只提升自己的记录，已保存角色不自动激活',async()=>{
  const {ctx,call,extract}=await fixture()
  const {PendingList,savePending}=await import('../src/shell/review-pending.mjs')
  const examples=[
    ['character','## 角色\n### 旅人\n类名：Traveler\n最大生命：70',{startingGold:'0'}],
    ['cards',spark,{cost:'X'}],
    ['powers','## 状态\n### 回响\n类名：EchoPower',{description:'回合开始时触发'}],
    ['relics','## 遗物\n### 玉佩\n类名：JadeRelic\n稀有度：普通',{timing:'pickup',effect:'draw',value:'1'}],
    ['potions','## 药水\n### 露水\n类名：DewPotion\n稀有度：普通',{heal:'4'}],
    ['events','## 事件\n### 茶摊\n类名：TeaEvent',{description:'山口有一个茶摊。'}],
    ['enchantments','## 附魔\n### 祝福\n类名：Blessing',{description:'命中时触发。'}]
  ]
  const saved=await extract(examples.map(([,doc])=>doc).join('\n'))
  assert.equal(saved.pending.length,7)
  ctx.contentTools.normalizeEventDraft=value=>value
  ctx.drafts=saved.drafts
  for(const [kind,,patch] of examples){
    const entry=saved.pending.find(e=>e.kind===kind)
    ctx.tab=kind
    ctx.focus={pendingId:entry.id,section:'pending'}
    const page=render(h(PendingList,{ctx,kind,entries:saved.pending}))
    assert.equal(page.match(/data-pending-id=/g)?.length,1)
    assert.match(page,/<button [^>]*disabled=""[^>]*>补全并保存/)
    const {drafts}=await savePending(ctx,entry,patch,true)
    assert.deepEqual(drafts[kind==='character'?'characters':kind].map(p=>p.uid),[entry.id])
    assert.equal(drafts.character,null)
    ctx.drafts=drafts
  }
  assert.equal(ctx.drafts.characters[0].startingGold,0)
  assert.deepEqual((await call('review-state')).pending,[])
})
