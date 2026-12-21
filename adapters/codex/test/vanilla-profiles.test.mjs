import test from 'node:test'
import assert from 'node:assert/strict'
import {energyScene,energyRules} from '../src/energy-inspect.mjs'
import {attachProfiles} from '../src/vanilla-profiles.mjs'
import {indexModels} from '../src/vanilla-models.mjs'

test('表盘按真实父节点和子节点次序识别，不按纹理名排序',()=>{
 const text=[
  '[gd_scene format=3]',
  '[ext_resource type="Texture2D" path="res://ui/light.png" id="1"]',
  '[node name="EnergyCounter" type="Control"]',
  '[node name="Layers" parent="." type="Control"]',
  'unique_name_in_owner = true',
  '[node name="RotationLayers" parent="Layers" type="Control"]',
  'unique_name_in_owner = true',
  '[node name="Z" parent="Layers/RotationLayers" type="TextureRect"]',
  'texture = ExtResource("1")',
  '[node name="A" parent="Layers/RotationLayers" type="Node2D"]',
  '[node name="Label" parent="Layers" type="Label"]',
  '[node name="EnergyVfxFront" parent="."]'
 ].join('\r\n')
 const dial=energyScene(text,'example.tscn')
 assert.deepEqual(dial.layers.map(x=>[x.name,x.index,x.line]),[['Z',0,8],['A',1,10]])
 assert.equal(dial.layers[0].texture,'light.png')
 assert.match(dial.layers[1].issue,/Control/)
 assert.equal(dial.checks.filter(x=>!!x.issue).length,3)
 assert.equal(energyScene('[node name="Tool" type="Node"]','other.tscn'),null)
 const star=text.replace('EnergyCounter','StarCounter')
 assert.equal(energyScene(star,'scenes/combat/energy_counters/star_counter.tscn'),null)
 assert.equal(energyScene(star.replace('StarCounter','Board'),'other.tscn'),null)
 assert.match(energyScene(text.replace('"Layers" parent="." type="Control"','"Layers" parent="." type="Node2D"'),'demo').checks[1].issue,/Control/)
})
test('未核对旋转表达式时不报数值，零能量和有能量分开计算',()=>{
 const text='float num = ((player.Energy == 0) ? 5f : 30f);\n_rotationLayers.GetChild<Control>(i).RotationDegrees += (float)delta * num * (float)(i + 1);'
 const rules=energyRules({path:'code/Counter.cs',text})
 assert.equal(rules.zero,5)
 assert.equal(rules.normal,30)
 assert.equal(energyRules({path:'code/Counter.cs',text:text.replace('i + 1','i - 1')}).normal,undefined)
})
test('显示卡池单独控制材质，卡图路径保留所属卡池，条件式覆盖不猜测',()=>{
 const cs=(name,text)=>({path:'code/Core/Models/'+name+'.cs',text})
 const files=[
  cs('CardModel','public abstract class CardModel : AbstractModel { public virtual CardPoolModel VisualCardPool => Pool; public virtual string PortraitPath => ImageHelper.GetImagePath($"atlases/card_atlas.sprites/{Pool.Title.ToLowerInvariant()}/{Id.Entry.ToLowerInvariant()}.tres"); }'),
  cs('CardPoolModel','public abstract class CardPoolModel : AbstractModel { public virtual Color EnergyOutlineColor => new Color("5C5440"); public string FrameMaterialPath => "res://materials/cards/frames/" + CardFrameMaterialPath + "_mat.tres"; }'),
  cs('Pools','class EventPool : CardPoolModel { public string Title => "event"; CardModel[] GenerateAllCards(){return new[]{ModelDb.Card<Light>(),ModelDb.Card<Maybe>()};} }\nclass HeroPool : CardPoolModel {public override Color EnergyOutlineColor => new Color("209812"); public string CardFrameMaterialPath => "hero";}'),
  cs('Cards','class Light : CardModel { public override CardPoolModel VisualCardPool => ModelDb.CardPool<HeroPool>(); }\nclass Maybe : CardModel {public override CardPoolModel VisualCardPool => UseAlt() ? ModelDb.CardPool<HeroPool>() : Pool; }')
 ]
 const declarationByRow=new Map()
 const {rows}=indexModels(files,declarationByRow)
 const p=attachProfiles({declarationByRow,hookByName:new Map(),texts:new Map(),paths:['project/materials/cards/frames/hero_mat.tres']})
 assert.equal(p.distinct,1)
 const {assets,colors}=rows.find(r=>r.className==='Light').profile
 assert.equal(colors.find(x=>x.key==='EnergyOutlineColor').value,'#5C5440')
 assert.equal(assets.find(a=>a.key==='portrait').path,'project/images/atlases/card_atlas.sprites/event/light.tres')
 assert.equal(assets.find(a=>a.key==='frameMaterial').exists,true)
 assert.equal(rows.find(r=>r.className==='Maybe').profile.assets.some(a=>a.key==='frameMaterial'),false)
})
