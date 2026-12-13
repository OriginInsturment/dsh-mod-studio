import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import path from 'node:path'
export async function run({page,frame,nav,fixture,shot}){
 await page.setViewportSize({width:1868,height:990})
 const project=await fixture('empty')
 const all=frame.locator('.ms2-nav .nav-write-dot')
 const row=label=>frame.locator('.ms2-nav').getByRole('button',{name:label,exact:true})
 const dot=label=>row(label).locator('.nav-write-dot')
 const ready=()=>frame.locator('.cs-pending[data-state="empty"]').waitFor()
 await ready()
 assert.equal(await all.count(),0)
 const draft=(await project.call('state')).drafts
 draft.cards=[{uid:'first',className:'Scout',title:'前哨',cost:1,type:'Attack',rarity:'Common',enabled:true}]
 draft.relics=[{uid:'token',className:'Badge',title:'徽记',rarity:'Common',timing:'pickup',effect:'draw',value:1,enabled:true}]
 await project.call('save-drafts',{drafts:draft})
 await page.reload();await page.waitForFunction(()=>window.studioReady)
 await dot('卡牌').waitFor({timeout:4000})
 await dot('遗物').waitFor()
 assert.equal(await all.count(),2)
 await nav('cards')
 assert.equal(await row('卡牌').locator('.c').innerText(),'1')
 const check=async label=>assert.ok(await row(label).evaluate(el=>{
  const rect=n=>n.getBoundingClientRect()
  const a=rect(el),d=rect(el.querySelector('.nav-write-dot')),c=rect(el.querySelector('.c'))
  return d.top>=a.top&&d.top-a.top<7&&d.right<=a.right&&a.right-d.right<=8&&d.left>=c.right&&getComputedStyle(el.querySelector('.nav-write-dot')).pointerEvents==='none'
 }))
 await check('卡牌');await check('遗物')
 await shot('marked')
 await page.evaluate(()=>window.setStudioTheme('light'))
 await frame.locator('html[data-theme=light]').waitFor({state:'attached'})
 await check('卡牌')
 await shot('marked-light')
 await page.evaluate(()=>window.setStudioTheme('dark'))
 const preview=frame.locator('.wf-preview')
 const open=async()=>{
  await frame.locator('.ms2-headerActions').getByRole('button',{name:/预览并写入/}).click()
  await preview.locator('.wf-files button').first().waitFor()
 }
 await open();await preview.getByRole('button',{name:'取消',exact:true}).click()
 await frame.locator('.ct-library').waitFor()
 await dot('卡牌').waitFor()
 await dot('遗物').waitFor()
 await open()
 await preview.getByRole('button',{name:/确认写入/}).click()
 await preview.getByText('实际写入结果',{exact:true}).waitFor()
 await nav('overview')
 await all.first().waitFor({state:'detached'})
 const pending=frame.locator('.cs-pending:is([data-state="items"],[data-state="empty"])')
 await pending.waitFor()
 assert.equal(await pending.getByText('待写入文件',{exact:true}).count(),0)
 assert.equal(await all.count(),0)
 assert.match(await readFile(path.join(project.root,'Scripts/Cards/Scout.cs'),'utf8'),/class Scout/)
 await shot('written')
 const latest=(await project.call('state')).drafts
 latest.cards[0].title='仅改名称'
 await project.call('save-drafts',{drafts:latest})
 await page.reload();await page.waitForFunction(()=>window.studioReady)
 await dot('卡牌').waitFor()
 assert.equal(await all.count(),1)
 await nav('relics')
 await frame.getByRole('button',{name:'删除预设…',exact:true}).click()
 let release
 const gate=new Promise(resolve=>{release=resolve})
 const saving=request=>request.url().endsWith('/tool')&&request.postDataJSON()?.arguments?.action==='save-drafts'
 const delay=async route=>{
  if(saving(route.request()))await gate
  await route.fallback()
 }
 await page.route('**/tool',delay)
 try{
  await Promise.all([page.waitForRequest(saving),frame.getByRole('button',{name:'确认移除',exact:true}).click()])
  assert.equal(await dot('卡牌').count(),1,'saving another category must retain confirmed writes')
  assert.equal(await dot('遗物').count(),0,'unsaved removal is not a preview change yet')
 }finally{release();await page.unroute('**/tool',delay)}
 await dot('遗物').waitFor()
 assert.equal(await all.count(),2)
 await fixture('empty');await ready()
 assert.equal(await all.count(),0)
}
