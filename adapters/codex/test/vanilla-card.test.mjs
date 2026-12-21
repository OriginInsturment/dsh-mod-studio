import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import * as React from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
import {imageToken} from '../src/client-bridge.mjs'
import {transformClient} from '../src/transform-client.mjs'
import {transformServer} from '../src/transform-server.mjs'

const read=path=>readFile(new URL(path,import.meta.url),'utf8')
const panel=transformClient(await read('../../../client.js'))
const server=transformServer(await read('../../../index.js'))
const part=(s,a,b)=>s.slice(s.indexOf(a),s.indexOf(b,s.indexOf(a)))
const {appendCardKeywords,resolvedKeywords,resolveGameText}=Function([
  part(server,'function formatPlainNumber(', 'function semanticDescriptionLines('),
  part(server,'const KEYWORD_LABELS =','const VARIABLE_LABELS ='),
  part(server,'function keywordName(', 'function readKeywordRefs('),
  part(server,'function studioKeywordGroups(', 'function decorateEntry('),
  'return {appendCardKeywords,resolvedKeywords,resolveGameText}'
].join('\n'))()
const {GameCard,cleanRichText,cleanGameText,diffRichText}=Function('React','imageToken',[
  'const {createElement:h, useMemo, useLayoutEffect, useRef} = React; const ACTIVE_PROJECT_ROOT = null',
  part(panel,'const TYPE_LABEL =','const KEYWORD_RAIL ='),
  part(panel,'function assetUrl(','function defaultPowerIconUrl('),
  part(panel,'function cleanGameText(', 'const VARIABLE_LABELS ='),
  part(panel,'function cleanRichText(','function useCardView('),
  part(panel,'function richCardText(','function plainRelicText('),
  part(panel,'function cardDisplayCost(','function CardTile('),
  'return {GameCard,cleanRichText,cleanGameText,diffRichText}'
].join('\n'))(React,imageToken)
const keywords=['Eternal','Sly','Innate','Retain','Ethereal','Unplayable','Exhaust','CardKeyword.Exhaust']
const render=(card,upgraded=false,keywordIndex)=>renderToStaticMarkup(React.createElement(GameCard,{card:{file:'Sample.cs',...card},upgraded,keywordIndex,t:x=>x}))

