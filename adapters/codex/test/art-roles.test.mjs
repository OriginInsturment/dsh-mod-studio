import test from 'node:test'
import assert from 'node:assert/strict'
import {createElement} from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
import {artRoles,artGroups} from '../src/art-roles.mjs'
import {ArtRoles} from '../src/shell/art-roles.mjs'

const paths=(...names)=>names.map(path=>({path,type:path.endsWith('.png')?'图片':'场景'}))
const reader=sources=>({text:async file=>({text:sources[file]})})
const ext=path=>'[ext_resource type="Texture2D" path="'+path+'" id="2"]'

test('different pool properties distinguish cost, inline icon and dial assets in one folder',async()=>{
 const folder='M/images/ui/energy_counter/'
 const files=paths(folder+'a.png',folder+'b.png',folder+'rim.png','Other/rim.png','Other/a.png','M/scenes/clock.tscn')
 const sources={
  'M/scenes/clock.tscn':'[gd_scene]\n'+ext('../images/ui/energy_counter/rim.png'),
  'Scripts/Character/Hero.cs':'public override string CustomEnergyCounterPath => "res://M/scenes/clock.tscn";',
  'Scripts/Character/MyCardPool.cs':'BigEnergyIconPath =>\n "res://'+folder+'a.png";\nTextEnergyIconPath => @"res://'+folder+'b.png";',
  'MyPotionPool.cs':'TextEnergyIconPath => "res://'+folder+'b.png";'
 }
 const {roles,warnings}=await artRoles(files,Object.keys(sources),reader(sources))
 assert.deepEqual(warnings,[])
 assert.deepEqual(roles[folder+'a.png'],[{id:'cost',label:'费用大图',via:'BigEnergyIconPath',file:'Scripts/Character/MyCardPool.cs',line:2}])
 assert.deepEqual(roles[folder+'b.png'].map(r=>[r.id,r.line]),[['textEnergy',3],['textEnergy',1]])
 assert.deepEqual(roles[folder+'rim.png'],[{id:'counter',label:'能量表盘',via:'场景引用',file:'M/scenes/clock.tscn',line:2}])
 assert.equal(roles['M/scenes/clock.tscn'][0].via,'CustomEnergyCounterPath')
 assert.equal(roles['Other/rim.png'],undefined)
 assert.equal(roles['Other/a.png'],undefined)
})

test('a scene can identify a dial in character art and share visual effects without leaking roles across scenes',async()=>{
 const dial='Scenes/hero_energy_counter.tscn',vfx='scenes/vfx/front.tscn',layer='images/character/dial.png'
 const sources={
  [dial]:[ext('res://'+layer),ext('res://'+vfx),ext('res://EnergyCounter/spark.gdshader')].join('\n'),
  [vfx]:ext('res://particle.png')
 }
 const {roles}=await artRoles(paths(dial,vfx,layer,'particle.png','EnergyCounter/spark.gdshader'),Object.keys(sources),reader(sources))
 assert.deepEqual(roles[layer].map(r=>r.id),['counter'])
 assert.deepEqual(roles[vfx].map(r=>r.id),['counter','effects'])
 assert.deepEqual(roles['EnergyCounter/spark.gdshader'].map(r=>r.id),['counter','effects'])
 assert.deepEqual(roles['particle.png'].map(r=>r.id),['effects'])
})

