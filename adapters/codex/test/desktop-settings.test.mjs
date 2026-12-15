import test from 'node:test'
import assert from 'node:assert/strict'
import {createElement as h} from 'react'
import {renderToStaticMarkup as render} from 'react-dom/server'
import {DesktopSettings} from '../src/shell/desktop-settings.mjs'
import {recognitionModels,defaultOptions,desktopModels,normalizeDesktopSettings} from '../src/shell/recognition-options.mjs'

test('restored selections normalize to the original five models and supported non-persistent efforts',()=>{
  assert.deepEqual(desktopModels().map(m=>m.id),recognitionModels.map(m=>m.id))
  assert.equal(desktopModels().some(m=>m.efforts.includes('persistent')),false)
  for(const model of desktopModels())for(const effort of model.efforts)
    assert.deepEqual(normalizeDesktopSettings({model:model.id,effort}),{model:model.id,effort})
  assert.throws(()=>normalizeDesktopSettings({model:'gpt-6-luna',effort:'ultra'}),/不支持/)
  assert.throws(()=>normalizeDesktopSettings({model:'--help',effort:'low'}),/不支持/)
  assert.throws(()=>normalizeDesktopSettings({model:'gpt-6.3-astra',effort:'persistent'}),/不支持/)
})

test('shared selector visibly exposes model and reasoning controls',()=>{
  const html=render(h(DesktopSettings,{settings:{...defaultOptions,model:'gpt-6.2-astra',effort:'high'},onChange(){}}))
  assert.match(html,/aria-label="模型"/)
  assert.match(html,/aria-label="推理强度"/)
  assert.match(html,/gpt-6\.2-astra/)
  assert.match(html,/high/)
  assert.doesNotMatch(html,/persistent/)
})

test('settings changes hand off only model and effort, never extra instructions',()=>{
  const settings=normalizeDesktopSettings({model:'gpt-6.1-terra',effort:'xhigh',instruction:'不要传播'})
  assert.deepEqual(settings,{model:'gpt-6.1-terra',effort:'xhigh'})
  assert.doesNotMatch(JSON.stringify(settings),/不要传播/)
})
