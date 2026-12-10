import test from 'node:test'
import assert from 'node:assert/strict'
import {createElement as h} from 'react'
import {renderToStaticMarkup as render} from 'react-dom/server'
import {ProtoNav} from '../src/shell/prototype.mjs'
import * as reads from '../src/project-reads.mjs'

test('classify only actual preview files: create, update, delete, localized text and terms',()=>{
 const paths=['Scripts/Characters/Hero.cs','Scripts/Cards/Strike.cs','Demo/localization/zhs/cards.json',
  'Scripts/Powers/Boost.cs','Scripts\\Relics\\Badge.cs','Scripts/Potions/Bottle.cs','Scripts/Events/Event.cs',
  'Scripts/Enchantments/Tag.cs','Scripts/Keywords/Tag.cs','Scripts/DynamicVars/Damage.cs','Scripts/HoverTips/Mod.cs',
  'Demo/localization/zhs/card_keywords.json','Demo/localization/zhs/static_hover_tips.json',
  'Scripts/Other/Unknown.cs','Demo/localization/zhs/unknown.json','Scripts/Cards/Strike.cs']
 assert.deepEqual(reads.pendingWriteCounts(paths.map((path,i)=>({path,type:['create','update','remove'][i%3]}))),
   {character:1,cards:2,powers:1,relics:1,potions:1,events:1,enchantments:1,tips:5})
 for(const kind of ['characters','cards','powers','relics','potions','events','enchantments']){
   assert.deepEqual(reads.pendingWriteCounts([{path:'Demo/localization/zhs/'+kind+'.json',type:'update'}]),{[kind==='characters'?'character':kind]:1})
 }
 assert.deepEqual(reads.pendingWriteCounts([{path:'Scripts/Cards/Blocked.cs',type:'conflict'}]),{})
})
test('preview removal of a retired generated file still marks its content tab',()=>{
 assert.deepEqual(reads.pendingWriteCounts([
  {path:'Scripts/ModStudio/Generated/Cards/Old.cs',type:'remove'},
  {path:'Scripts/ModStudio/Generated/Other/Unknown.cs',type:'remove'},
  {path:'Scripts/Other/Generated/Cards/Unknown.cs',type:'remove'}
 ]),{cards:1})
})
test('yellow markers belong to pending writes, never unsaved UI changes or conflicts',()=>{
 const ctx={tab:'cards',scopedDirty:['manifest','issues'],edits:{list:()=>[{kind:'powers'}]},drafts:{character:{uid:'abc'}}}
 const nav=pending=>render(h(ProtoNav,{ctx:{...ctx,pending},count:()=>24}))
 for(const pending of [null,{unwritten:0,conflicts:['Scripts/Relics/X.cs']},{error:'fail'}])
   assert.doesNotMatch(nav(pending),/nav-write-dot/)
 const html=nav({unwritten:3,writeCounts:{cards:2,relics:1}})
 assert.equal(html.match(/nav-write-dot/g)?.length,2)
 assert.match(html,/aria-label="卡牌"[^>]*aria-description="有 2 个文件待写入"/)
 assert.match(html,/aria-label="遗物"[^>]*aria-description="有 1 个文件待写入"/)
 assert.equal(html.match(/class="c">24/g)?.length,10)
})
