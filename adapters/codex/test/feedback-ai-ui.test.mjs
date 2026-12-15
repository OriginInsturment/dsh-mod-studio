import test from 'node:test'
import assert from 'node:assert/strict'
import {createElement as h} from 'react'
import {renderToStaticMarkup as render} from 'react-dom/server'
import {FeedbackAI,FeedbackMaterials,FeedbackDiagnosis,feedbackScope,checkAnalysisPlan,checkAnalysisJob,repairTarget} from '../src/shell/feedback-ai.mjs'

const settings={model:'gpt-6.2-sol',effort:'low'}
const image={name:'现场.png',data:'data:image/png;base64,AAAA'}
const issue={id:'i1',designId:'d1',file:'Cards/Demo.cs',ruleIds:['r1'],log:'敏感信息\n重复结算',attachments:[image,{name:'日志.txt',text:'日志原文'}]}
const ctx={desktopAI:true,state:{root:'fixture',project:{modId:'Demo'}}}
const plan={planId:'p1',materials:[{label:'实际表现',text:'两次 <b>'}],images:[image],...settings}
const report={revision:'r1',facts:[{text:'结算两次',source:'第一条',quote:'日志片段'}],hypotheses:['重复触发'],suggestions:['核对回调']}
test('分析默认不附源码、日志、规则或截图，清理后只提交选中材料',()=>{
  const body=feedbackScope(issue,'r1',settings,{})
  assert.deepEqual(body,{id:'i1',revision:'r1',settings,includeFile:false,includeRule:false,log:'',attachmentIndices:[]})
  assert.equal(feedbackScope(issue,'r1',settings,{log:'重复结算',attachmentIndices:[1]}).log,'重复结算')
  const html=render(h(FeedbackAI,{ctx,issue,revision:'r1'}))
  assert.doesNotMatch(html,/确认发送|checked=/)
  assert.match(html,/AI 只读分析/)
})
test('附件限定原有索引、总截图体积和核对时展示的图像',()=>{
  for(const selection of [[-1],[2],[0,0],[1.5]])assert.throws(()=>feedbackScope(issue,'r1',settings,{attachmentIndices:selection}))
  const large={...image,data:'data:image/png;base64,'+'A'.repeat(1536000)}
  assert.throws(()=>feedbackScope({...issue,attachments:[large,large]},'r1',settings,{attachmentIndices:[0,1]}))
  const body=feedbackScope(issue,'r1',settings,{attachmentIndices:[0]})
  assert.doesNotThrow(()=>checkAnalysisPlan(issue,body,plan))
  for(const patch of [{planId:''},{materials:[]},{images:[]},{images:[{...image,data:'https://example.invalid'}]},{effort:'medium'}])
    assert.throws(()=>checkAnalysisPlan(issue,body,{...plan,...patch}))
  const html=render(h(FeedbackMaterials,{plan}))
  for(const value of ['实际表现','两次 &lt;b&gt;','现场.png','GPT-6.2 Sol','Low'])assert.ok(html.includes(value),value)
})
test('证据与猜测分开，历史报告标注版本，修复只传导航所需的标识',()=>{
  const html=render(h(FeedbackDiagnosis,{report,revision:'r2'}))
  for(const value of ['历史','r1','结算两次','第一条','日志片段','重复触发','核对回调'])assert.ok(html.includes(value),value)
  assert.deepEqual(repairTarget(issue),{page:'code',args:{section:'rules',ruleItem:'d1',batch:true,repairIssue:'i1'}})
  assert.deepEqual(repairTarget({...issue,designId:''}),{page:'code',args:{file:'Cards/Demo.cs'}})
  assert.equal(repairTarget({id:'i'}),null)
})
test('只接受同一任务的进度，完成时报告必须包含依据和修订',()=>{
  const result={jobId:'j',status:'ready',report}
  assert.doesNotThrow(()=>checkAnalysisJob(result,'j'))
  for(const status of ['running','cancelled','stale','error'])assert.doesNotThrow(()=>checkAnalysisJob({jobId:'j',status},'j'))
  for(const patch of [{jobId:'k'},{status:'unexpected'},{report:null},{report:{...report,revision:''}},
    {report:{...report,facts:[{text:'无依据'}]}}])assert.throws(()=>checkAnalysisJob({...result,...patch},'j'))
})
