import test from 'node:test'
import assert from 'node:assert/strict'
import {createElement as h} from 'react'
import {renderToStaticMarkup as render} from 'react-dom/server'
import {EntryEditor,DesignCopy} from '../src/shell/entry-editor.mjs'
import {Recognition} from '../src/shell/recognition.mjs'
const ctx={view:{},state:{root:'sample',project:{modId:'Example'}},Modal:()=>h('dialog',null,'old')}
const entry={kind:'ancient',docId:'a',designId:'x',name:'星旅人',file:'Scripts/Star.cs'}
test('inline source/design renderers own the page while the existing transaction owns save and undo',()=>{
  for(const mode of ['source','design']){
    const html=render(h(EntryEditor,{entry,ctx,mode,type:'先古',renderPage:p=>{
      assert.equal(p.entry,entry)
      assert.equal(p.mode,mode)
      assert.equal(typeof p.update,'function')
      assert.deepEqual(p.fields,[])
      return h('section',null,p.status,p.actions)
    }}))
    assert.doesNotMatch(html,/dialog/)
    assert.match(html,/← 返回库/)
  }
})
test('independent design copy renderer receives editable seed but no file write target',()=>{
  const html=render(h(DesignCopy,{ctx,entry,excerpt:'星旅人首次出现。',renderPage:p=>{
    assert.equal(typeof p.change,'function')
    assert.deepEqual(p.value,{title:'星旅人 副本',content:'星旅人首次出现。'})
    return h('section',null,p.status,p.actions)
  }}))
  assert.doesNotMatch(html,/dialog/)
  assert.match(html,/放弃新建.*保存为新设计文档/)
})
test('document result list precedes a separately labeled AI panel, with only one set of controls',()=>{
  const doc={id:'a',title:'样稿',category:'设计',content:'第一稿'}
  const html=render(h(Recognition,{doc,w:{docs:[doc]},ai:{hasDocs:true}}))
  assert.match(html,/dd-result-pane.*本篇清单.*dd-settings-pane.*AI 识别.*开始识别/s)
  assert.equal(html.match(/<textarea/g)?.length,1)
  assert.equal(html.match(/<select/g)?.length,2)
})
test('all full source pages can switch to the local C# editor; design text stays separate',()=>{
 const show=mode=>render(h(EntryEditor,{entry,ctx,mode,type:'先古',renderPage:p=>h('section',null,p.status,p.actions)}))
 assert.match(show('source'),/内嵌源码/)
 assert.doesNotMatch(show('design'),/内嵌源码/)
})
