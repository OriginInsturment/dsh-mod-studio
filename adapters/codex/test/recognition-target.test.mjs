import assert from 'node:assert/strict'
import test from 'node:test'
import {createElement as h} from 'react'
import {renderToStaticMarkup as render} from 'react-dom/server'
import {Editor} from '../src/shell/design.mjs'
import {DispatchDocuments} from '../src/shell/compact-controls.mjs'
import {Recognition,selectionRows} from '../src/shell/recognition.mjs'

const draft={id:'a',title:'灯',category:'设计',status:'草稿',content:'正文仅供派发核对'}
const w={version:1,items:[],docs:[draft,{...draft,id:'b',title:'潮汐'},
  {...draft,id:'c',category:'参考',title:'设定参考'},{...draft,id:'d',category:'废案',title:'草稿废案'},
  {...draft,id:'e',referenceOnly:true,title:'仅引用'},{...draft,id:'f',title:'空稿',content:' '}]}
const docs=selectionRows(w).map(row=>row.doc)
const context=host=>({
  dshRecognition:host==='dsh',desktopAI:host==='codex',cliRecognition:true,
  state:{root:'Example',project:{modId:'Example'}},tab:'design'
})

for(const host of ['codex','dsh']){
  const ctx=context(host),other=host==='codex'?'dsh':'codex'
  test(host+' 初始识别栏保留本端识别方式和独立选区按钮',()=>{
    const html=render(h(Editor,{ctx,w}))
    assert.match(html,new RegExp('data-recognition-target="'+host+'" aria-pressed="true"'))
    assert.match(html,host==='codex'?/后台 CLI.*聊天识别/:/DSH 会话.*Codex CLI/)
    assert.match(html,/选区 AI 协作/)
    assert.match(html,/开始识别/)
    assert.doesNotMatch(html,/查看任务分配/)
  })
  for(const target of [other,'dual']){
    test(host+' 选择 '+target+' 只打开所选设计文档的分配核对',()=>{
      const captured=[]
      const onDispatch=source=>captured.push(source)
      const html=render(h(Recognition,{doc:draft,w,docs,ai:{ctx},target,onTarget:()=>{},onDispatch}))
      assert.match(html,/已选全文 · 2 篇.*<li>灯<\/li><li>潮汐<\/li>.*查看任务分配/)
      assert.doesNotMatch(html,/设定参考|草稿废案|仅引用|空稿|正文仅供派发核对|开始识别|本次识别要求|data-transport|确认发送/)
      assert.deepEqual(captured,[])
      const button=DispatchDocuments({host,target,docs,onDispatch}).props.children.at(-1).props.children
      button.props.onClick()
      assert.deepEqual(captured,[{documents:docs,to:other,dual:target==='dual'}])
    })
  }
}

test('没有勾选、正恢复任务或复核时，禁止整篇派发',()=>{
  for(const patch of [{docs:[]},{disabled:true},{ai:{transportLocked:true}}]){
    const html=render(h(Recognition,{doc:draft,w,docs,ai:{},target:'dual',onTarget:()=>{},...patch}))
    assert.match(html,/<button[^>]+disabled=""[^>]*>查看任务分配/)
    if(patch.docs)assert.match(html,/请在目录勾选/)
  }
})

test('非设计、空稿和仅引用文档不启用选区协作',()=>{
  for(const doc of w.docs.slice(2)){
    const html=render(h(Editor,{w,ctx:{...context('codex'),focus:{id:doc.id}}}))
    assert.match(html,/<button[^>]+disabled=""[^>]*>选区 AI 协作/)
  }
})