test('原版前序按 Insert(0) 逆序，后序按追加顺序，中文标点位于颜色外',()=>{
  const expected=['不能被打出','固有','保留','奇巧','虚无','消耗','永恒']
  assert.deepEqual(resolvedKeywords({keywords},false).map(item=>item.label),expected)
  const rich=appendCardKeywords('消耗一张牌。\n[red]消耗[/red]。',{keywords},false,true)
  const lines=expected.map(s=>'[gold]'+s+'[/gold]。')
  lines.splice(5,0,'消耗一张牌。')
  assert.equal(rich,lines.join('\n'))
  const html=render({descriptionRich:rich,keywords})
  assert.match(html,/ms2-rt-gold">消耗<\/span>。\n<span data-vr-key="Eternal" class="ms2-rt-gold">永恒<\/span>。/)
  assert.equal(html.match(/>消耗<\/span>/g).length,1)
  assert.match(html,/消耗一张牌。/)
})

test('保留自定义关键词指定位置与添加顺序，升级按标识增删并突出数值',()=>{
  const index=new Map([['Mod.Z',{label:'后缀。',position:'after'}],['Mod.A',{label:'次序',position:'after'}]])
  const card={keywords:['Mod.Z','Mod.A','Exhaust'],upgradeKeywordsRemoved:['CardKeyword.Exhaust'],upgradeKeywordsAdded:['Innate'],cost:2,costUpgrade:-1,descriptionRich:'造成6点伤害。',descriptionUpgradedRich:'造成9点伤害。'}
  assert.equal(appendCardKeywords('正文',card,false,false,index),'正文\n消耗。\n后缀。\n次序。')
  assert.equal(appendCardKeywords('正文',card,true,false,index),'固有。\n正文\n后缀。\n次序。')
  const up=render(card,true,index)
  assert.match(up,/data-vr-key="Innate" class="ms2-rt-diffup">固有/)
  assert.match(up,/data-cost-upgraded="true"/)
  assert.match(up,/固有.*ms2-rt-diffup">9.*后缀.*次序/s)
  assert.doesNotMatch(up,/消耗/)
  assert.doesNotMatch(render(card,false,index),/diffdown|固有/)
})

test('绿色在嵌套金色与图标两侧保持优先，颜色仅限游戏卡面',async()=>{
  const html=render({descriptionRich:'[green][gold]甲⟦IMG:icons/a.png⟧乙[/gold][/green][gold]丙[/gold]'})
  assert.match(html,/ms2-rt-green">甲.*ms2-rt-img.*ms2-rt-green">乙.*ms2-rt-gold">丙/s)
  const css=await read('../src/shell/proto-vanilla-card.css')
  for(const [name,color] of Object.entries({gold:'EFC851',cream:'FFF6E2',green:'7FFF00',red:'FF5555',blue:'87CEEB',purple:'EE82EE',aqua:'2AEBBE',pink:'FF78A0',orange:'FFA518'}))assert.ok(css.includes('var(--vr-'+name+',#'+color+')'))
  assert.ok(css.trim().split('\n').slice(1).every(line=>line.startsWith('.ms2-gameCard')))
})

test('正文显式颜色在草稿、生成文本及升级数值中保留，纯文本及比较忽略标签',()=>{
  const raw='[color=#A1b2c3]造成{Damage:diff()}点伤害。[/color]'
  const item={damage:6,varUpgrades:{Damage:3}}
  const base=resolveGameText(raw,item,false,true)
  const up=resolveGameText(raw,item,true,true)
  assert.equal(base,'[color=#A1b2c3]造成6点伤害。[/color]')
  assert.equal(cleanRichText(base),base)
  assert.equal(cleanGameText(base),'造成6点伤害。')
  assert.equal(resolveGameText(raw,item,true,false),'造成9点伤害。')
  assert.equal(diffRichText(base,base.replace('#A1b2c3','#123456')).base,base)
  const html=render({descriptionRich:base,descriptionUpgradedRich:up},true)
  assert.match(html,/ms2-rt-custom" style="color:#A1b2c3">9/)
  assert.doesNotMatch(html,/\[color|\[\/color/)
})

test('自定义正文与消耗同名时保留两行，只给正文应用显式颜色',()=>{
  const text='[color=#aa8833]消耗[/color]。'
  const item={keywords:['Exhaust']}
  const rich=appendCardKeywords(text,item,false,true)
  assert.equal(rich,text+'\n[gold]消耗[/gold]。')
  const html=render({...item,descriptionRich:rich})
  assert.match(html,/style="color:#aa8833">消耗.*ms2-rt-gold">消耗/s)
})

test('自定义颜色只接受六位十六进制，禁止把任意样式或标记传入 DOM',()=>{
  for(const value of ['#123','#12345678','red','var(--x)','#ffffff;background:url(x)','url(https://invalid)','" onmouseover="x']){
    const raw='[color='+value+']正文[/color]'
    const html=render({descriptionRich:raw})
    assert.doesNotMatch(html,/ms2-rt-custom|onmouseover|background:url|var\(--x\)/)
    assert.match(html,/正文/)
    assert.ok(!cleanRichText(raw).includes('[color='))
    assert.ok(!resolveGameText(raw,{},false,true).includes('[color='))
  }
})

test('普通 diff 不凭空染蓝，显式颜色及 B/I 嵌套保留，只有关键词的牌无编辑提示',()=>{
 const item={damage:6}
 assert.equal(resolveGameText('{Damage:diff()}',item,false,true),'6')
 assert.equal(resolveGameText('[blue]{Damage:diff()}[/blue]',item,false,true),'[blue]6[/blue]')
 const styled='[b][i][color=#FF33AA]火花[/color][/i][/b]'
 assert.equal(cleanRichText(styled),styled)
 assert.equal(resolveGameText(styled,item,false,true),styled)
 assert.match(render({descriptionRich:styled}),/color:#FF33AA"><b><i>火花<\/i><\/b>/)
 const html=render({descriptionRich:'',keywords:['Unplayable']})
 assert.match(html,/不能被打出/)
 assert.doesNotMatch(html,/card\.descriptionHint/)
})
