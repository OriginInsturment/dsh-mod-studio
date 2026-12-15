import assert from 'node:assert/strict'
import {readdir,readFile,writeFile} from 'node:fs/promises'
import path from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {designDigest} from '../../src/shell/design-model.mjs'
import {docs,answer,extraction,firstStage} from '../public-rule-fixture.mjs'
import {directChat} from './live-replay.mjs'

const cli={model:'gpt-5.4',effort:'medium'}
const chat={model:'gpt-6.2-astra',effort:'high'}
const modId='Demo',workspace={version:1,items:[],docs},docIds=docs.map(d=>d.id)

// Reopen an actual saved CLI interruption, with no requests to a live account.
async function previousJob(f){
  await f.call('project-design-save',{kind:'design',name:'workspace',value:workspace})
  await f.call('desktop-ai-settings-save',{modId,cli:true,settings:cli})
  const opts={modId,docIds,designDigest:await designDigest(workspace,docIds),mode:'deep',
    transport:'cli',combine:false,force:false,settings:{...cli,instruction:''}}
  const {planId}=await f.call('review-ai-plan',opts)
  const {jobId}=await f.call('review-ai-start',{...opts,planId,confirm:true})
  for(let i=0;i<200;i++){
    const job=await f.call('review-ai-read',{modId,jobId})
    if(job.status==='error'){
      assert.equal(job.resumable,true)
      assert.match(job.message,/额度/)
      return jobId
    }
    await delay(25)
  }
  assert.fail('CLI interruption was not saved')
}

