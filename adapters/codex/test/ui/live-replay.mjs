import assert from 'node:assert/strict'
import {readFile,writeFile} from 'node:fs/promises'
import path from 'node:path'
import {docs,answer,extraction,firstStage} from '../public-rule-fixture.mjs'

// The quick, deep and team suites all use the same Desktop link contract.
// Only the first line is reported back as evidence. A draft contains a key.
export function directChat(url,root,{role,projectId=crypto.randomUUID(),privateText=[]}={}){
  assert.equal(url.protocol,'codex:')
  assert.equal(url.host,'threads')
  assert.equal(url.pathname,'/new')
  const cwd=url.searchParams.get('path'),draft=url.searchParams.get('prompt')
  assert.equal(cwd,path.join(path.dirname(root),'识别区'))
  assert.ok(draft&&!/create_thread|send_message_to_thread|operation="dispatch"/.test(draft))
  assert.match(draft,/list_projects.*唯一.*rootPaths/)
  assert.ok(privateText.every(text=>!draft.includes(text)),'Source material in the new chat draft')
  assert.ok(draft.includes('gpt-6.2-astra')&&draft.includes('high'))
  assert.ok(draft.includes('nextRead')&&draft.includes('message.threadId')&&/(?:本|当前|这条)聊天/.test(draft))
  assert.ok(/(?:不|禁止|不得|不要)转发/.test(draft)&&draft.includes('firstLine'))
  const refs=[...draft.matchAll(/operation="handoff",id=([\w-]+),token=([\w-]+),observed=/g)]
  assert.equal(refs.length,1)
  const [,id,token]=refs[0],firstLine=draft.split('\n')[0]
  const uuid=/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i
  assert.ok(uuid.test(id)&&uuid.test(token)&&id!==token)
  assert.ok(firstLine.includes('设计识别')&&firstLine.includes('Demo')&&firstLine.includes(id.slice(0,8)))
  assert.ok(!firstLine.includes(token)&&!firstLine.includes(id))
  if(role)assert.ok(firstLine.includes(role))
  const threadId=crypto.randomUUID()
  const thread={id:threadId,hostId:'local',cwd,title:'桌面自动标题',model:'gpt-6.2-astra',reasoningEffort:'high'}
  const observed={threadId,detail:{...thread,firstLine},listed:{...thread,projectId}}
  return {operation:'handoff',id,token,observed}
}

// Replay the exact public t6 model output in a fresh packaged panel.
// No live Codex dispatch, real project, or real user task is used here.
export async function run({frame,page,fixture,nav,shot,output}){
  const f=await fixture('empty')
  const button=name=>frame.getByRole('button',{name,exact:true})
  await f.call('project-design-save',{kind:'design',name:'workspace',value:{version:1,items:[],docs}})
  await nav('design')
  await button('全选').first().click()
  await frame.getByLabel('模型',{exact:true}).selectOption('gpt-6.2-astra')
  await frame.getByLabel('推理强度',{exact:true}).selectOption('high')
  await button('开始识别').click()
  await frame.getByText(/深度识别预计 1 个任务聊天/).waitFor()
  await button('确认发送').click()
  await button('打开桌面新聊天').waitFor()
  assert.equal(await page.evaluate(()=>window.testLinks?.length??0),0)
  await button('打开桌面新聊天').scrollIntoViewIfNeeded()
  await shot('direct-chat')
  await button('打开桌面新聊天').click()
  await page.waitForFunction(()=>window.testLinks?.length)
  const url=new URL(await page.evaluate(()=>window.testLinks[0]))
  const handoff=directChat(url,f.root,{privateText:['双印共鸣','潮声','晨钟']})
  const task=async args=>{
    const r=await f.client.callTool({name:'creation_studio_ai_task',arguments:args})
    assert.ok(!r.isError,r.content[0].text)
    return JSON.parse(r.content[0].text)
  }
  const {message,nextRead}=await task(handoff)
  assert.equal(message.threadId,handoff.observed.threadId)
  assert.ok(nextRead.token&&nextRead.token!==handoff.token)
  const waiting=await task(nextRead)
  assert.equal(waiting.status,'waiting')
  assert.equal(waiting.prompt,undefined)
  await button('核对无误，放行材料').scrollIntoViewIfNeeded()
  await shot('direct-release')
  await button('核对无误，放行材料').click()
  await button('核对无误，放行材料').waitFor({state:'detached'})
  let result
  for(const [stage,content] of [['understand',firstStage],['extract',extraction],['audit',answer]]){
    const step=await task(nextRead)
    assert.equal(step.stage,stage)
    result=await task({...nextRead,operation:'complete',stage,output:content})
    assert.equal(result.status,stage==='audit'?'accepted':'continue')
  }
  assert.deepEqual(await page.evaluate(()=>[window.testLinks.length,window.messages??0]),[1,0])
  assert.equal(result.links.length,2)
  for(const [i,link] of result.links.entries()){
    const txt=await readFile(link.split('(<')[1].slice(0,-2),'utf8')
    if(i===0){assert.match(txt,/双印共鸣/);assert.doesNotMatch(txt,/潮声|晨钟/)}
    else{assert.match(txt,/潮声/);assert.match(txt,/晨钟/)}
    await writeFile(path.join(output,i?'content.txt':'mechanism.txt'),txt)
  }
  await frame.locator('fieldset.er:enabled').waitFor()
  await button('查看晨钟').click()
  await shot('review')
  await button('全选可导入').click()
  await button('确认写入内容页').click()
  await button('继续复核').waitFor()
  await frame.locator('fieldset.er:enabled').waitFor()
  const w=(await f.call('project-record-read',{kind:'design',name:'workspace'})).value
  assert.equal(w.items.length,3)
  assert.equal(w.items.find(i=>i.name==='晨钟').behaviors.length,2)
  await nav('code')
  await button('机制复核').click()
  const work=frame.locator('.rw')
  await work.locator('.rw-row').filter({hasText:'双印共鸣'}).filter({hasText:'结合时'}).click()
  assert.equal(await work.locator('.rw-row').count(),5)
  assert.match(await work.locator('.rw-impact').innerText(),/潮声/)
  assert.equal(await work.locator('.rw-row').filter({hasText:'晨钟'}).count(),2)
  await shot('rules')
  await button('逻辑流程图').click()
  const op=frame.getByLabel('条件关系',{exact:true}),states={}
  assert.equal(await op.inputValue(),'bothOnly')
  for(const value of ['bothOnly','all','any']){
    await op.selectOption(value)
    const rows=work.locator('.rw-combination')
    assert.equal(await rows.count(),4)
    states[value]=[]
    for(let i=0;i<4;i++){
      await rows.nth(i).click()
      states[value].push(await work.locator('.rw-result').getAttribute('data-value'))
    }
    await rows.nth(2).click()
    await work.locator('.rw-side').evaluate(el=>el.scrollTop=el.scrollHeight)
    await shot(value)
  }
  assert.deepEqual(states,{bothOnly:['null','null','null','true'],all:['false','false','false','true'],any:['false','true','true','true']})
  assert.deepEqual((await f.call('project-record-read',{kind:'design',name:'workspace'})).value,w)
  await writeFile(path.join(output,'replay.json'),JSON.stringify({states,items:w.items.map(i=>({name:i.name,kind:i.kind,behaviors:i.behaviors}))},null,2))
  console.log('REPLAY',JSON.stringify(states))
}
