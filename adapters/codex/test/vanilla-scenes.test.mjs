import test from 'node:test'
import assert from 'node:assert/strict'
import {indexScenes} from '../src/vanilla-scenes.mjs'

function scan(input, extra = []) {
 const files = Object.entries(input).map(([path,text]) => ({path,text}))
 const {rows,stats,warnings} = indexScenes(files, [...Object.keys(input), ...extra])
 const at = path => rows.find(row => row.path === path)
 const links = (from, to, line, pattern) => assert.ok(at(from)?.links.some(link =>
  link.path === to && link.line === line && pattern.test(link.label)), from+' -> '+to+' #'+line+' '+pattern)
 assert.equal(new Set(rows.map(row => row.id)).size, rows.length)
 return {at,links,stats,warnings,rows}
}

test('tracks node paths and exact declaration, property, embedded resource and reverse links', () => {
 const scene='project/scenes/main.tscn', code='code/pkg/Card.cs', image='project/images/hero.png'
 const {at,links,stats} = scan({
  [scene]:[
   '[gd_scene format=3]',
   '[ext_resource path="res://src/Card.cs" type="Script" id="1"]',
   '[ext_resource type="Texture2D" path="../images/hero.png" id="2"]',
   '[ext_resource type="PackedScene" path="child.tscn" id="3"]',
   '[sub_resource type="ShaderMaterial" id="mat"]',
   'shader_parameter/foo = ExtResource("2")',
   '[node type="Control" name="Card"]',
   'script = ExtResource("1")',
   '[node name="Art" parent="." instance=ExtResource("3")]',
   '[node name="Panel" parent="Art"]',
   'material = SubResource("mat")',
   'text = "ExtResource(\\"fake\\")"',
   '; texture = ExtResource("no")',
  ].join('\r\n'),
  'project/scenes/child.tscn':'[gd_scene]\n[node name="Child"]',
  [code]:'using Godot;\n[ScriptPath("res://src/Card.cs")]\nclass Card {}',
 }, [image,'project/src/Card.cs'])
 assert.equal(stats.nodes,4)
 assert.equal(stats.externals,3)
 assert.equal(stats.missing,0)
 links(scene,code,2,/脚本/)
 links(code,scene,2,/main.tscn/)
 links(scene,scene,8,/Card.*script.*Card.cs/)
 links(scene,scene,10,/Card\/Art\/Panel/)
 links(scene,scene,11,/material.*ShaderMaterial/)
 links(scene,scene,6,/ShaderMaterial.*foo.*hero.png/)
 links(image,scene,3,/main.tscn/)
 links('project/scenes/child.tscn',scene,4,/main.tscn/)
 assert.equal(at('project/src/Card.cs'),undefined)
})

test('resolves header UID uniquely, retains unknown and ambiguous UID and missing source locations', () => {
 const scene='project/x.tscn'
 const {stats,links,warnings}=scan({
  [scene]:[
   '[gd_scene]',
   '[ext_resource type="Font" uid="uid://font" id="1"]',
   '[ext_resource type="Font" uid="uid://unknown" id="2"]',
   '[ext_resource type="Font" path="uid://dup" id="3"]',
   '[ext_resource type="Shader" path="res://missing.gdshader" id="4"]',
   '[node name="X"]',
   'material = SubResource("missing")',
  ].join('\n'),
  'project/a.tres':'[gd_resource type="FontVariation" uid="uid://font"]',
  'project/b.tres':'[gd_resource type="FontVariation" uid="uid://dup"]',
  'project/c.tres':'[gd_resource type="FontVariation" uid="uid://dup"]'
 })
 links(scene,'project/a.tres',1,/字体/)
 links(scene,scene,3,/uid:\/\/unknown/)
 links(scene,scene,4,/uid:\/\/dup/)
 links(scene,scene,5,/missing.gdshader/)
 links(scene,scene,7,/missing/)
 assert.equal(stats.unresolvedUids,2)
 assert.ok(warnings.some(s=>/UID/.test(s)))
})

