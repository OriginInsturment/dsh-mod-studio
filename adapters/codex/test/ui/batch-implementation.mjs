import assert from 'node:assert/strict'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import path from 'node:path'
import {createLocalData} from '../../src/local-data.mjs'
import {applyGroup} from '../../src/proposal-transaction.mjs'
import {proposalDigest} from '../../src/proposal-workspace.mjs'
import {withWorkspaceLock} from '../../src/review-store.mjs'

// The bridge captures links. All handoff observations and proposal edits
// below belong to a temporary fixture, never to an actual desktop chat.
export async function run({page,frame,nav,fixture,shot}){
  const f=await fixture('empty')
  const docs=[],items=[],original=new Map(),edits=new Map()
  await mkdir(path.join(f.root,'Scripts'),{recursive:true})
  async function add(id,kind,name,body,methods,change){
    const content=name+'\n'+body,file='Scripts/'+id+'.cs'
    docs.push({id,title:name,category:'设计',content})
    items.push({id,kind,name,docId:id,line:1,excerpt:content,files:[file]})
    const text='namespace Demo;\npublic class '+id+'\n{\n    '+methods+'\n}\n'
    original.set(file,text)
    edits.set(file,{before:methods,after:change})
    await writeFile(path.join(f.root,file),text)
  }
  await add('Tide','mechanism','潮汐','回合结束时，清空计数。',
    'public int EndTurn(int count) => count;','public int EndTurn(int count) => 0;')
  await add('Wave','powers','波纹','战斗开始时，触发【潮汐】。',
    'public int Start(int count) => count;','public int Start(int count) => count + 1;')
  await add('Lamp','cards','雾灯','打出时，获得5点格挡，然后触发【潮汐】。',
    'public int Guard => 5;','public int Guard => 5;\n    public int Play(int count) => count + 1;')
  await add('Bell','relics','晨钟','战斗开始时，触发【潮汐】。\n回合开始时，抽1张牌。',
    'public int Start(int count) => count;','public int Start(int count) => count + 1;\n    public int Draw() => 1;')
  const value={version:1,docs,items}
  await f.call('project-design-save',{kind:'design',name:'workspace',value})
  const button=name=>frame.getByRole('button',{name,exact:true})
  const panel=frame.locator('.batch-panel')
  const click=name=>panel.getByRole('button',{name,exact:true}).click()
  const select=(label,v)=>panel.locator('select[aria-label="'+label+'"]').selectOption(v)
  const unchanged=async()=>{
    for(const [file,text] of original)assert.equal(await readFile(path.join(f.root,file),'utf8'),text)
    assert.deepEqual((await f.call('project-record-read',{kind:'design',name:'workspace'})).value,value)
  }
  await nav('code')
  await button('机制复核').click()
  const choices=frame.locator('.rw-choice input[type=checkbox]')
  await choices.nth(4).waitFor()
  assert.equal(await choices.count(),5)
  for(const choice of await choices.all())await choice.check()
  await button('核对所选 · 5').click()
  await button('确认保存 5 条').click()
  await frame.getByText(/已保存 5 项决定/).waitFor()
  await frame.locator('.rw-choice').filter({hasText:'潮汐'}).first().locator('input').check()
  await frame.locator('.rw-choice').filter({hasText:'雾灯'}).first().locator('input').check()
  await frame.locator('.rw-choice').filter({hasText:'潮汐'}).first().locator('button').first().click()
  await button('AI 实现计划').click()
  for(const [scope,count,phases] of [['single',1,1],['checked',2,2],['all',4,2]]){
    for(const [policy,stages] of [['item',count],['phase',phases],['final',1]]){
      await select('实现范围',scope)
      await select('审阅频率',policy)
      await click('核对发送范围')
      await panel.getByRole('button',{name:'确认发送',exact:true}).waitFor()
      assert.equal(await panel.locator('.impl-content > .batch-section').count(),stages,scope+' '+policy)
      assert.equal(await panel.locator('.batch-section summary').filter({hasText:'已有实现 · '}).count(),count)
      await click('返回修改')
    }
  }
  await select('实现范围','all')
  await select('审阅频率','final')
  await select('模型','gpt-6.2-astra')
  await select('推理强度','high')
  for(const field of await panel.locator('.ds-setting').all()){
    const label=await field.locator('span').boundingBox()
    const control=await field.locator('select').boundingBox()
    assert.ok(label.height<26&&control.width>180&&control.height>30)
  }
  await panel.locator('textarea[aria-label="实现要求"]').fill('保留雾灯原有格挡数值。')
  await shot('scope')
  await click('核对发送范围')
  await panel.getByRole('button',{name:'确认发送',exact:true}).waitFor()
  const summaries=panel.locator('.batch-section summary').filter({hasText:'已有实现 · '})
  const order=(await summaries.allTextContents()).map(s=>s.split('已有实现 · ').at(-1))
  assert.deepEqual(order.toSorted(),[...original.keys()].sort())
  assert.equal(order[0],'Scripts/Tide.cs')
  const preview=await panel.textContent()
  for(const text of [...original.values(),'保留雾灯原有格挡数值。','回合开始时','战斗开始时'])assert.ok(preview.includes(text))
  assert.equal(await page.evaluate(()=>window.testLinks?.length??0),0)
  await summaries.first().click()
  await shot('materials')
  await unchanged()
  async function send(index){
  await click('确认发送')
  await page.waitForFunction(i=>window.testLinks?.length>i,index)
  const url=new URL(await page.evaluate(i=>window.testLinks[i],index))
  const cwd=url.searchParams.get('path')
  assert.equal(path.basename(cwd),'实现区')
  await panel.getByText('调度未创建任务聊天？',{exact:true}).click()
  const title=await panel.getByLabel('备用任务聊天标题').inputValue()
  await click('已有空白任务聊天，查看交接文本')
  const draft=await panel.getByLabel('备用任务交接文本').inputValue()
  const id=draft.match(/id=([\w-]+)/)[1],token=draft.match(/token=([\w-]+)/)[1]
  const threadId=crypto.randomUUID()
  const detail={id:threadId,hostId:'local',cwd,title,model:'gpt-6.2-astra',reasoningEffort:'high'}
  const observed={threadId,detail,listed:{...detail,projectId:crypto.randomUUID()}}
  async function task(args){
    const r=await f.client.callTool({name:'creation_studio_ai_task',arguments:args})
    assert.ok(!r.isError,r.content[0].text)
    return JSON.parse(r.content[0].text)
  }
  const {nextRead}=await task({operation:'handoff',id,token,observed})
  assert.equal((await task(nextRead)).status,'waiting')
  await click('核对无误，放行材料')
  await panel.getByRole('button',{name:'核对无误，放行材料'}).waitFor({state:'detached'})
  const {prompt}=await task(nextRead)
  for(const text of ['保留雾灯原有格挡数值。','class Tide','class Lamp','class Wave','class Bell'])assert.ok(prompt.includes(text))
  const files=order.map((file,i)=>({number:i+1,replacements:[edits.get(file)],explanation:'模拟实现 '+file,notes:[]}))
  assert.equal((await task({...nextRead,operation:'complete',output:{files}})).status,'accepted')
  await panel.locator('.impl-lines').nth(3).waitFor({timeout:60000})
  }
  await send(0)
  for(const file of order){
    const row=panel.locator('.batch-section:has(> .impl-summary)').filter({hasText:file})
    assert.match(await row.locator('.impl-line.add').first().innerText(),/public int/)
    await row.getByRole('button',{name:'写入后',exact:true}).click()
    assert.equal(await row.locator('.impl-code').textContent(),original.get(file).replace(edits.get(file).before,edits.get(file).after))
    await row.getByRole('button',{name:'完整差异',exact:true}).click()
  }
  await panel.locator('.impl-content').evaluate(el=>el.scrollTop=0)
  await panel.getByText(/仅预览 · 隔离编译通过/).waitFor()
  assert.equal(await panel.locator('.batch-coverage tbody tr').count(),4)
  await click('查看联动 · 雾灯')
  await panel.getByText(/本项行为依据/).waitFor()
  assert.match(await panel.textContent(),/打出时，获得5点格挡/)
  await shot('linked')
  await click('全部文件')
  await shot('diff')
  await click('关闭')
  await button('AI 实现计划').click()
  await panel.locator('.impl-lines').nth(3).waitFor()
  await unchanged()
  assert.equal(await page.evaluate(()=>window.testLinks.length),1)
  await click('核对整组写入')
  await panel.getByText(/正式写入 · .*4 个文件/).waitFor()
  await shot('confirm')
  await unchanged()
  await click('确认写入整组')
  await panel.getByText(/已写入整组/).waitFor()
  for(const [file,text] of original)assert.equal(await readFile(path.join(f.root,file),'utf8'),text.replace(edits.get(file).before,edits.get(file).after))
  await click('写入历史')
  await click('核对撤销')
  const concurrent=path.join(f.root,order[0])
  const saved=await readFile(concurrent,'utf8')
  await writeFile(concurrent,saved+'// external\n')
  await click('确认撤销整组')
  await panel.getByText(/实现组文件已变化/).waitFor()
  assert.equal(await readFile(concurrent,'utf8'),saved+'// external\n')
  await writeFile(concurrent,saved)
  await click('写入历史')
  await click('核对撤销')
  await shot('undo')
  await click('确认撤销整组')
  await panel.getByText(/已撤销整组/).waitFor()
  await unchanged()
  assert.equal(await page.evaluate(()=>window.testLinks.length),1)
  // Real second approval, with a new task and a fresh receipt.
  await click('关闭')
  await button('AI 实现计划').click()
  await select('实现范围','all')
  await select('审阅频率','final')
  await select('模型','gpt-6.2-astra')
  await select('推理强度','high')
  await panel.locator('textarea[aria-label="实现要求"]').fill('保留雾灯原有格挡数值。')
  await click('核对发送范围')
  await send(1)
  await click('核对整组写入')
  await unchanged()
  await click('确认写入整组')
  await panel.getByText(/已写入整组/).waitFor()
  await click('写入历史')
  await click('核对撤销')
  await click('确认撤销整组')
  await panel.getByText(/已撤销整组/).waitFor()
  await unchanged()

  // Seed a failed recovery through the transaction module in this isolated
  // fixture. No test-only action or special mode exists on the packaged host.
  const identity={root:f.root,modId:'Demo'}
  const scope={...identity,groupId:crypto.randomUUID(),approvedFiles:order,presetRevisions:{},revision:'fixture'}
  const proposal={scope,groupId:scope.groupId,presetRevisions:{},compileStatus:'passed',diagnostics:[],
    changes:order.map(file=>({file,before:original.get(file),after:original.get(file)+'// partial\n',ruleIds:[]}))}
  proposal.digest=proposalDigest(proposal)
  const store=createLocalData(f.data,async()=>{}).implementationGroups
  const failed=await withWorkspaceLock(f.root,()=>applyGroup(proposal,{confirm:true,digest:proposal.digest,groupId:scope.groupId},
    {store,verify:async()=>{},consume(){},checkpoint:async i=>{
      if(i!==1)return
      await writeFile(concurrent,'// author\n')
      throw Error('interrupted')
    }}))
  assert.equal(failed.status,'recovery-required')
  await click('写入历史')
  await click('核对恢复')
  await panel.getByText(/恢复受阻/).waitFor()
  await shot('recover')
  await click('确认恢复整组')
  await panel.getByText(/需要恢复 · /).waitFor()
  assert.equal(await readFile(concurrent,'utf8'),'// author\n')
  await writeFile(concurrent,original.get(order[0]))
  await click('写入历史')
  await click('核对恢复')
  await click('确认恢复整组')
  await panel.getByText(/已恢复 · /).waitFor()
  await unchanged()
  assert.equal(await page.evaluate(()=>window.testLinks.length),2)
}
