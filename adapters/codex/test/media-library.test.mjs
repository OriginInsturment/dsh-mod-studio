import test from 'node:test'
import assert from 'node:assert/strict'
import {createElement as h} from 'react'
import {renderToStaticMarkup as render} from 'react-dom/server'
import {ProtoNav} from '../src/shell/prototype.mjs'
import {categoryOf,mediaRows} from '../src/shell/media-model.mjs'
test('content fold is accessible, resources always independently reachable',()=>{
 const html=render(h(ProtoNav,{ctx:{tab:'media',navigate:()=>{}},count:()=>1}))
 assert.match(html,/aria-expanded="true" aria-controls="studio-content"/)
 assert.match(html,/aria-label="素材资源"[^>]*aria-current="page"/)
 assert.match(html,/aria-label="卡牌"/)
})
test('media roles from project paths distinguish pictures, audio, unknown and missing',()=>{
 const rows=['Demo/images/card_portraits/Dawn.png','Demo/images/portraits/hero.jpg','Demo/images/relics/x.webp','Demo/audio/music/theme.ogg','Demo/audio/sfx/theme.wav','Demo/music2/other.mp3'].map((path,i)=>({path,type:i<3?'图片':'音频'}))
 assert.deepEqual(rows.map(categoryOf),['cards','portraits','relics','music','sfx','audio'])
 rows.push({path:'Demo/images/cards/Lost.png',type:'缺失',missing:true})
 assert.equal(mediaRows(rows,'cards','', '全部').length,2)
 assert.equal(mediaRows(rows,'all','lost','缺失')[0].missing,true)
 assert.equal(mediaRows(rows,'music','the','全部').length,1)
 assert.equal(mediaRows(rows,'audio','', '全部').length,3)
})

test('same-name choices expose kind and the shortest distinguishing identifier',async()=>{
 const {mediaItemName}=await import('../src/shell/media-model.mjs')
 const items=['abcdefg1','abcdefg2','zz'].map((id,i)=>({id,name:'夜暗',kind:i===2?'状态':'卡牌'}))
 assert.notEqual(mediaItemName(items,items[0].id),mediaItemName(items,items[1].id))
 assert.equal(mediaItemName(items,'zz'),'夜暗 · 状态')
})
