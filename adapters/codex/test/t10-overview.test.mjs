import test from 'node:test'
import assert from 'node:assert/strict'
import {createElement as h} from 'react'
import {renderToStaticMarkup as render} from 'react-dom/server'
import * as overview from '../src/shell/overview.mjs'

for(const empty of [true,false]) {
  test('overview keeps pending status for '+(empty?'new':'existing')+' projects',()=>{
    const project={modId:'Demo',cards:empty?[]:[{className:'Sample'}]}
    const page=pending=>render(h(overview.ProjectPage,{state:{project},drafts:{},pending,t:key=>key}))
    for(const [state,pending,copy] of [
      ['checking',null,/检测中/],
      ['error',{error:'样例错误'},/检测失败.*样例错误/],
      ['empty',{unwritten:0,conflicts:[],missingLocalization:{}},/✓.*暂无待处理事项/],
      ['items',{unwritten:2,conflicts:['Sample.cs'],missingLocalization:{en:3}},/Sample.cs.*shell.unwritten.*en .*shell.localization/],
    ]){
      const html=page(pending)
      if(state==='items')assert.match(html,/翻译/)
      assert.equal(html.match(/<h3>待处理<\/h3>/g)?.length,1)
      assert.ok(html.includes('data-state="'+state+'"'))
      assert.match(html,copy)
      assert.equal(html.match(/st-pending /g)?.length||0,state==='items'?3:0)
      if(state!=='empty')assert.doesNotMatch(html,/暂无待处理事项/)
    }
  })
}

test('migration uses one dialog title and preserves review and confirmation controls',()=>{
  const Modal=({title,children})=>h('div',{role:'dialog'},h('h3',null,title),children)
  const html=render(h(overview.MigrationDialog,{Modal,library:'base',next:'ritsu',impact:{generated:2,handwritten:3},record:true}))
  assert.equal(html.match(/role="dialog"/g)?.length,1)
  assert.equal(html.match(/<h3/g)?.length,1)
  assert.doesNotMatch(html,/class="md"/)
  assert.match(html,/BaseLib.*RitsuLib.*已有代码保留.*>2<.*>3<.*内容 ID.*注册方式.*资源路径.*旧档.*checked="".*迁移记录.*取消.*确认切换/)
})
