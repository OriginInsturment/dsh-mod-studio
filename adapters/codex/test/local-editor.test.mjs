import test from 'node:test'
import assert from 'node:assert/strict'
import {createElement as h} from 'react'
import {renderToStaticMarkup as html} from 'react-dom/server'
import * as local from '../src/shell/local-editor.mjs'

test('已移除的编辑器不能自动切换；唯一剩余项仍可显式选择',()=>{
  const editor={id:'other',name:'替代编辑器',exe:'other.exe'}
  const data={editors:[editor],selected:editor.id,missing:true}
  const select=html(h(local.LocalEditor,{editor:{data}}))
  assert.match(select,/<option [^>]*value=""[^>]*selected=""[^>]*>请选择编辑器<\/option><option value="other">替代编辑器/)
  assert.doesNotMatch(select,/other\.exe/)
  assert.equal(local.currentEditor(data),undefined)
  assert.equal(local.currentEditor({...data,missing:false}),editor)
})
