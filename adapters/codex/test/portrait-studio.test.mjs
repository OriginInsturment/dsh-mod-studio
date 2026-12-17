import test from 'node:test'
import assert from 'node:assert/strict'
import {createElement} from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
import {PortraitStudio,portraitRoster,portraitCopy} from '../src/shell/portrait-studio.mjs'

const file={path:'Mod/images/portraits/Nova.png'}
const ctx={
 state:{project:{characters:[
  {className:'Nova',title:'诺瓦',maxHp:68,startingGold:0,image:'res://Mod/images/portraits/nova.png'},
  {className:'Dark',title:'旧标题'}
 ]}},
 drafts:{character:{className:'Dark',title:'夜暗'},characters:[{className:'Dark',title:'旧预设'},{className:'Lei',title:'雷横'}]}
}
test('portrait: linked project character, active draft and saved presets have stable precedence',()=>{
 const before=structuredClone(ctx)
 assert.deepEqual(portraitRoster(ctx,file).map(h=>[h.title,h.source]),[['诺瓦','工程扫描'],['夜暗','当前草稿'],['雷横','角色预设']])
 const focus={sourceTab:'character',sourceName:'雷横'}
 assert.equal(portraitRoster({...ctx,focus},file)[0].className,'Lei')
 assert.deepEqual(ctx,before)
})
test('portrait: scene labels are honest and missing characters still allow composition',()=>{
 const html=c=>renderToStaticMarkup(createElement(PortraitStudio,{ctx:c,file,src:'data:image/png;base64,AAAA'}))
 assert.match(html(ctx),/初始金币 <b>0<\/b>/)
 assert.match(html(ctx),/设计示意/)
 assert.match(html({state:{project:{}}}),/暂无工程角色/)
 assert.match(html(ctx),/透明格/)
})
const image={naturalWidth:1200,naturalHeight:600}
const pose={zoom:150,x:10,y:-20,flip:true}
function surface(visible=true){
 const calls=[]
 const context={
  translate:(...v)=>calls.push(v),scale:(...v)=>calls.push(v),drawImage:(...v)=>calls.push(v),
  getImageData:()=>({data:[0,0,0,visible?1:0]})
 }
 return {calls,getContext:()=>context,toDataURL:()=>'data:image/png;base64,AA=='}
}
test('portrait: PNG contains just transformed source and no background or hero metadata',()=>{
 const c=surface()
 assert.deepEqual(portraitCopy(image,'夜暗',pose,c),{filename:'夜暗_800x1000.png',category:'portraits',content:'AA=='})
 assert.deepEqual(c.calls,[[480,300],[-1,1],[image,-600,-300,1200,600]])
})
test('portrait: recompute crop from source for smaller output and accept exactly 1 MiB',()=>{
 const c=surface()
 c.toDataURL=()=> 'data:image/png;base64,'+Buffer.alloc(1048576+(c.width>720?1:0)).toString('base64')
 const out=portraitCopy(image,'Nova',pose,c)
 assert.equal(out.filename,'Nova_720x900.png')
 assert.equal(Buffer.from(out.content,'base64').length,1048576)
 assert.deepEqual(c.calls.at(-1),[image,-540,-270,1080,540])
})
test('portrait: invalid stems, unsupported canvases, oversized inputs and empty output fail closed',()=>{
 assert.throws(()=>portraitCopy(image,'../x',pose,surface()),/副本名称/)
 assert.throws(()=>portraitCopy(image,'x',pose,{getContext:()=>null}),/当前宿主/)
 assert.throws(()=>portraitCopy({...image,naturalHeight:50000},'x',pose,surface()),/原图尺寸/)
 assert.throws(()=>portraitCopy(image,'x',pose,surface(false)),/没有可见内容/)
})