export async function run({frame,page,fixture,nav,shot,output}){
  const f=await fixture('empty')
  const previous=await previousJob(f)
  const actions=[]
  let popup=false
  page.on('popup',()=>{popup=true})
  page.on('request',r=>{
    if(r.method()==='POST'&&r.url().endsWith('/tool'))actions.push(r.postDataJSON().arguments)
  })
  const calls=action=>actions.filter(a=>a.action===action).map(a=>a.payload)
  const rail=frame.locator('.dd-settings-pane')
  const button=name=>rail.getByRole('button',{name,exact:true})
  const select=name=>rail.getByLabel(name,{exact:true})
  const active=transport=>rail.locator('.dd-recognition-transport [data-transport='+transport+'][aria-pressed=true]').waitFor()
  async function checkSettings(settings){
    await select('模型').locator('option:checked[value="'+settings.model+'"]').waitFor({state:'attached'})
    await select('推理强度').locator('option:checked[value="'+settings.effort+'"]').waitFor({state:'attached'})
  }
  async function checkManual(links){
    assert.equal(popup,false)
    assert.deepEqual(await page.evaluate(()=>[window.messages??0,window.testLinks?.length??0]),[0,links])
    assert.equal(calls('review-ai-resume').length,0)
    assert.doesNotMatch(await rail.innerText(),/自动调度|调度草稿|实验|下载|本地路径/i)
  }

  await nav('design')
  await active('cli')
  await rail.locator('.dd-cli-usage').filter({hasText:/已达上限.*重置/}).waitFor()
  await button('从断点继续').waitFor()
  assert.ok(await button('从断点继续').isDisabled())
  await checkSettings(cli)
  await checkManual(0)
  await shot('01-cli-exhausted')
  await button('聊天识别').click()
  await active('chat')
  await select('模型').selectOption(chat.model)
  await select('推理强度').selectOption(chat.effort)
  await button('后台 CLI').click()
  await active('cli')
  await button('从断点继续').waitFor()
  await checkSettings(cli)
  await button('重新选择').click()
  await frame.getByRole('button',{name:'全选',exact:true}).first().click()
  await button('核对缓存').click()
  await button('确认发送').waitFor()
  assert.ok(await button('确认发送').isDisabled())
  assert.equal(calls('review-ai-start').length,0)
  await checkManual(0)
  await shot('01b-cli-blocked')
  await button('聊天识别').click()
  await active('chat')
  assert.equal(await button('确认发送').count(),0)
  await checkSettings(chat)
  assert.equal(await select('模型').locator('option[value="gpt-5.4"]').count(),0)
  assert.deepEqual((await f.call('desktop-ai-settings-read',{modId,cli:true})).settings,cli)
  assert.deepEqual((await f.call('desktop-ai-settings-read',{modId})).settings,chat)
  await select('识别模式').selectOption('deep')
  await button('开始识别').click()
  await button('确认发送').waitFor()
  const confirmation=await rail.locator('.dd-ai-task').innerText()
  assert.match(confirmation,/本次发送 2 份/)
  assert.match(confirmation,/替换上次 CLI 断点/)
  assert.match(confirmation,/GPT-6.2 Astra · High/)
  assert.match(confirmation,/1 个任务聊天/)
  assert.equal(calls('review-ai-start').length,0)
  assert.equal(calls('desktop-ai-next').length,0)
  assert.equal((await f.call('review-ai-read',{modId})).jobId,previous)
  await checkManual(0)
  await shot('02-chat-confirm')
  await button('确认发送').evaluate(b=>{b.click();b.click()})
  await button('打开桌面新聊天').waitFor()
  await checkManual(0)
  assert.ok(await button('后台 CLI').isDisabled())
  assert.equal(calls('desktop-ai-opened').length,0)
  assert.equal(calls('review-ai-start').length,1)
  const [start]=calls('review-ai-start')
  assert.equal(start.transport,'chat')
  assert.equal(start.mode,'deep')
  assert.deepEqual(start.docIds,docIds)
  assert.equal(start.desktop,true)
  assert.equal(start.automatic,undefined)
  assert.deepEqual(start.settings,{...chat,instruction:''})
  await button('打开桌面新聊天').scrollIntoViewIfNeeded()
  await shot('03-manual-chat')
  await button('打开桌面新聊天').click()
  await page.waitForFunction(()=>window.testLinks?.length)
  // AppBridge captures the link in memory only. Never save or print the draft.
  const url=new URL(await page.evaluate(()=>window.testLinks[0]))
  const handoff=directChat(url,f.root,{privateText:['双印共鸣','潮声','晨钟']})
  const task=async args=>{
    const result=await f.client.callTool({name:'creation_studio_ai_task',arguments:args})
    assert.ok(!result.isError,'Chat fixture failed at '+args.operation)
    return JSON.parse(result.content[0].text)
  }
  // Replay the first-turn title race in the isolated desktop host.
  handoff.observed.detail.title=null
  const {message,nextRead}=await task(handoff)
  assert.equal(message.threadId,handoff.observed.threadId)
  assert.ok(nextRead.token&&nextRead.token!==handoff.token)
  const waiting=await task(nextRead)
  assert.equal(waiting.status,'waiting')
  assert.equal(waiting.prompt,undefined)
  await button('核对无误，放行材料').scrollIntoViewIfNeeded()
  assert.equal(calls('desktop-ai-release').length,0)
  await checkManual(1)
  await shot('04-release')
  await button('核对无误，放行材料').click()
  await button('核对无误，放行材料').waitFor({state:'detached'})
  let result
  // Enrich the public fixture in memory only. Exercise the real schema,
  // transport and review panel without changing the original replay.
  const mock=value=>{
    const enriched=structuredClone(value)
    for(const group of enriched.documents)for(const item of group.items)
      item.insights=item.name==='晨钟'?[
        {kind:'rule',text:'战斗开始与回合开始分别结算。',lines:[9,10],origin:'explicit',target:''},
        {kind:'formula',text:'格挡总量 = 3 × 触发次数',lines:[9],origin:'inferred',target:''},
        {kind:'question',text:'额外回合开始是否触发？',lines:[10],origin:'inferred',target:''}
      ]:[]
    return enriched
  }
  for(const [stage,content] of [['understand',{...firstStage,themes:[]}],['extract',mock(extraction)],['audit',mock(answer)]]){
    const step=await task(nextRead)
    assert.equal(step.stage,stage)
    result=await task({...nextRead,operation:'complete',stage,output:content})
    assert.equal(result.status,stage==='audit'?'accepted':'continue')
  }
  assert.equal(result.links.length,docs.length)
  assert.equal(result.finalReply,result.links.join('\n\n'))
  await button('查看复核结果').waitFor()
  await checkManual(1)
  assert.equal(calls('desktop-ai-opened').length,1)
  assert.equal(calls('desktop-ai-release').length,1)
  const job=await f.call('review-ai-read',{modId})
  assert.equal(job.status,'ready')
  assert.equal(job.panelOnly,true)
  assert.equal(job.count,3)
  assert.equal(job.receipt.files.length,docs.length)
  for(const file of job.receipt.files)assert.ok((await readFile(file.path,'utf8')).includes(docs.find(d=>d.id===file.docId).title))
  await shot('05-ready')
  await button('查看复核结果').click()
  await frame.locator('fieldset.er:enabled').waitFor()
  await frame.getByRole('button',{name:'查看晨钟',exact:true}).click()
  await frame.getByText('战斗开始与回合开始分别结算。',{exact:true}).waitFor()
  await frame.getByText('算术试算',{exact:true}).click()
  await frame.getByLabel('触发次数',{exact:true}).fill('4')
  await frame.getByText('3 × 触发次数 = 12',{exact:true}).waitFor()
  await shot('06-review')
  assert.deepEqual((await f.call('project-record-read',{kind:'design',name:'workspace'})).value,workspace)
  const footer=frame.locator('.er-footer')
  await footer.getByText('直接保存 1 项',{exact:true}).waitFor()
  await footer.getByRole('button',{name:'确认写入内容页'}).click()
  await frame.getByRole('button',{name:'继续复核'}).waitFor()
  const saved=await f.call('review-state')
  assert.deepEqual(saved.pending.map(i=>i.name),['晨钟'])
  assert.equal(saved.history[0].results.find(i=>i.name==='潮声')?.action,'create')
  assert.equal((await f.call('state')).drafts.cards.filter(c=>c.title==='潮声').length,1)
  assert.equal(calls('review-apply').length,1)
  assert.equal(calls('review-complete').length,0)
  await shot('07-direct-save')
  // Repeat a fresh task in the existing synthetic thread. Keep all task
  // parameters inside the isolated browser, not in artifacts or logs.
  await frame.getByRole('button',{name:'文档',exact:true}).click()
  await active('chat')
  await frame.getByRole('button',{name:'全选',exact:true}).first().click()
  await button('开始识别').click()
  await rail.getByLabel('忽略缓存').check()
  await rail.getByText(/复用「识别区」/).waitFor()
  const replacement=rail.getByLabel(/原聊天忙碌或不可用/)
  await replacement.check()
  await rail.getByLabel('忽略缓存').uncheck()
  await replacement.waitFor({state:'detached'})
  await rail.getByLabel('忽略缓存').check()
  await replacement.waitFor()
  assert.equal(await replacement.isChecked(),true)
  await replacement.uncheck()
  await shot('08-confirm-repeat')
  await button('确认发送').click()
  const reuse=button('复制指令并打开原聊天')
  await reuse.waitFor()
  assert.equal(await button('打开桌面新聊天').count(),0)
  await reuse.evaluate(el=>{
    const w=el.ownerDocument.defaultView
    Object.defineProperty(w.navigator,'clipboard',{configurable:true,value:{writeText:async s=>{w.testRepeat=s}}})
  })
  await reuse.click()
  await page.waitForFunction(()=>window.testLinks?.length===2)
  const link=await page.evaluate(()=>window.testLinks[1])
  assert.equal(link,'codex://threads/'+handoff.observed.threadId)
  const cmd=await rail.evaluate(el=>el.ownerDocument.defaultView.testRepeat)
  assert.ok(cmd&&!cmd.includes('晨钟')&&!cmd.includes('双印共鸣'))
  const ids=/id=([\w-]+),token=([\w-]+)/.exec(cmd)
  assert.ok(ids&&ids[1]!==handoff.id&&ids[2]!==handoff.token)
  const repeated=await task({...handoff,id:ids[1],token:ids[2]})
  assert.equal(repeated.message.threadId,handoff.observed.threadId)
  assert.ok(repeated.nextRead.token!==nextRead.token)
  const closed=await task(repeated.nextRead)
  assert.equal(closed.status,'waiting')
  assert.equal(closed.prompt,undefined)
  await button('核对无误，放行材料').waitFor()
  assert.equal(calls('desktop-ai-release').length,1)
  await shot('09-repeat-gated')
  await button('核对无误，放行材料').click()
  await button('核对无误，放行材料').waitFor({state:'detached'})
  for(const [stage,content] of [['understand',{...firstStage,themes:[]}],['extract',mock(extraction)],['audit',mock(answer)]]){
    assert.equal((await task(repeated.nextRead)).stage,stage)
    await task({...repeated.nextRead,operation:'complete',stage,output:content})
  }
  await button('查看复核结果').waitFor()
  assert.equal(calls('desktop-ai-release').length,2)
  assert.equal((await f.call('review-ai-read',{modId})).status,'ready')
  await checkManual(2)
  assert.equal((await readdir(f.data,{recursive:true})).filter(name=>/\.txt$/i.test(name)).length,docs.length*2)
  const stages=(await readFile(path.join(f.data,'cli-stages.log'),'utf8')).trim().split('\n')
  assert.deepEqual(stages,['login','exhausted'])
  await writeFile(path.join(output,'trace.json'),JSON.stringify({cli:stages,starts:calls('review-ai-start').length,
    opened:calls('desktop-ai-opened').length,releases:calls('desktop-ai-release').length,items:job.count,finalReply:result.finalReply,
    simulatedThreadCount:1,repeatVerified:true},null,2))
}
