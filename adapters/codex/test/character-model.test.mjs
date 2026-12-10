import test from 'node:test'
import assert from 'node:assert/strict'
import {characterView,saveBeforeSwitch} from '../src/shell/character-model.mjs'
test('starterPrecedence: existing card quantity and removals win over the last scan',()=>{
 const project={characters:[{className:'Hero',maxHp:66,startingCardCounts:[{name:'X',count:2},{name:'Y',count:1}],startingRelicCounts:[{name:'Medal',count:1}]}]}
 const drafts={character:{className:'Hero',uid:'a',maxHp:70},cards:[{className:'X',starter:true,starterCount:3}],relics:[{className:'Medal',starter:false}]}
 const view=()=>characterView(project,drafts,'Hero')
 assert.equal(view().stats.cardCount,4);assert.equal(view().stats.relicCount,0)
 drafts.cards[0].starter=false;assert.equal(view().stats.cardCount,1)
 assert.ok(view().differences.includes('maxHp'))
})
test('switchAfterFailure: preserve current character until save resolves',async()=>{
 let loaded=false
 await assert.rejects(saveBeforeSwitch(()=>{},async()=>{throw Error('failed')},()=>{loaded=true}))
 assert.equal(loaded,false)
 await saveBeforeSwitch(()=>{},async()=>{},()=>{loaded=true})
 assert.equal(loaded,true)
})

test('saved selection survives pool navigation and an explicit file wins',async()=>{
 const {initialSelection}=await import('../src/shell/character-model.mjs')
 const heroes=[{className:'A',file:'A.cs'},{className:'B',file:'B.cs'}]
 assert.equal(initialSelection(heroes,{selected:'B'}),'B')
 assert.equal(initialSelection(heroes,{selected:'B'},'A.cs'),'A')
 assert.equal(initialSelection(heroes,{selected:'Moved'}),'')
})
