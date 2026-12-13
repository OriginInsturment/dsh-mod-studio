import test from 'node:test'
import assert from 'node:assert/strict'
import {recognitionModels,normalizeOptions,defaultOptions,effortLabels} from '../src/shell/recognition-options.mjs'

test('the preview model list and levels follow the confirmed Codex catalog, not arbitrary CLI values',()=>{
  assert.deepEqual(defaultOptions,{model:'gpt-6.2-sol',effort:'low',instruction:''})
  assert.deepEqual(recognitionModels.map(x=>[x.label,x.efforts.length]),[
    ['GPT-6.2 Sol',6],['GPT-6.3 Astra',7],['GPT-6.2 Astra',6],['GPT-6.1 Terra',5],['GPT-6 Luna',5]])
  assert.ok(Object.hasOwn(effortLabels,'persistent'))
  for(const {id,efforts} of recognitionModels)for(const effort of efforts)
    assert.equal(normalizeOptions({model:id,effort,instruction:''}).effort,effort)
  for(const patch of [{model:'other'},{effort:'persistent'},{effort:'ultra',model:'gpt-6-luna'},
    {model:'--shell'},{instruction:{}},{instruction:'a'.repeat(4001)},{instruction:'\0'},{extra:true}])
    assert.throws(()=>normalizeOptions({...defaultOptions,...patch}))
})
test('blank instructions use built-in rules; internal line breaks survive',()=>{
  assert.deepEqual(normalizeOptions({...defaultOptions,instruction:'   \n'}),defaultOptions)
  assert.equal(normalizeOptions({...defaultOptions,instruction:' 只识别卡牌。\r\n升级归原卡。 '} ).instruction,'只识别卡牌。\n升级归原卡。')
})
