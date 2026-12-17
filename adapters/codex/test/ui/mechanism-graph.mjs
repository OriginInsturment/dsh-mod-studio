import assert from 'node:assert/strict'

export async function run({frame,page,nav,shot,fixture}){
 await page.setViewportSize({width:1104,height:900})
 const {call}=await fixture('empty')
 const {library,revision}=await call('mechanism-library-read')
 library.groups.push({id:'gear',name:'夜暗 · 器具',lifecycle:{
  states:[{id:'equipped',name:'已装备',description:'主手或副手持有器具'},{id:'broken',name:'已损毁'},{id:'idle',name:'空位'}],
  transitions:[
   {id:'t1',name:'损毁',from:'equipped',to:'broken',condition:'收到损毁事件'},
   {id:'t2',name:'装备',from:'idle',to:'equipped',condition:'有可用器具'},
   {id:'t3',name:'清理',from:'broken',to:'idle',condition:'无副手可补位'}],
  steps:[
   {id:'s1',name:'核对损毁事件',actor:'sword',order:'依次',effect:'确认器具实例'},
   {id:'s2',name:'返还铸器消耗',actor:'refund',order:'顺序未定',before:'s1',effect:'按铸器消耗计算',exception:'奇数取整待确认'},
   {id:'s3',name:'检查副手补位',actor:'sword',order:'分支',before:'s1',condition:'副手可用'}]}})
 library.items.push(...[['sword','长剑'],['craft','铸器'],['refund','损毁返还'],['blade','长刀']].map(([id,name])=>({
  id,kind:'规则',name,text:id==='sword'?'损毁时对所有敌人造成 7 点伤害。':name,
  groupIds:id==='refund'?[]:['gear'],sources:[],rules:[]})))
 library.edges.push({from:'craft',to:'sword',kind:'构造'},{from:'sword',to:'refund',kind:'触发'},{from:'blade',to:'sword',kind:'关联'})
 const saved=await call('mechanism-library-save',{library,revision})
 const dialog=frame.locator('.mc-dialog')
 const click=(label,root=dialog)=>root.getByRole('button',{name:label,exact:true}).click()
 const center=()=>dialog.locator('.mg-center strong').innerText()
 const capture=async name=>{
  assert(await dialog.locator('.mg-map').evaluate(e=>e.scrollWidth<=e.clientWidth+1))
  await shot(name)
 }
 await nav('机制管理')
 await frame.locator('.mc-tree .mc-entry').filter({hasText:'夜暗 · 器具'}).click()
 await click('关系图',frame)
 await dialog.locator('.mg-picker select').selectOption('sword')
 await capture('relations-dark')
 await dialog.locator('.mg-out button').click()
 assert.equal(await center(),'损毁返还')
 await click('打开条目 ↗')
 await click('← 返回关系图',frame)
 assert.equal(await center(),'损毁返还')
 await click('← 上一节点')
 assert.equal(await center(),'长剑')
 await page.evaluate(()=>window.setStudioTheme('light'))
 await frame.locator('html[data-theme=light]').waitFor({state:'attached'})
 await capture('relations-light')
 await click('关闭')
 await click('生命周期与时序',frame)
 await click('状态图')
 await click('已损毁',dialog.locator('.mg-states'))
 assert.equal(await dialog.locator('.mg-transition').count(),2)
 await capture('states-light')
 await click('← 返回')
 assert.equal(await dialog.locator('.mg-transition').count(),3)
 await click('时序图')
 await dialog.locator('.mg-rail button').nth(1).click()
 await dialog.getByText('奇数取整待确认',{exact:true}).waitFor()
 await capture('sequence-light')
 await click('← 返回')
 assert.equal(await dialog.locator('.mg-detail strong').innerText(),'核对损毁事件')
 await click('取消')
 assert.equal((await call('mechanism-library-read')).revision,saved.revision)
}
