import test from 'node:test'
import assert from 'node:assert/strict'
import {inspectGodot,inspectGodotBatch} from '../src/godot-media.mjs'

const row=(file,source)=>({file,bytes:Buffer.from(source)})
const inspect=(file,source)=>inspectGodot(file,Buffer.from(source))
const file='MyMod/scenes/hero.tscn'
const scene=path=>'[gd_scene load_steps=2 format=3 uid="uid://abc"]\n'+
 '[ext_resource type="Texture2D" uid="uid://def" path="'+path+'" id="1_a"]\n'+
 '[node name="Hero" type="Sprite2D"]\ntexture = ExtResource("1_a")'
const resource='[gd_resource type="Animation" format=3]\n[resource]\n'

test('external resource UID and path must agree within a batch in either order',()=>{
 const ref=row(file,scene('walk.tres').replace('Texture2D','Animation'))
 const anim=(name,id)=>row('MyMod/scenes/'+name+'.tres',resource.replace('format=3','format=3 uid="uid://'+id+'"'))
 const walk=anim('walk','def'),run=anim('run','other'),wrong=anim('walk','wrong')
 for(const batch of [[ref,wrong],[wrong,ref],[ref,wrong,anim('run','def')],[ref,anim('run','def'),row(walk.file,resource)]]){
  assert.throws(()=>inspectGodotBatch(batch,new Map()),/UID .*路径/)
 }
 assert.equal(inspectGodotBatch([ref,run,walk],new Map()).size,3)
})

test('BOM, comments, quoted text and nested Godot properties',()=>{
 const text='\ufeff; [ext_resource path="res://fake.png"]\r\n'+scene('../images/主角.png')+
  '\nmetadata/text = "test; [resource]"\nmetadata/data = [{\n"color": Color(1, 1, 1, 1)\n}]'
 assert.deepEqual(inspect(file,text).dependencies,['MyMod/images/主角.png'])
 assert.deepEqual(inspect(file,scene('res://MyMod/images/主角.png')).dependencies,['MyMod/images/主角.png'])
 assert.deepEqual(inspect('x.anim',resource+'tracks/0/path = NodePath("../Sprite:texture")').dependencies,[])
 assert.deepEqual(inspect('x.tres',resource+'metadata/image = Resource("texture.png")').dependencies,['texture.png'])
})

test('static shader includes resolve from destination and reject non-literal paths',()=>{
 const shader='// header\nshader_type canvas_item;\n#include "./a.gdshaderinc" // input\nvoid fragment(){ COLOR=vec4(1.); }'
 assert.deepEqual(inspect('M/shaders/glow.gdshader',shader).dependencies,['M/shaders/a.gdshaderinc'])
 assert.deepEqual(inspect('a.gdshaderinc','/* #include "bad.gd" */\n#define GLOW 1.0').dependencies,[])
 const embedded='[gd_resource type="Shader" format=3]\n[resource]\ncode = '+JSON.stringify(shader.replace('./a','res://M/a'))
 assert.deepEqual(inspect('x.tres',embedded).dependencies,['M/a.gdshaderinc'])
 for(const text of ['shader_type bad;','shader_type spatial; {','shader_type spatial;\n#include TOKEN',
  'shader_type sky;\n#include "x.gd"','shader_type sky;\n#include "../x.gdshaderinc"','/* shader_type sky; */'])
  assert.throws(()=>inspect('x.gdshader',text))
 assert.throws(()=>inspect('a.gdshaderinc','just text'))
})

test('reject malformed UTF-8, binary, wrong headers, broken sections and unresolved IDs',()=>{
 assert.throws(()=>inspectGodot(file,Buffer.from([0xc0,0x80])),/UTF-8/)
 assert.throws(()=>inspect('x.anim',resource+'\0'),/二进制/)
 assert.throws(()=>inspect('x.anim',resource.replace('Animation','AtlasTexture')),/Animation/)
 assert.throws(()=>inspect('x.tscn',resource))
 assert.throws(()=>inspect('x.tres','[gd_resource type="Animation" format=3]'))
 assert.throws(()=>inspect(file,'[gd_scene format=3]\n[node name="x" type="Node"]\nicon = ExtResource("1")'),/ID/)
 for(const text of ['?','bad="open','a = Vector2(1,2}', 'a = [1,2', '[node]'])
  assert.throws(()=>inspect('x.tres',resource+text))
})