test('includes shader and code evidence, and separates dynamic, unreferenced and metadata files', () => {
 const code='code/Game.cs', scene='project/scenes/ui/card.tscn', shader='project/s.gdshader'
 const {at,links,stats,warnings}=scan({
  [scene]:'[gd_scene]\n[node name="Card"]',
  [shader]:'// #include "bad.gdshaderinc"\n#include "res://lib/a.gdshaderinc"',
  [code]:[
   '// "res://scenes/ui/card.tscn"',
   'var x = SceneHelper.GetScenePath("/ui/card");',
   'var y = "res://scenes/ui/card.tscn";',
   'var z = $"res://scenes/{name}.tscn";',
   'var a = SceneHelper.GetScenePath("ui/" + name);',
   '/* SceneHelper.GetScenePath("ui/card"); */'
  ].join('\n'),
 }, ['project/lib/a.gdshaderinc','project/.godot/x.png','project/a.png.import','project/b.gd.uid',
     'project/a.png','project/b.bank','project/c.skel','project/d.otf','project/e.anim'])
 assert.equal(stats.codeReferences,2)
 links(scene,code,2,/SceneHelper/)
 links(scene,code,3,/C#/)
 links(shader,'project/lib/a.gdshaderinc',1,/include/)
 links('project/lib/a.gdshaderinc',shader,2,/s.gdshader/)
 assert.equal(stats.dynamic,2)
 assert.ok(warnings.some(s=>/动态/.test(s)))
 for (const f of ['.godot/x.png','a.png.import','b.gd.uid']) assert.equal(at('project/'+f),undefined)
 for (const f of ['a.png','b.bank','c.skel','d.otf','e.anim']) assert.ok(at('project/'+f))
})

test('maps metadata UID via an ext_resource to ScriptPath, without matching unrelated basenames', () => {
 const scene='project/main.tscn', script='code/Game/Actor.cs'
 const {links,stats}=scan({
  [scene]:[
   '[gd_scene]',
   '[node name="Actor"]',
   'metadata/_custom_type_script = "uid://actor"',
   'focus_neighbor = NodePath("")',
   'focus_next = NodePath("Buttons/Confirm")',
   'texture = ExtResource("unknown")',
  ].join('\n'),
  'project/ref.tscn':'[gd_scene]\n[ext_resource type="Script" uid="uid://actor" path="res://src/Actor.cs" id="x"]\n[node name="Base"]',
  [script]:'using Godot;\n[ScriptPath("res://src/Actor.cs")]',
  'code/Other/Actor.cs':'class Actor {}',
 },['project/src/Actor.cs'])
 assert.equal(stats.brokenIds,1)
 assert.equal(stats.unresolvedUids,0)
 links(scene,script,2,/脚本.*UID/)
 links(script,scene,3,/main.tscn/)
 links(scene,scene,5,/Buttons\/Confirm/)
 links(scene,scene,6,/未解析.*unknown/)
})

test('preserves cycles, distinguishes identical file names and rejects paths outside project', () => {
 const left='project/a/mat.tres', right='project/b/mat.tres'
 const {links,stats,at}=scan({
  [left]:[
   '[gd_resource type="ShaderMaterial"]',
   '[ext_resource type="Material" path="../b/mat.tres" id="a"]',
   '[ext_resource type="Material" path="../../code/private.tres" id="b"]',
   '[resource]',
   'next_pass = ExtResource("a")',
  ].join('\n'),
  [right]:'[gd_resource type="ShaderMaterial"]\n[ext_resource type="Material" id="L" path="res://a/mat.tres"]'
 },['code/private.tres'])
 assert.equal(stats.resolvedExternals,2)
 assert.equal(stats.missing,1)
 links(left,right,1,/材质/)
 links(right,left,1,/材质/)
 links(left,left,3,/缺失/)
 assert.equal(at('code/private.tres'),undefined)
})
