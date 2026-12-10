import test from 'node:test'
import assert from 'node:assert/strict'
import {createElement as h} from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
import {StartScreen} from '../src/shell/start.mjs'

const source={configured:true,exists:true,hasProject:true,root:'C:/Temp/StudioFixture'}
function start(status,busy=false) {
  return renderToStaticMarkup(h(StartScreen,{
    source:status,busy,t:key=>key,SourceAreaPage:()=>h('h2',null,'source.requiredTitle')
  }))
}

test('start offers inline folder and manual mounting before project choices, without a second page',()=>{
  const html=start(null)
  assert.match(html,/<h2>shell\.start<\/h2>/)
  assert.doesNotMatch(html,/source\.requiredTitle|source\.intro/)
  assert.match(html,/source\.choose[\s\S]*<input[^>]+aria-label="源码目录路径"[^>]*>[\s\S]*<button[^>]*disabled=""[^>]*>source\.save[\s\S]*class="two"/)
})

test('start locks both project choices for missing or invalid source and while busy',()=>{
  for(const html of [start(null),...['configured','exists','hasProject'].map(k=>start({...source,[k]:false})),start(source,true)]){
    assert.equal(html.match(/<button[^>]+class="pick"[^>]*disabled=""/g)?.length,2)
  }
})

test('mounted path and change action precede enabled project choices',()=>{
  const html=start(source)
  assert.match(html,/游戏源码区 · C:\/Temp\/StudioFixture[\s\S]*更改[\s\S]*class="two"/)
  assert.doesNotMatch(html,/<input|class="pick"[^>]*disabled/)
})
