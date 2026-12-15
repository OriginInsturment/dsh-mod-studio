import assert from 'node:assert/strict'
import {readFile,writeFile} from 'node:fs/promises'
import path from 'node:path'
import {docs,answer} from '../public-rule-fixture.mjs'
import {directChat} from './live-replay.mjs'

// Packaged host, temporary Demo project, captured links and simulated threads.
// Start all workers before completing any, including the group with zero items.
export async function run({frame,page,fixture,nav,shot,output}){
  const f=await fixture('empty')
  const workspace={version:1,items:[],docs}
  await f.call('project-design-save',{kind:'design',name:'workspace',value:workspace})
  await nav('design')
  const button=name=>frame.getByRole('button',{name,exact:true})
  const tab=role=>frame.locator('.dd-team-nav [data-role="'+role+'"]')
  const rail=frame.locator('.dd-settings-pane')
  const links=()=>page.evaluate(()=>window.testLinks?.length??0)
  const projectId=crypto.randomUUID(),requests=[]
  page.on('request',req=>{
    if(req.method()==='POST'&&req.url().endsWith('/tool'))requests.push(req.postDataJSON().arguments.action)
  })
  const count=action=>requests.filter(x=>x===action).length
  async function checkWidth(step){
    const {width,overflow}=await rail.evaluate(el=>{
      const nodes=[el,...el.querySelectorAll('.dd-ai-task,.dd-compact-actions,.dd-team-plan,.dd-team-nav,.dd-team-current,.impl-note,button')]
      const overflow=nodes.filter(e=>e.clientWidth&&e.scrollWidth>e.clientWidth+1)
        .map(e=>[e.className,e.clientWidth,e.scrollWidth])
      if(el.getBoundingClientRect().right>innerWidth+1)overflow.push(['viewport',innerWidth])
      return {width:el.getBoundingClientRect().width,overflow}
    })
    assert.deepEqual(overflow,[],step+' '+JSON.stringify(overflow))
    return width
  }
  await button('全选').first().click()
  await frame.getByLabel('模型',{exact:true}).selectOption('gpt-6.2-astra')
  await frame.getByLabel('推理强度',{exact:true}).selectOption('high')
  await frame.getByLabel('识别模式',{exact:true}).selectOption('team')
  const instruction='核对两份公开样例的全部独立条目和时机。'
  await frame.getByLabel('本次识别要求',{exact:true}).fill(instruction)
  await button('开始识别').click()
  const plan=frame.locator('.dd-team-plan')
  await plan.waitFor()
  assert.equal(await plan.locator('li').count(),4)
  assert.match(await plan.innerText(),/全文和识别要求/)
  assert.doesNotMatch(await plan.innerText(),/调度/)
  for(const doc of docs)assert.ok((await rail.innerText()).includes(doc.title))
  assert.equal(count('review-ai-start'),0)
  await checkWidth('confirm')
  // Target the 205 px fourth column at the lower end of its container query.
  const available=await frame.locator('.dd-page').evaluate(e=>{
    const s=getComputedStyle(e)
    return e.clientWidth-parseFloat(s.paddingLeft)-parseFloat(s.paddingRight)
  })
  await page.setViewportSize({width:Math.round(page.viewportSize().width-available+1130),height:1000})
  assert.ok(Math.abs(await checkWidth('narrow confirm')-205)<1)
  await button('确认发送').scrollIntoViewIfNeeded()
  await shot('01-plan')
  await button('确认发送').click()
  await button('停止等待').waitFor()
  await frame.locator('.dd-team-nav button:enabled').nth(2).waitFor()
  assert.ok(await tab('audit').isDisabled())
  assert.equal(await links(),0)
  const task=async args=>{
    const r=await f.client.callTool({name:'creation_studio_ai_task',arguments:args})
    assert.ok(!r.isError,r.content[0].text)
    return JSON.parse(r.content[0].text)
  }
  const ids=new Set()
  const labels={mechanics:'机制与状态',cards:'卡牌与遗物',other:'事件与其他',audit:'统一复核'}
  async function handoff(role){
    await tab(role).click()
    const current=frame.locator('.dd-team-current[data-role="'+role+'"]')
    await current.waitFor()
    assert.equal(await tab(role).getAttribute('aria-pressed'),'true')
    assert.equal(await links(),ids.size)
    await button('打开桌面新聊天').waitFor()
    assert.equal(await current.getByLabel('备用任务聊天标题').count(),0)
    if(role==='cards'){
      await button('打开桌面新聊天').scrollIntoViewIfNeeded()
      await shot('01-direct-worker')
    }
    await button('打开桌面新聊天').click()
    await page.waitForFunction(n=>window.testLinks?.length>n,ids.size)
    const url=new URL(await page.evaluate(()=>window.testLinks.at(-1)))
    const args=directChat(url,f.root,{role:labels[role],projectId,privateText:[instruction,'双印共鸣','潮声','晨钟']})
    await checkWidth('manual '+role)
    assert.ok(!ids.has(args.id))
    ids.add(args.id)
    const {message,nextRead}=await task(args)
    assert.equal(message.threadId,args.observed.threadId)
    assert.ok(nextRead.token&&nextRead.token!==args.token)
    const release=button('核对无误，放行材料')
    assert.equal(await release.count(),0)
    const waiting=await task(nextRead)
    assert.equal(waiting.status,'waiting')
    assert.equal(waiting.prompt,undefined)
    await release.waitFor()
    assert.equal(await button('打开桌面新聊天').count(),0)
    assert.equal(await button('手动打开新聊天').count(),0)
    assert.ok((await current.innerText()).includes(args.id.slice(0,8)))
    await checkWidth('release '+role)
    if(role==='mechanics'||role==='audit'){
      await release.scrollIntoViewIfNeeded()
      await shot(role==='audit'?'04-audit':'02-workers')
    }
    await release.click()
    await release.waitFor({state:'detached'})
    const input=await task(nextRead)
    assert.equal(input.role,role)
    assert.ok(input.prompt.includes(instruction))
    const data=JSON.parse(input.prompt.split('\n').at(-1))
    assert.deepEqual(data.documents.map(d=>[d.title,d.lines.map(x=>x[1]).join('\n')]),docs.map(d=>[d.title,d.content]))
    return {nextRead,input}
  }
  const workers={}
  for(const role of ['cards','mechanics','other'])workers[role]=await handoff(role)
  await button('暂停').click()
  await button('继续识别').waitFor()
  assert.equal(await frame.locator('.dd-team-nav button:enabled').count(),0)
  assert.equal(await frame.locator('.dd-team-current').count(),0)
  for(const {nextRead} of Object.values(workers))assert.equal((await task(nextRead)).status,'paused')
  await checkWidth('paused')
  await shot('03-paused')
  await button('继续识别').click()
  await frame.locator('.dd-team-nav button:enabled').nth(2).waitFor()
  assert.equal(await links(),3)
  const results={}
  for(const [role,number] of [['mechanics',1],['other',0],['cards',2]]){
    const {nextRead,input}=workers[role]
    assert.equal((await task(nextRead)).prompt,input.prompt)
    assert.ok(await tab('audit').isDisabled())
    const output={documents:answer.documents.map(d=>d.number===number?d:{number:d.number,items:[]})}
    results[role]=output
    const reply=await task({...nextRead,operation:'complete',output})
    assert.equal(reply.status,'accepted')
    assert.equal(reply.links,undefined)
    await frame.locator('.dd-team-nav [data-role="'+role+'"][data-status=complete]').waitFor()
  }
  assert.deepEqual((await f.call('review-state')).batches,[])
  const {nextRead,input}=await handoff('audit')
  for(const result of Object.values(results))assert.ok(input.prompt.includes(JSON.stringify(result)))
  const reply=await task({...nextRead,operation:'complete',output:answer})
  assert.equal(reply.status,'accepted')
  assert.equal(new Set(reply.links).size,2)
  assert.equal(reply.finalReply,reply.links.join('\n\n'))
  for(const [i,link] of reply.links.entries()){
    const txt=await readFile(link.split('(<')[1].slice(0,-2),'utf8')
    assert.ok(txt.includes(docs[i].title))
    if(i===0){assert.match(txt,/双印共鸣/);assert.doesNotMatch(txt,/潮声|晨钟/)}
    else{assert.match(txt,/潮声/);assert.match(txt,/晨钟/)}
    await writeFile(path.join(output,i?'content.txt':'mechanism.txt'),txt)
  }
  await frame.locator('fieldset.er:enabled').waitFor()
  await button('查看晨钟').click()
  await shot('05-review')
  assert.equal(await links(),4)
  assert.equal(await page.evaluate(()=>window.messages??0),0)
  assert.equal(count('review-ai-start'),1)
  assert.equal(count('review-ai-pause'),1)
  assert.equal(count('review-ai-resume'),1)
  assert.equal(count('desktop-ai-release'),4)
  const state=await f.call('review-state')
  assert.deepEqual(state.batches.map(b=>b.count),[3])
  assert.deepEqual(state.pending,[])
  assert.deepEqual((await f.call('project-record-read',{kind:'design',name:'workspace'})).value,workspace)
}
