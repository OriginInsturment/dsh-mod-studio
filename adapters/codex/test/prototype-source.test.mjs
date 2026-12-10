import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {createElement as h} from 'react'
import {renderToStaticMarkup as render} from 'react-dom/server'
import {ProtoPage,PI,ProtoNav} from '../src/shell/prototype.mjs'
test('integrated prototype navigation has three independent destinations, icons and live counts',()=>{
 const html=render(h(ProtoNav,{ctx:{tab:'orbs',navigate:()=>{},t:key=>key},count:k=>k==='orbs'?17:0}))
 assert.equal((html.match(/data-k="list"/g)||[]).length,3)
 assert.match(html,/data-l="充能球"/);assert.match(html,/>17</)
 assert.doesNotMatch(html,/onclick=|示例工程|iframe/)
})
test('reference pages have a scoped main, real SVG and a single centered wrapper',async()=>{
 const html=render(h(ProtoPage,{page:'overview'},h(PI,{name:'dash'})))
 assert.match(html,/data-proto="overview"/);assert.match(html,/class="wrap"/)
 assert.match(html,/<rect|<path/)
 const css=await readFile(new URL('../src/shell/prototype-source.css',import.meta.url),'utf8')
 for(const k of ['cards','content','kw','doc','list','character','verify','preview','code','set','start','overview','ai','git','rel'])assert.ok(css.includes('[data-proto="'+k+'"]'))
 assert.doesNotMatch(css,/@import|url\(|<script|onclick=/i)
})
