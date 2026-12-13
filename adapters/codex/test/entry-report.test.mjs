import test from 'node:test'
import assert from 'node:assert/strict'
import {createElement as h} from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
import {EntryReport,updateEntryJob} from '../src/shell/entry-report.mjs'

function fixture(){
  const entry={kind:'cards',name:'样例',file:'Scripts/Example.cs'}
  const state={root:'isolated',project:{modId:'Demo'}}
  const key=JSON.stringify([state.root,state.project.modId,entry])
  const saved={jobId:'old',selection:{primary:entry.file,dependencies:[]},plan:{materials:[]}}
  const jobs=new Map([[key,saved]])
  const ctx={state,view:{entryJobs:jobs},Modal:({children})=>children}
  const render=()=>renderToStaticMarkup(h(EntryReport,{ctx,entry}))
  const reply=(value,error)=>updateEntryJob(jobs,key,saved.jobId,value,error)
  return {jobs,key,saved,reply,render}
}

test('读取或取消的回执丢失时，重开仍保留编号、重查和取消，不允许新建任务',()=>{
  const {jobs,key,saved,reply,render}=fixture()
  for(const error of [
    Object.assign(Error('断线'),{code:'network',status:0}),
    Object.assign(Error('工程身份变化，请重新打开。'),{code:'studio-codex/review-stale',status:409}),
    Object.assign(Error('分析范围已失效，请重新核对并确认。'),{code:'network',status:0})
  ]){
    assert.equal(reply(null,error).status,'unknown')
    assert.equal(jobs.get(key).jobId,saved.jobId)
    const view=render()
    assert.match(view,/取消分析/)
    assert.match(view,/重试读取/)
    assert.doesNotMatch(view,/重新核对范围|仅主实现重新核对|确认分析/)
  }
  assert.equal(reply({jobId:'old',status:'running'}).status,'running')
  assert.equal(jobs.get(key).jobId,'old')
  assert.equal(reply({jobId:'old',status:'ready',report:{effects:[]}}).status,'ready')
  assert.equal(jobs.get(key).jobId,'old')
  assert.doesNotMatch(render(),/重试读取/)
})

test('仅确认的过期、取消或失败可释放任务指针；过期计划可重选材料',()=>{
  for(const status of ['stale','cancelled','error']){
    const {reply,jobs,key}=fixture()
    assert.equal(reply({jobId:'old',status}).status,status)
    assert.ok(!jobs.has(key))
  }
  const {reply,jobs,key}=fixture()
  const error=Object.assign(Error('分析范围已失效，请重新核对并确认。'),{code:'studio-codex/review-stale',status:409})
  assert.equal(reply(null,error).status,'stale')
  assert.ok(!jobs.has(key))
})

test('无效回执、错误编号和旧任务迟到的结果不能丢掉当前任务',()=>{
  const {reply,jobs,key,saved}=fixture()
  for(const bad of [null,{jobId:'other',status:'cancelled'},{jobId:'old',status:'no-such-state'},{jobId:'old',status:'ready'}]){
    assert.equal(reply(bad).status,'unknown')
    assert.equal(jobs.get(key).jobId,saved.jobId)
  }
  const active={...saved,jobId:'new'}
  jobs.set(key,active)
  assert.equal(reply({jobId:'old',status:'cancelled'}),null)
  assert.equal(jobs.get(key),active)
})