test('reject scripts, unsafe paths and secrets without echoing sensitive contents',()=>{
 for(const target of ['../../../escape.png','res://../x.png','res:///x.png','C:/user/x.png','/tmp/x.png',
  'user://x.png','uid://abc','res://.godot/imported/x.png','res://project.godot','res://x.gd',
  'res://x.cs','res://x.exe','res://x.dll','res://a%2fb.png','res://x.png:evil','res://x.gdextension'])
  assert.throws(()=>inspect(file,scene(target)),undefined,target)
 for(const target of ['.godot/a.tscn','project.godot','C:/x.tscn','../a.tscn','x.cs'])
  assert.throws(()=>inspect(target,scene('a.png')))
 for(const text of ['script = ExtResource("1_a")','"script" = null','script/source = "extends Node"',
  'metadata/x = Object(GDScript)','metadata/x = "C:/local/x"', 'metadata/x = "res://x.\\u0067d"'])
  assert.throws(()=>inspect(file,scene('a.png')+'\n'+text))
 assert.throws(()=>inspect(file,scene('a.png').replace('Texture2D','Script')),/脚本/)
 assert.throws(()=>inspect('x.tres',resource.replace('Animation','GDScript')),/脚本/)
 assert.throws(()=>inspect('a.gdshader','shader_type sky; // password=veryPrivate'),e=>/凭据/.test(e.message)&&!e.message.includes('veryPrivate'))
 assert.throws(()=>inspect('a.gdshader','shader_type sky; // C:/Media/Artist/source'),/绝对路径/)
 assert.throws(()=>inspect(file,scene('a.png')+'\nmetadata/other = "uid://def"'),/外部路径/)
 assert.throws(()=>inspect(file,scene('a.png').replace('type="Texture2D"','type=Texture2D')),/格式/)
 assert.throws(()=>inspect(file,scene('a.png').replace('type="Sprite2D"','type="Node" groups=[Object(GDScript)]')),/脚本/)
})

test('a nested scene and a resource with a multiline animation track can be checked together',()=>{
 const root=row('M/main.tscn','[gd_scene format=3]\n[ext_resource path="res://M/part.tscn" type="PackedScene" id="1"]\n[node name="Game" instance=ExtResource("1")]')
 const part=row('M/part.tscn','[gd_scene format=3]\n[ext_resource path="clip.tres" type="Animation" id="1"]\n[node name="Sprite" type="Sprite2D"]\nmetadata/clip = ExtResource("1")')
 const clip=row('M/clip.tres',resource+'tracks/0/type = "value"\ntracks/0/keys = {\n"times": PackedFloat32Array(0, 1),\n"values": [1, 0]\n}')
 const report=inspectGodotBatch([root,part,clip],new Map())
 assert.deepEqual(report.get(root.file).dependencies,[part.file])
 assert.deepEqual(report.get(part.file).dependencies,[clip.file])
})

test('batch supports existing readable and same-batch assets, never assumes missing dependencies exist',()=>{
 const hero=row(file,scene('../images/hero.png')),image=row('MyMod/images/hero.png',[1,2]),audio=row('MyMod/theme.wav',[3])
 const paths=new Map()
 assert.throws(()=>inspectGodotBatch([hero],paths),/MyMod\/images\/hero\.png.*一同导入/)
 paths.set(image.file,{unknown:true})
 assert.throws(()=>inspectGodotBatch([hero],paths))
 const results=inspectGodotBatch([hero,image,audio],paths)
 assert.deepEqual([...results.keys()],[file])
 assert.ok(results.get(file).notes.length)
 paths.set(image.file,{digest:'abc',type:'图片'})
 assert.deepEqual(inspectGodotBatch([hero],paths),results)
 const a=row('a.gdshaderinc','#include "b.gdshaderinc"'),b=row('b.gdshaderinc','#include "a.gdshaderinc"')
 assert.throws(()=>inspectGodotBatch([a,b],paths),/循环/)
})
