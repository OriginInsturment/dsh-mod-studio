import assert from 'node:assert/strict'
import test from 'node:test'
import path from 'node:path'
import {runChat,runTextReceipt,validateReceipt,verifyDedicatedSession} from '../src/recognition-thread.mjs'

const file='codex/recognition-text/599707be-fb8b-4580-a9be-581554f3687f/识别结果.txt'
const link='[识别结果.txt](<C:/My Folder/工作区/'+file+'>)'

test('only the exact local TXT receipt is accepted, not another file, summary, code block or link list',()=>{
  assert.equal(validateReceipt(link,'\n'+link+'\n'),link)
  for(const answer of [null,link+'\n完成',link+link,link.replace('599707be','599707ba'),'~~~\n'+link+'\n~~~']){
    assert.throws(()=>validateReceipt(link,answer),/未原样返回/)
  }
  for(const bad of ['https://example.org/'+file,link.replace('C:/','//server/'),link.replace('C:/','https://'),
    link.replace('Folder','../..'),link.replace('工作区','a\nb'),link.replace('recognition-text','other'),
    link.replace('.txt>)','.json>)')])assert.throws(()=>validateReceipt(bad,bad),/链接无效/)
  const other=link.replace('599707be','a9a707be').replaceAll('识别结果','另一篇')
  assert.equal(validateReceipt(link+'\n\n'+other,link+'\n'+other),link+'\n\n'+other)
  assert.throws(()=>validateReceipt(link+'\n\n'+other,other+'\n'+link))
  assert.throws(()=>validateReceipt(link+'\n\n'+link,link+'\n\n'+link))
})

test('the private extraction profile refuses a durable or misplaced session and mismatched effort',()=>{
  const folder=path.resolve('scratch')
  const options={temporary:true,area:{folder},model:'gpt-6.2-sol',effort:'medium'}
  const session={model:options.model,reasoningEffort:options.effort,modelProvider:'openai',cwd:folder,
    thread:{id:'temporary',ephemeral:true},runtimeWorkspaceRoots:[],sandbox:{type:'readOnly'},approvalPolicy:'never'}
  assert.equal(verifyDedicatedSession(session,options),'temporary')
  for(const override of [{thread:{id:'wrong',ephemeral:false}},{cwd:path.join(folder,'other')},
    {reasoningEffort:null},{reasoningEffort:'low'},{runtimeWorkspaceRoots:[folder]}])
    assert.throws(()=>verifyDedicatedSession({...session,...override},options),/未发送/)
})

test('aborted work and invalid receipts stop before a process or paid turn',async()=>{
  const signal=AbortSignal.abort()
  await assert.rejects(runChat({signal}),/已停止/)
  await assert.rejects(runTextReceipt({signal,link}),/已停止/)
  await assert.rejects(runTextReceipt({link:'bad'}),/链接无效/)
})
