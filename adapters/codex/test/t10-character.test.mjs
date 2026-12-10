import test from 'node:test'
import assert from 'node:assert/strict'
import {characterDesign,characterFiles,characterLanguages} from '../src/shell/character-links.mjs'

const hero={className:'RainHero',title:'同名',cardPool:'RainCards',relicPool:'RainRelics',potionPool:'RainPotions',file:'Heroes/Rain.cs'}
const project={modId:'rain-mod',namespace:'Storm.Core',library:'base'}
const key='characters.json#STORM-RAIN_HERO.'
test('only the selected character title and description count, not totals, blanks, or other files',()=>{
 const languages=[
  {code:'zhs',keys:[key+'title',key+'description']},
  {code:'en',keys:[key+'title',key+'descriptionExtra','cards.json#STORM-RAIN_HERO.description','characters.json#STORM-OTHER.description'],declared:[key+'description'],covered:100,total:100},
  {code:'jp',keys:[]}]
 assert.deepEqual(characterLanguages(hero,project,languages),[
  {code:'zhs',title:true,description:true},{code:'en',title:true,description:false},{code:'jp',title:false,description:false}])
 assert.deepEqual(characterLanguages({},project,languages),[])
 assert.deepEqual(characterLanguages(hero,project,[{code:'en',total:4,covered:4}]),[])
})
test('writer prefixes, scanner default, explicit keys and no primary locale',()=>{
 for(const [library,localizationKey,prefix] of [['none','STORM-RAIN_HERO','RAIN_HERO'],['ritsu','STORM-RAIN_HERO','RAIN_MOD_CHARACTER_RAIN_HERO'],['base','CUSTOM','CUSTOM']]){
  const languages=[{code:'en',keys:['characters.json#'+prefix+'.description']}]
  assert.deepEqual(characterLanguages({...hero,localizationKey},{...project,library},languages),[{code:'en',title:false,description:true}])
 }
})
test('match exact current design and explicit mechanism IDs only, reject changed evidence',()=>{
 const doc={id:'d',title:'角色设计',category:'设计',content:'雨天多抽一张。\n落雨'}
 const item={id:'rain',name:'雨天',kind:'character',docId:'d',files:['Heroes\\Rain.cs'],excerpt:'雨天多抽一张。',mechanisms:['m','missing','other']}
 const w={docs:[doc],items:[{...item,id:'other',name:'同名',files:['Heroes/Other.cs']},item,
  {id:'m',kind:'mechanism',docId:'d',name:'落雨',status:'人工实现',excerpt:'落雨'}]}
 const result=characterDesign(hero,w)
 assert.equal(result.title,'角色设计')
 assert.equal(result.excerpt,item.excerpt)
 assert.deepEqual(result.mechanisms,[{id:'m',name:'落雨',label:'手写'}])
 assert.equal(characterDesign({...hero,file:'Other.cs'},w),null)
 assert.equal(characterDesign(hero,{...w,items:[{...item,name:'晨光行者'}]}),null)
 assert.equal(characterDesign(hero,{...w,items:[{...item,className:'OtherHero'}]}),null)
 assert.equal(characterDesign(hero,{...w,items:[item,{...item,id:'duplicate'}]}),null)
 assert.equal(characterDesign(hero,{...w,docs:[{...doc,content:'已改稿'}]}),null)
 assert.equal(characterDesign(hero,{...w,docs:[{...doc,category:'废案'}]}),null)
 assert.equal(characterDesign({className:hero.className},{...w,items:[{...item,candidate:{preset:hero}}]}).id,'rain')
})
test('only linked pool declarations of the right kind are navigable; do not guess ambiguous paths',()=>{
 const items=[{className:'RainCards',kind:'pool',file:'Pools\\Cards.cs'},{className:'RainCards',kind:'card',file:'Wrong.cs'},
  {className:'RainRelics',kind:'relicPool',file:'Pools/Relics.cs'},{className:'RainPotions',kind:'potionPool',file:'Pools/Potions.cs'},
  {className:'Other',kind:'pool',file:'Other.cs'}]
 assert.deepEqual(characterFiles(hero,items),[hero.file,'Pools/Cards.cs','Pools/Relics.cs','Pools/Potions.cs'])
 assert.deepEqual(characterFiles({cardPool:'RainCards'},[...items,{...items[0],file:'Other.cs'}]),[])
 assert.deepEqual(characterFiles({}),[])
})
