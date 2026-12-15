import assert from 'node:assert/strict'
import {readFile,writeFile} from 'node:fs/promises'
import {setTimeout as delay} from 'node:timers/promises'
import path from 'node:path'
import {docs,answer} from '../public-rule-fixture.mjs'

const workspace={version:1,items:[],docs}
const instruction='逐项核对两份样例的独立条目和时机。'
const model='gpt-6.2-astra',thinking='high'
const labels={mechanics:'机制与状态',cards:'卡牌与遗物',other:'事件与其他',audit:'统一复核'}

// Exercise the packaged stdio server with simulated Desktop thread metadata.
// Recover every task reference from the actual outgoing text, never from disk.
export async function run({frame,page,fixture,nav,shot,output}){
  const button=name=>frame.getByRole('button',{name,exact:true})
  const panel=frame.locator('.dd-ai-task')
  const tab=(role,status)=>frame.locator('.dd-team-nav [data-role="'+role+'"][data-status="'+status+'"]')
  const actions=[],hostUrl=page.url()
  let opened=false
  page.on('popup',()=>{opened=true})
  page.on('request',req=>{
    if(req.method()==='POST'&&req.url().endsWith('/tool'))actions.push(req.postDataJSON().arguments.action)
  })
  const count=action=>actions.filter(x=>x===action).length
  async function oneSend(){
    assert.equal(opened,false)
    assert.equal(page.url(),hostUrl)
    assert.equal(count('review-ai-start'),1)
    assert.equal(count('desktop-ai-release'),0)
    assert.deepEqual(await page.evaluate(()=>[window.messages,window.testLinks??[]]),[1,[]])
    assert.equal(await frame.locator('.dd-team-current').count(),0)
    assert.equal(await button('核对无误，放行材料').count(),0)
  }
  async function start(mode,hostResult={}){
    const f=await fixture('empty')
    actions.length=0
    await page.evaluate(result=>{window.testMessages=[];window.testMessageResult=result},hostResult)
    await f.call('project-design-save',{kind:'design',name:'workspace',value:workspace})
    await nav('design')
    await button('全选').first().click()
    await frame.getByLabel('模型',{exact:true}).selectOption(model)
    await frame.getByLabel('推理强度',{exact:true}).selectOption(thinking)
    await frame.getByLabel('识别模式',{exact:true}).selectOption(mode)
    await frame.getByLabel('本次识别要求',{exact:true}).fill(instruction)
    await button('开始识别').click()
    await button('确认发送').waitFor()
    const automatic=panel.getByRole('checkbox',{name:/自动调度并放行材料/})
    assert.equal(await automatic.isChecked(),false)
    if(mode==='team'&&hostResult.sent!==false){
      await button('确认发送').scrollIntoViewIfNeeded()
      await shot('00-default')
    }
    await automatic.check()
    for(const doc of docs)assert.ok((await panel.innerText()).includes(doc.title))
    if(mode==='team'&&hostResult.sent!==false){
      assert.equal(await panel.locator('.dd-team-plan li').count(),4)
      await button('确认发送').scrollIntoViewIfNeeded()
      await shot('01-plan')
    }
    assert.equal(count('review-ai-start'),0)
    assert.equal(await page.evaluate(()=>window.messages??0),0)
    await button('确认发送').evaluate(b=>{b.click();b.click()})
    await page.waitForFunction(()=>window.testMessages.length>0)
    await button('停止等待').waitFor()
    await oneSend()
    const [msg]=await page.evaluate(()=>window.testMessages)
    assert.equal(msg.role,'user')
    assert.deepEqual(msg._meta['openai/message'],{target:'new',send:true})
    assert.equal(msg.content.length,1)
    assert.equal(msg.content[0].type,'text')
    const text=msg.content[0].text
    function checkEnvelope(value){
      const serialized=JSON.stringify(value).replace(/[\\/]+/g,'/')
      for(const privateText of [instruction,f.root,...docs.flatMap(d=>[d.title,d.content,...d.content.split('\n').filter(s=>s.length>5)])]){
        assert.ok(!serialized.includes(privateText.replaceAll('\\','/')),'Unexpected source or project data in dispatcher message')
      }
      assert.ok(!/双印共鸣|潮声|晨钟/.test(serialized),'Unexpected sample names in dispatcher message')
    }
    checkEnvelope(msg)
    return {f,text,checkEnvelope}
  }
  const {f,text,checkEnvelope}=await start('team')
  const ids=new Set()
  function targets(prompt,roles){
    checkEnvelope(prompt)
    assert.ok(prompt.includes(JSON.stringify(f.recognitionArea)))
    const params=prompt.split('\n').filter(s=>s.startsWith('{')).map(s=>JSON.parse(s))
    const refs=[...prompt.matchAll(/operation="handoff",id=([\w-]+),token=([\w-]+),observed=/g)]
    assert.equal(params.length,roles.length)
    assert.equal(refs.length,roles.length)
    return Object.fromEntries(roles.map((role,i)=>{
      const {title,target,prompt:greeting}=params[i]
      const [,id,token]=refs[i]
      assert.deepEqual(target,{type:'project',projectId:f.recognitionProjectId,environment:{type:'local'}})
      assert.equal(params[i].model,model)
      assert.equal(params[i].thinking,thinking)
      assert.match(greeting,/就绪/)
      assert.ok(title.includes(labels[role])&&title.endsWith(id.slice(0,8)))
      assert.ok(!ids.has(id))
      ids.add(id)
      return [role,{id,token,title}]
    }))
  }
  await panel.getByText('已请求调度。').waitFor()
  await tab('audit','pending').getByText('等待三组交回').waitFor()
  const workers=targets(text,['mechanics','cards','other'])
  const [,id,token]=text.match(/operation="dispatch",id=([\w-]+),token=([\w-]+)/)
  assert.equal(id,workers.mechanics.id)
  assert.ok(token===workers.mechanics.token)
  const dispatch={operation:'dispatch',id,token}
  const call=args=>f.client.callTool({name:'creation_studio_ai_task',arguments:args})
  async function task(args){
    const r=await call(args)
    assert.ok(!r.isError,r.content[0].text)
    return JSON.parse(r.content[0].text)
  }
  async function handoff(role,{id,token,title},mismatch){
    await tab(role,'running').waitFor()
    const threadId=crypto.randomUUID()
    const detail={id:threadId,hostId:'local',title,cwd:f.recognitionArea,model,reasoningEffort:thinking}
    const observed={threadId,detail,listed:{...detail,projectId:f.recognitionProjectId}}
    const args={operation:'handoff',id,token,observed}
    if(mismatch){
      const rejected=await call({...args,observed:{...observed,listed:{...observed.listed,...mismatch}}})
      assert.ok(rejected.isError)
      assert.match(rejected.content[0].text,/不匹配/)
      assert.equal(rejected.structuredContent?.nextRead,undefined)
    }
    const {message,nextRead}=await task(args)
    assert.equal(message.threadId,threadId)
    assert.equal(nextRead.id,id)
    assert.equal(nextRead.operation,'read')
    assert.ok(nextRead.token!==token)
    assert.ok((await call(args)).isError,'Duplicate handoff accepted')
    const waiting=await task(nextRead)
    assert.equal(waiting.status,'waiting')
    assert.equal(waiting.prompt,undefined)
    return nextRead
  }
  async function released(role,nextRead){
    const deadline=Date.now()+10000
    let input
    do{
      await delay(300)
      input=await task(nextRead)
      if(input.status!=='waiting')break
      assert.equal(input.prompt,undefined)
    }while(Date.now()<deadline)
    assert.equal(input.role,role,'No automatic release for '+role)
    assert.ok(input.prompt.includes(instruction))
    const source=JSON.parse(input.prompt.split('\n').at(-1))
    assert.deepEqual(source.documents.map(d=>[d.title,d.lines.map(l=>l[1]).join('\n')]),docs.map(d=>[d.title,d.content]))
    await tab(role,'running').getByText('材料已放行').waitFor()
    return input
  }
  const reads={
    cards:await handoff('cards',workers.cards,{projectId:crypto.randomUUID()}),
    other:await handoff('other',workers.other,{cwd:f.root}),
    mechanics:await handoff('mechanics',workers.mechanics,{reasoningEffort:'low'})
  }
  assert.equal((await task(dispatch)).status,'waiting')
  assert.ok((await call({...dispatch,id:workers.cards.id,token:workers.cards.token})).isError)
  await Promise.all(Object.entries(reads).map(([role,args])=>released(role,args)))
  await oneSend()
  assert.equal(await frame.locator('.dd-team-nav button:enabled').count(),0)
  await shot('02-workers')
  await button('暂停').click()
  await button('继续识别').waitFor()
  for(const args of [...Object.values(reads),dispatch])assert.equal((await task(args)).status,'paused')
  await shot('03-paused')
  await button('继续识别').click()
  await button('暂停').waitFor()
  await oneSend()

  const results={}
  for(const [role,number] of [['other',0],['mechanics',1],['cards',2]]){
    const pending=await task(dispatch)
    assert.equal(pending.status,'waiting')
    assert.doesNotMatch(pending.instructions,/operation="handoff"/)
    const partial={documents:answer.documents.map(d=>d.number===number?d:{number:d.number,items:[]})}
    results[role]=partial
    const reply=await task({...reads[role],operation:'complete',output:partial})
    assert.equal(reply.status,'accepted')
    assert.equal(reply.links,undefined)
    await tab(role,'complete').waitFor()
  }
  await tab('audit','running').waitFor()
  assert.deepEqual((await f.call('review-state')).batches,[])
  const ready=await task(dispatch)
  assert.equal(ready.status,'ready')
  const {audit}=targets(ready.instructions,['audit'])
  const replay=await task(dispatch)
  assert.equal(replay.status,'sent')
  assert.ok(!JSON.stringify(replay).includes(audit.token))
  const readAudit=await handoff('audit',audit)
  const auditInput=await released('audit',readAudit)
  for(const result of Object.values(results))assert.ok(auditInput.prompt.includes(JSON.stringify(result)))
  await oneSend()
  await shot('04-audit')
  const receipt=await task({...readAudit,operation:'complete',output:answer})
  assert.equal(receipt.status,'accepted')
  assert.equal(receipt.links.length,docs.length)
  assert.equal(new Set(receipt.links).size,docs.length)
  assert.equal(receipt.finalReply,receipt.links.join('\n\n'))
  for(const [i,link] of receipt.links.entries()){
    const file=link.split('(<')[1].slice(0,-2)
    assert.equal(path.extname(file),'.txt')
    const txt=await readFile(file,'utf8')
    assert.ok(txt.includes(docs[i].title))
    if(i===0){assert.match(txt,/双印共鸣/);assert.doesNotMatch(txt,/潮声|晨钟/)}
    else{assert.match(txt,/潮声/);assert.match(txt,/晨钟/)}
    await writeFile(path.join(output,i?'content.txt':'mechanism.txt'),txt)
  }
  await frame.locator('fieldset.er:enabled').waitFor()
  await button('查看晨钟').click()
  await shot('05-review')
  await oneSend()
  const state=await f.call('review-state')
  assert.deepEqual(state.batches.map(b=>b.count),[3])
  assert.deepEqual(state.pending,[])
  assert.deepEqual((await f.call('project-record-read',{kind:'design',name:'workspace'})).value,workspace)

  // Switching to cached results and back must preserve the author's opt-out.
  await button('文档').first().click()
  await button('全选').first().click()
  await frame.getByLabel('识别模式',{exact:true}).selectOption('team')
  await frame.getByLabel('本次识别要求',{exact:true}).fill(instruction)
  await button('开始识别').click()
  const ignore=panel.getByRole('checkbox',{name:'忽略缓存'})
  const auto=panel.getByRole('checkbox',{name:'自动调度并放行材料'})
  await button('查看已有结果').waitFor()
  await ignore.check()
  await auto.check()
  await auto.uncheck()
  await ignore.uncheck()
  await button('查看已有结果').waitFor()
  await ignore.check()
  await auto.waitFor()
  assert.equal(await auto.isChecked(),false)
  await button('确认发送').click()
  await button('打开桌面新聊天').waitFor()
  assert.equal(await page.evaluate(()=>window.messages),1)
  assert.equal(await page.evaluate(()=>window.testLinks?.length??0),0)
  assert.equal(await button('核对无误，放行材料').count(),0)
  await button('停止等待').click()
  await button('开始识别').waitFor()

  // A host response cannot prove delivery. Never retry, open a link or switch modes.
  for(const [mode,result,notice,name] of [
    ['quick',{isError:true},/拒绝/,'06-rejected'],
    ['deep',{draft:true},/草稿/,'07-draft'],
    ['team',{sent:false},/未确认桌面/,'08-unknown']
  ]){
    await start(mode,result)
    await panel.getByText(notice).first().waitFor()
    if(result.isError)await button('继续识别').waitFor()
    await shot(name)
    await page.waitForResponse(r=>r.url().endsWith('/tool')&&r.request().postDataJSON()?.arguments?.action==='review-ai-read')
    await button('停止等待').click()
    await button('开始识别').waitFor()
    await oneSend()
  }
}
