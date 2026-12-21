import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {createElement as h} from 'react'
import {renderToStaticMarkup as render} from 'react-dom/server'
import {formatSelection,hexColor,FormatArea,FormatField} from '../src/shell/vanilla-format.mjs'
import {transformClient} from '../src/transform-client.mjs'

test('style spans preserve exact surrounding text and keep the words selected',()=>{
  const before='获得{Block:diff()}点格挡。\n[red]原标签[/red]'
  const a=before.indexOf('格挡')
  for(const tag of ['gold','blue','green','red','purple','orange','pink','aqua','b','i','1a2b3c','#1A2B3C']){
    const r=formatSelection(before,a,a+2,tag)
    const hex=hexColor(tag)
    assert.equal(r.value,before.replace('格挡',hex?'[color=#1A2B3C]格挡[/color]':'['+tag+']格挡[/'+tag+']'))
    assert.equal(r.value.slice(r.start,r.end),'格挡')
  }
  assert.equal(formatSelection('[gold]字[/gold]',6,7,'i').value,'[gold][i]字[/i][/gold]')
})

test('no empty, malformed, partial or protected selection can insert formatting',()=>{
  for(const [s,start,end] of [['甲',1,1],['甲',-1,1],[' ',0,1],['甲',0,2],['😃',0,1],['[gold]文字[/gold]',1,3],
    ['[gold]文字[/gold]',5,7],['{Damage:diff()}',0,15],['{Count:plural:甲|{Value}}',14,15],
    ['[img]path[/img]',6,8],['%Name%',2,3],['<tag>',1,3],['%1$s',2,3]]){
    const r=formatSelection(s,start,end,'gold')
    assert.ok(r.error,s)
    assert.equal(r.value,undefined)
  }
  for(const tag of ['img','green]x','123','00112233','rgb(1,2,3)','/b','color=#ffffff']){
    assert.ok(formatSelection('有效',0,2,tag).error)
  }
})

test('format tools preserve field labels and cannot submit or modify locked controls',()=>{
  for(const flags of [{disabled:true},{readOnly:true},{}]){
    const html=render(h(FormatField,{label:'事件选项'},h('textarea',{...flags,value:'文字',onChange:()=>{}})))
    assert.match(html,/<label[^>]*><span[^>]*>事件选项<\/span><textarea[^>]*>文字<\/textarea><\/label>/)
    const buttons=html.match(/<button[^>]*>/g)
    assert.equal(buttons.length,11)
    assert.ok(buttons.every(b=>b.includes('type="button"')&&b.includes('disabled')===!!(flags.disabled||flags.readOnly)))
    assert.match(html,/var\(--vr-gold,/)
  }
  assert.match(render(h(FormatArea,{value:'描述',onChange:()=>{}})),/aria-label="描述"/)
})

test('transformed shared forms opt in only the twelve copy fields and retain normal onChange handlers',async()=>{
  const client=transformClient(await readFile(new URL('../../../client.js',import.meta.url),'utf8'))
  for(const [name,count] of Object.entries({Card:2,Relic:2,Potion:1,Power:3,Enchantment:2,Event:2})){
    const start=client.indexOf('function '+name+'PresetForm(')
    const body=client.slice(start,client.indexOf('\n    function ',start+1))
    assert.equal(body.match(/studio\?\.format(?:Field|Area)/g)?.length,count,name)
    assert.doesNotMatch(body,/studio\?\.formatArea[^}]*semanticText/)
    if(['Card','Potion','Relic'].includes(name))assert.match(body,/description: event.target.value, descriptionManual: true/)
    if(name==='Event')assert.match(body,/setOption\(stageIndex, optionIndex, \{ description: change.target.value \}\)/)
  }
})

test('重复上色替换一层，粗斜体可切换，改动范围不影响相邻文字与变量',()=>{
 const a='前[color=#abc123]词[/color]后{Value}'
 const i=a.indexOf('词')
 const b=formatSelection(a,i,i+1,'gold')
 assert.equal(b.value,'前[gold]词[/gold]后{Value}')
 assert.equal(a.slice(0,b.from)+b.insertion+a.slice(b.to),b.value)
 const c=formatSelection(b.value,b.start,b.end,'#ABC123')
 assert.equal(c.value,'前[color=#ABC123]词[/color]后{Value}')
 for(const tag of ['b','i']){
  const add=formatSelection(c.value,c.start,c.end,tag)
  const remove=formatSelection(add.value,add.start,add.end,tag)
  assert.equal(remove.value,c.value)
  assert.equal(remove.value.slice(remove.start,remove.end),'词')
 }
 assert.equal(formatSelection('[gold]甲乙[/gold]',6,7,'blue').value,'[gold][blue]甲[/blue]乙[/gold]')
})


test('组合样式换色和关闭粗体保留斜体及选区',()=>{
 const run=(...styles)=>styles.reduce(({value,start,end},s)=>formatSelection(value,start,end,s),{value:'前字后',start:1,end:2})
 for(const [r,expected] of [
  [run('b','i','b'),'前[i]字[/i]后'],
  [run('#AA2233','b','blue'),'前[b][blue]字[/blue][/b]后'],
  [run('gold','b','i','b','i'),'前[gold]字[/gold]后']
 ]){
  assert.equal(r.value,expected)
  assert.equal(r.value.slice(r.start,r.end),'字')
 }
})
