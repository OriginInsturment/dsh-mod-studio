import assert from 'node:assert/strict'
import {writeFile} from 'node:fs/promises'
import path from 'node:path'

const breeze=`角色：云游者
初始生命 72，初始金币 99。
靠积攒风息打出连招。前期先稳定过牌，后期再考虑爆发。

机制：风息
每打出一张技能牌，获得 1 层风息。回合结束时保留一半，向下取整。

卡牌
穿林　1 费　攻击
造成 7 点伤害。若本回合打出过技能牌，再获得 1 层风息。

听雨　1 费　技能
获得 6 点格挡。若有至少 3 层风息，抽一张牌。

借风　0 费　技能
失去 2 层风息，获得 1 点能量。稀有度还没定。

雾隐　1 费　技能
获得等同于风息层数的格挡。先试试看要不要加关键词。

踏云　2 费　攻击
造成 14 点伤害。每有 1 层风息，额外造成 2 点伤害。

初始遗物：引风铃
每回合开始时，若没有风息，获得 1 层风息。`
const dusk=`卡牌
归舟　1 费　技能
获得 8 点格挡。

点灯　0 费　技能
抽 1 张牌。`

export async function run({frame,page,nav,shot,fixture}){
  const project=await fixture('design',true)
  const docs=[{id:'breeze',title:'晴岚',content:breeze},{id:'dusk',title:'暮色',content:dusk}]
    .map(doc=>({...doc,category:'设计',status:'草稿'}))
  await project.call('project-design-save',{kind:'design',name:'workspace',value:{version:1,docs,items:[]}})
  await page.setViewportSize({width:1920,height:1080})
  const open=async()=>{
    await page.reload()
    await page.waitForFunction(()=>window.studioReady)
    await nav('design')
  }
  const button=name=>frame.getByRole('button',{name,exact:true})
  const row=title=>frame.locator('.dd-doc-name').filter({hasText:title})
  const result=frame.locator('.dd-result-pane')
  const settings=frame.locator('.dd-settings-pane')
  const issues=result.locator('.dd-issues-tab')
  const links=result.locator('.dd-issue-link')
  const review=result.getByRole('button',{name:'查看复核结果',exact:true})
  const body=frame.locator('.dd-text')
  async function choose({title,content}){
    await row(title).click()
    await result.locator('.dd-result-title').filter({hasText:title}).waitFor()
    assert.equal(await body.inputValue(),content)
  }
  async function recognize(doc){
    await choose(doc)
    await button('仅当前').click()
    await button('开始识别').click()
    await settings.getByText(/本次发送 1 份/).waitFor()
    await button('确认发送').click()
  }
  await open()
  await recognize(docs[0])
  await row('晴岚').locator('[data-status="partial"]').waitFor()
  if(await button('重新选择').isVisible())await button('重新选择').click()
  await recognize(docs[1])
  await settings.getByText(/识别中/).first().waitFor()
  await choose(docs[0])
  await settings.getByText('《暮色》',{exact:true}).waitFor()
  await result.getByText('穿林',{exact:true}).waitFor()
  await review.waitFor()
  assert.ok(await review.isEnabled())
  assert.match(await result.textContent(),/可复核\s*6/)
  assert.match(await issues.textContent(),/未通过.*2/)
  assert.doesNotMatch(await result.innerText(),/归舟|点灯/)
  await shot('01-overview')
  await issues.click()
  await links.first().waitFor()
  assert.equal(await links.count(),2)
  const rarity=links.filter({hasText:'借风'}),keyword=links.filter({hasText:'雾隐'})
  assert.match(await rarity.innerText(),/稀有度/)
  assert.match(await keyword.innerText(),/关键词/)
  await shot('02-issues')
  for(const [link,name] of [[rarity,'借风'],[keyword,'雾隐']]){
    await link.click()
    await body.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))))
    assert.ok((await body.evaluate(e=>e.value.slice(e.selectionStart,e.selectionEnd))).includes(name))
  }
  assert.deepEqual((await project.call('review-ai-read')).currentTitles,['暮色'])
  await writeFile(path.join(project.data,'dusk.ready'),'')
  await row('暮色').locator('[data-status="ready"]').waitFor()
  assert.equal(await body.inputValue(),breeze,'background completion must not switch the document')
  const state=await project.call('review-state')
  assert.deepEqual(state.pending,[])
  const expected=[['云游者','风息','穿林','听雨','踏云','引风铃'],['归舟','点灯']]
  for(const [i,doc] of docs.entries()){
    const outline=state.outlines.find(o=>o.docIds.includes(doc.id))
    assert.deepEqual(outline.items.map(x=>x.name),expected[i])
  }
  await choose(docs[1])
  await result.getByText('归舟',{exact:true}).waitFor()
  assert.doesNotMatch(await result.innerText(),/穿林|借风|雾隐/)
  await open()
  for(const [i,doc] of docs.entries()){
    await choose(doc)
    await review.waitFor()
    if(i===0){
      if(!await keyword.isVisible())await issues.click()
      await keyword.waitFor()
      assert.match(await rarity.innerText(),/稀有度/)
    }
    await review.click()
    await frame.getByLabel('勾选'+expected[i][0],{exact:true}).waitFor()
    const outline=state.outlines.find(o=>o.docIds.includes(doc.id))
    assert.equal(await frame.getByLabel('提取批次',{exact:true}).inputValue(),outline.reviewId||outline.id)
    for(const name of expected[1-i])assert.equal(await frame.getByLabel('勾选'+name,{exact:true}).count(),0)
    await button('文档').click()
  }
  assert.equal(await page.evaluate(()=>window.messages||0),0)
}