test('group guesses use distinct naming conventions, and do not classify audio or missing links',async()=>{
 const names={
  'images/ui/combat/energy_counters/red/orb.png':'counter',
  'images/atlases/ui_atlas.sprites/card/energy_blue.tres':'cost',
  'images/packed/sprite_fonts/red_energy_icon.png':'textEnergy',
  'images/scene/ui/energy_counter/main/CardEnergyIcon_Main.png':'cost',
  'images/scene/ui/energy_counter/main/CardEnergyIcon_Main_Text.png':'textEnergy',
  'images/charui/big_energy.png':'cost','images/charui/text_energy.png':'textEnergy',
  'materials/cards/frames/blue_mat.tres':'frames','images/card_portraits/red.png':'cards',
  'scenes/Character/SpriteFrames/idle/frame_001.png':'character','images/frames/hero.png':'frames',
  'scenes/Bg/character_select_bg.tscn':'select','scenes/Character/hero.tscn':'character',
  'images/ui/slot.png':'ui','fx/flash.gdshader':'effects','images/bg/photo.png':'background','powers/hero.png':'icons'
 }
 const files=[...paths(...Object.keys(names),'ui/alert.wav','relics/demo.cs'),{path:'ui/gone.png',missing:true}]
 const {roles}=await artRoles(files,[],{})
 assert.deepEqual(Object.keys(roles),Object.keys(names))
 for(const [file,id] of Object.entries(names))assert.deepEqual(roles[file],[{id,label:artGroups[id],via:'路径推测'}])
})

test('comments, dynamic expressions and traversal never become static references or file reads',async()=>{
 const sources={
  'Demo.cs':[
   '/* BigEnergyIconPath => "res://a.png"; */',
   '// TextEnergyIconPath => "res://a.png";',
   'BigEnergyIconPath => "res://a.png" + name;',
   'TextEnergyIconPath => $"res://a.png";',
   'CustomCharacterSelectIconPath => "res://b.png";',
   'CustomCharacterSelectLockedIconPath => "res://b.png";'
  ].join('\n'),
  'EnergyCounter.tscn':[ext('../a.png'),ext('C:/a.png'),ext('res://../a.png'),ext('user://a.png'),'; '+ext('res://a.png')].join('\n')
 }
 const requested=[]
 const files=paths('a.png','b.png','EnergyCounter.tscn','../a.png','C:/a.png')
 const {roles}=await artRoles(files,[...Object.keys(sources),'../outside.cs','C:/outside.cs','/outside.cs','a.cs/../x.cs','x.dll','x.json','x.wav'],{
  text:async file=>{requested.push(file);return {text:sources[file]}}
 })
 assert.deepEqual(requested.sort(),Object.keys(sources).sort())
 assert.deepEqual(roles['b.png'].map(r=>[r.id,r.line]),[['select',5],['select',6]])
 assert.equal(roles['a.png'],undefined)
 assert.equal(roles['../a.png'],undefined)
 assert.equal(roles['C:/a.png'],undefined)
})

test('limited scans prioritize pool properties and summarize failures without exposing read errors',async()=>{
 const refs=[...Array.from({length:510},(_,i)=>i+'.cs'),'HeroPool.cs']
 let count=0
 const {roles,warnings}=await artRoles(paths('a.png'),refs,{text:async file=>{
  count++
  if(file==='0.cs')throw Error('private system path')
  return {text:file==='HeroPool.cs'?'BigEnergyIconPath => "res://a.png";':''}
 }})
 assert.equal(count,480)
 assert.equal(roles['a.png'][0].id,'cost')
 assert.equal(warnings.length,2)
 assert.doesNotMatch(warnings.join(' '),/private/)
})

test('material view counts distinct files, shows source evidence and routes thumbnails through the host',()=>{
 const files=paths('dial.png','unused.png')
 const evidence=file=>({id:'counter',via:'场景引用',file,line:9})
 const report={roles:{'dial.png':[evidence('a.tscn'),evidence('b.tscn')]},warnings:['扫描受限']}
 const view=renderToStaticMarkup(createElement(ArtRoles,{files,report,selected:'dial.png',ctx:{contentTools:{assetUrl:path=>'local/'+path}}}))
 assert.match(view,/能量表盘<small>1/)
 assert.match(view,/扫描受限/)
 assert.match(view,/a\.tscn 第 9 行/)
 assert.match(view,/b\.tscn 第 9 行/)
 assert.match(view,/src="local\/dial.png"/)
 assert.doesNotMatch(view,/unused\.png/)
})
