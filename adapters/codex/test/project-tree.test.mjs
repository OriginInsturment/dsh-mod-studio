import test from 'node:test'
import assert from 'node:assert/strict'
import {makeTree,parentOf} from '../src/shell/project-tree.mjs'

test('project tree splits resources and code without changing mixed source paths',()=>{
 const base='Scripts/Scenes/Dial'
 const art=['tscn','tres','gdshader','gdshaderinc','PNG','webp','wav','ttf','atlas','anim','scn','res']
 const code=['cs','gd','json','godot','csproj']
 const files=[...art,...code,'cs'].map(ext=>({path:base+'.'+ext}))
 const assets=makeTree('art',files)
 const src=makeTree('code',files,['Scripts/Empty'])
 assert.equal(src.root.count,code.length)
 assert.equal(assets.root.count,art.length)
 assert.equal(src.index.get('Scripts/Empty').count,0)
 assert.deepEqual([...assets.paths],art.map(ext=>base+'.'+ext))
 assert.equal(assets.index.get(parentOf(base)).children.length,art.length)
 assert.equal(src.index.get('Scripts').count,code.length)
 assert.equal(parentOf('Main.cs'),'')
})
test('project tree skips traversal, absolute paths and hidden cache entries',()=>{
 const blocked=['../a.cs','/.godot/a.cs','C:/project/source.cs','.git/a.cs','Scripts//bad.cs','Scripts/./a.cs','Scripts\\bad.cs']
 const tree=makeTree('code',blocked.map(path=>({path})),blocked)
 assert.equal(tree.index.size,1)
 assert.deepEqual(tree.root.children,[])
})
