import assert from 'node:assert/strict'
const sizes=[[1868,990],[1920,1080],[1440,1000],[2508,1302]]
export async function run({page,frame,nav,shot,fixture}){
 const wait=()=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))))
 const button=name=>frame.getByRole('button',{name,exact:true})
 const mock=await fixture('code')
 const drafts=(await mock.call('state')).drafts
 drafts.cards=Array.from({length:45},(_,i)=>({uid:'row'+i,className:'Sample'+i,title:'示例 '+i,type:'Attack',rarity:'Common',cost:1,enabled:true}))
 await mock.call('save-drafts',{drafts})
 await page.reload()
 await page.waitForFunction(()=>window.studioReady)
 await frame.locator('.st-pending').first().waitFor()
 await nav('cards')
 await frame.locator('.ct-cards .ct-tile').nth(44).waitFor()
 for(const [width,height] of sizes){
   await page.setViewportSize({width,height});await wait()
   const grid=frame.locator('.ct-cards')
   assert.ok(await grid.evaluate(el=>{
     const page=el.closest('main'),detail=page.querySelector('.ct-evidence'),y=detail.getBoundingClientRect().top
     el.scrollTop=300
     return el.scrollTop>0&&Math.abs(y-detail.getBoundingClientRect().top)<1&&page.scrollHeight<=page.clientHeight+1
   }),'grid must scroll without moving details '+width)
   await grid.evaluate(el=>el.scrollTop=0)
   if(width===1868){console.log('measured 45 cards');await shot('cards-library')}
 }
 await nav('release')
 const testNote=frame.getByLabel('实测范围与问题记录',{exact:true})
 await testNote.fill('测试返回发布记录')
 for(const [link,heading] of [['T072 · 游戏版本迁移','游戏版本迁移（按正文版本区间）'],['T073 · 基础库迁移','BaseLib 至 RitsuLib']]){
   await button(link).click()
   await frame.getByRole('heading',{name:heading,exact:true}).first().waitFor()
   await button('← 返回上一页').click()
   assert.equal(await testNote.inputValue(),'测试返回发布记录')
 }
 await nav('overview')
 await frame.locator('.st-pending').filter({hasText:'翻译'}).first().click()
 await frame.locator('.lang.is-target').filter({hasText:'en'}).waitFor()
 await button('← 返回上一页').click()
 await frame.locator('.cs-overview').waitFor()
 for(const tab of ['cards','powers','relics','potions','events','enchantments']){
   console.log('measuring',tab)
   await fixture('code')
   await frame.locator('.st-pending').first().waitFor()
   await nav(tab)
   await frame.locator('.ct-evidence').getByRole('button',{name:'以此新建',exact:true}).click()
   const editor=frame.locator('.ct-editor')
   await editor.locator('.ct-save').waitFor()
   await editor.locator('.ms2-presetGrid .ms2-presetMain .ms2-form').waitFor()
   assert.equal(await editor.getByRole('button',{name:/^(完整表单|分区编辑)$/}).count(),0)
   if(tab==='cards'){
     const grid=editor.locator('.ms2-presetGrid').first()
     await grid.waitFor()
     assert.ok(await grid.locator('.ms2-presetSide').evaluate(side=>{
       const bounds=side.getBoundingClientRect(),cost=side.querySelector('.ms2-gameCost').getBoundingClientRect()
       return cost.left>=bounds.left-1&&cost.top>=bounds.top-1&&side.scrollWidth<=side.clientWidth+1
     }),'full form preview clips the cost badge or scrolls horizontally')
     const cost=grid.getByLabel('费用',{exact:true}).first()
     await cost.fill('0')
     assert.equal(await cost.inputValue(),'0')
     await cost.fill('')
     assert.equal(await cost.inputValue(),'')
     assert.ok(await editor.locator('.ct-save').isDisabled())
     await cost.fill('0')
     assert.ok(await editor.locator('.ct-save').isEnabled())
     assert.ok(await grid.evaluate(el=>el.getBoundingClientRect().bottom>=el.querySelector('.ms2-presetMain').getBoundingClientRect().bottom-1),'full form overlaps files')
   }
   for(const [width,height] of sizes){
     await page.setViewportSize({width,height});await wait()
     for(const end of [false,true]){
       await editor.evaluate((el,bottom)=>el.scrollTop=bottom?el.scrollHeight:0,end)
       await wait()
       const [top,hit]=await editor.locator('.ct-save').evaluate(el=>{
         const r=el.getBoundingClientRect()
         return [r.top,el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))]
       })
       assert.ok(hit&&top>=0&&top<height/2,tab+' save inaccessible: '+width+' / '+top)
       if(width===1868)await shot(tab+(end?'-end':'-edit'))
     }
   }
 }
}
