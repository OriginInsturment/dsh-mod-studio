import assert from 'node:assert/strict'
export async function run({page,frame,nav,fixture,shot}){
 await fixture('code')
 for(const [width,height] of [[1440,1000],[2508,1302],[1440,600],[440,620],[1868,990],[1920,1080]]){
  await page.setViewportSize({width,height})
  await nav('source')
  await frame.locator('.ms2-sourceSplit').waitFor()
  await shot('src-'+width+'x'+height)
  const q=frame.getByPlaceholder('搜索类名、信号、资源…')
  await q.fill('DemoReference');await q.press('Enter')
  await frame.locator('.ms2-sourceSplit').getByText(/DemoReference/).first().waitFor()
  await shot('src-search-'+width+'x'+height)
  if(height>=990){
   await frame.locator('.ms2-sourceResult').first().click()
   await frame.locator('.ms2-sourceCode mark').filter({hasText:'DemoReference'}).waitFor({timeout:2500})
   await shot('source-hit-'+width)
   await frame.getByRole('button',{name:'返回目录',exact:true}).click()
   assert.equal(await q.inputValue(),'DemoReference')
   await frame.locator('.ms2-sourceRow').first().waitFor()
   assert.ok(await frame.locator('.ms2-page:has(.ms2-sourceSplit)').evaluate(el=>el.scrollHeight<=el.clientHeight+1))
  }
  await nav('knowledge')
  await frame.getByRole('link',{name:/^T072 /}).waitFor()
  await shot('kb-'+width+'x'+height)
  await frame.getByRole('link',{name:/^T072 /}).click()
  await frame.getByRole('heading',{name:/游戏版本迁移/}).first().waitFor()
  await shot('kb-chapter-'+width+'x'+height)
  if(height>=990){
   const input=frame.getByLabel('筛选知识库')
   await input.fill('T073')
   await frame.locator('.ms2-knowledgeNav').getByRole('button',{name:/T073/}).click()
   await frame.getByRole('heading',{name:'BaseLib 至 RitsuLib',exact:true}).waitFor()
   await input.fill('游戏版本迁移')
   await frame.locator('.ms2-knowledgeNav').getByRole('button',{name:/T072/}).waitFor()
   const ok=await frame.locator('.ms2-page:has(.ms2-knowledge)').evaluate(el=>{
     const body=el.querySelector('.ms2-knowledgeBody')
     body.scrollTop=300
     return body.scrollTop>0&&el.scrollHeight<=el.clientHeight+1&&el.scrollTop===0
   })
   assert.ok(ok,'knowledge should only scroll the chapter')
   await shot('kb-filter-'+width)
  }
 }
}
