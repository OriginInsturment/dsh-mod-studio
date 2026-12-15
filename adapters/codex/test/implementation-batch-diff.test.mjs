import test from 'node:test'
import assert from 'node:assert/strict'
import {batchPrompt} from '../src/implementation-batch-diff.mjs'
import {proposeChanges} from '../src/implementation-diff.mjs'

test('修复只发送当前目标的编号诊断和批准的只读引用',()=>{
  const file='Scripts/Target.cs',dependency='Scripts/Rule.cs',other='Scripts/PriorOther.cs'
  const stage={files:[{file,base:'class Old {}'}],materials:[],references:[dependency]}
  const job={plan:{stages:[stage]},stageIndex:0,attempt:1,previous:{
    changes:[{file,after:'class Target {}'},{file:dependency,after:'class Rule {}'},{file:other,after:'class PriorOther {}'}],
    diagnostics:[file+'(5,4): error CS0029: bool',other+'(3,1): warning CS0169: omitted',
      dependency+'(1,1): error CS9999: example',file+'(4,1): warning CS0618: deprecated',
      file+'(old).cs(2,4): error CS1555: unrelated']}}
  const prompt=batchPrompt(job)
  assert.match(prompt,/#1\(5,4\): error CS0029/)
  assert.match(prompt,/class Rule/)
  assert.match(prompt,/class Target/)
  assert.doesNotMatch(prompt,/Old|\.cs|PriorOther|CS0169|CS9999|CS0618|CS1555/)
  job.previous.diagnostics.shift()
  assert.throws(()=>batchPrompt(job),/本阶段/)
})

test('只有修复允许保留其他文件，仍校验完整结构',()=>{
  const patch={explanation:'保持原样',notes:[],replacements:[]}
  const source='class A {}'
  assert.throws(()=>proposeChanges(source,patch))
  assert.equal(proposeChanges(source,patch,{allowUnchanged:true}),null)
  for(const extra of [{notes:[0]},{explanation:''},{path:'Scripts/A.cs'}])
    assert.throws(()=>proposeChanges(source,{...patch,...extra},{allowUnchanged:true}))
})
