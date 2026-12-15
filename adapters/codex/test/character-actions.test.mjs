import test from 'node:test'
import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {fileURLToPath} from 'node:url'

// Renders the character page the way the panel mounts it and lists its buttons.
const entry=`
import {createElement as h,cloneElement} from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
import {Character} from './src/shell/content-character.mjs'
export function render(state){
  const code={className:'MyCharacter',title:'我的角色',maxHp:80,startingGold:99,file:'Scripts/Characters/MyCharacter.cs',cardPool:'MyCharacterCardPool',relicPool:'MyCharacterRelicPool',potionPool:'MyCharacterPotionPool'}
  const project={characters:state.code?[code]:[],cards:[],relics:[],potions:[]}
  const props={character:state.character,characters:state.characters,project,onLoad(){},onSave(){},onCreate(){},onChange(){},onGenerate(){},onRescan(){},onDeleteCharacter(){},onGenerateFromDesign(){}}
  const Stub=({contentExtra})=>cloneElement(contentExtra,{update(){},applyProject(){},onCreate(){},expanded:false,setExpanded(){},openDelete(){}})
  const ctx={legacy:()=>h(Stub,props),drafts:{character:state.character,characters:state.characters,cards:[],relics:[]},state:{root:'R',project,scan:{items:[]}},contentTools:{assetUrl:x=>x},changedItems:[],navigate(){},openPreview(){},openAI(){},openFile(){}}
  return renderToStaticMarkup(h(Character,ctx))
}`
const here=fileURLToPath(new URL('..',import.meta.url))
const bundle=await build({stdin:{contents:entry,resolveDir:here,loader:'js'},bundle:true,write:false,format:'esm',platform:'node',logLevel:'error',external:['react','react-dom'],
  plugins:[{name:'bridge',setup(b){b.onResolve({filter:/client-bridge\.mjs$/},()=>({path:'bridge',namespace:'stub'}));b.onLoad({filter:/.*/,namespace:'stub'},()=>({contents:"import {createElement} from 'react';export const studioElement=createElement;export const app={openLink(){throw Error('Unexpected desktop navigation')}}",loader:'js',resolveDir:here}))}}]})
const {render}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text.replace(/from ['"]react(-dom(?:\/server)?)?['"]/g,(m,s)=>"from '"+import.meta.resolve('react'+(s||''))+"'")).toString('base64'))
const buttons=html=>[...html.matchAll(/<button[^>]*>([\s\S]*?)<\/button>/g)].map(m=>m[1].replace(/<[^>]+>/g,'').trim()).filter(Boolean)
const hero=(uid,className)=>({uid,className,title:className,maxHp:80,startingGold:99,cardPool:className+'CardPool',relicPool:className+'RelicPool',potionPool:className+'PotionPool'})
const once=(list,label)=>list.filter(x=>x===label).length

test('a new preset shows the same actions before and after it is saved',()=>{
  const fresh=hero('n1','NewCharacter')
  const before=buttons(render({character:fresh,characters:[],code:true}))
  const after=buttons(render({character:fresh,characters:[fresh],code:true}))
  assert.deepEqual(after,before)
  assert.equal(once(after,'删除此预设…'),1)
  assert.equal(once(after,'删除'),0)
  assert.equal(once(after,'载入'),0)
})

test('every action appears once and other presets are listed without the active one',()=>{
  const active=hero('a1','MyCharacter'),other=hero('o1','Second')
  const list=buttons(render({character:active,characters:[active,other],code:true}))
  for(const label of new Set(list.filter(x=>x!=='删除')))assert.equal(once(list,label),1,label+' appears more than once: '+list.join(' | '))
  assert.equal(once(list,'删除'),1)
  assert.ok(list.includes('删除此预设…')&&list.includes('删除角色代码…'))
  assert.ok(!list.includes('生成'))
})

test('a code-only character offers creating a preset and deleting the code, not the preset',()=>{
  const list=buttons(render({character:null,characters:[],code:true}))
  assert.ok(list.includes('以此新建')&&list.includes('编辑角色'))
  assert.ok(list.includes('删除角色代码…'))
  assert.ok(!list.includes('删除此预设…'))
})
