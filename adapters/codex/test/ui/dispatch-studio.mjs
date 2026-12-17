import assert from 'node:assert/strict'
export async function run({frame,page,nav,fixture,shot}){
 let state='offline',plans=[],settings={global:{},project:{},templates:[],revision:'demo-1'}
 const codex=[{id:'example-1',label:'Codex · 示例 A',efforts:['low','medium','high']},{id:'example-2',label:'Codex · 示例 B',efforts:['low','high']}]
 const dsh=[{id:'demo/flash',label:'Flash',efforts:['low','high']},{id:'demo/pro',label:'Pro',efforts:['low','high']}]
 const tasks=[
  ['coding','附属法力 · 接口审查','codex','running'],
  ['spell','破晓 · 数值设计','dsh','running'],
  ['glow','辉光 · 立绘规格','codex','waiting'],
  ['flow','法力流转 · 依赖复核','dsh','blocked'],
  ['review','夜暗 · 全文识别','codex','review'],
  ['fail','一闪 · 卡牌实现','dsh','failed'],
  ['past','聚势 · 卡牌设计','dsh','applied']
 ].map(([id,title,to,status],i)=>({id,title,to,status,batchId:'示例批次',createdAt:1734350400000+i*60000,
     ...(i===4?{model:'example-1',effort:'high',reportedModel:'example-1',durationMs:18200,usage:{inputTokens:2104,outputTokens:381,cachedInputTokens:900}}:{}),
     kind:i===4?'selection':'cards',purpose:i===4?'recognize':'design',dependsOn:i===2?['coding']:i===3?['review']:[],
     awaitingDependency:i===3,error:i===5?'示例 · 模型暂不可用':undefined}))
 await page.route('**/tool',async route=>{
   const {action,payload}=route.request().postDataJSON().arguments||{}
   if(!action?.startsWith('collab-'))return route.continue()
   assert.ok(['collab-status','collab-list','collab-plan','collab-model-save'].includes(action),'no actual dispatch')
   if(action==='collab-model-save'){
     assert.ok(payload.confirm)
     settings={...payload.settings,revision:settings.revision+'x'}
   }
   const info={modelRouting:1,settings,online:state!=='offline',bound:state==='bound',hosts:{codex:{available:true,background:true,modelOptions:codex},dsh:{available:true,background:true,models:['示例模型'],modelOptions:dsh,engines:['subagent','workflow']}}}
   if(action==='collab-plan')plans.push(payload)
   const body=action==='collab-model-save'?{settings}:action==='collab-status'?info:action==='collab-list'?{tasks}:{planId:'mock',requests:payload.routing?.choices?.length||2,routes:payload.routing?.choices?.map(c=>({...c,...c.choice,role:c.slot==='audit'?'review':'execute',characters:115,title:c.slot==='audit'?'复核 · 夜暗':'文档识别'})),materials:'演示材料',summary:'模拟核对'}
   await route.fulfill({json:{content:[],structuredContent:{status:200,body:{...body,ok:true}}}})
 })
 const f=await fixture('empty')
 const docs=['夜暗 · 角色与机制','雷横 · 卡牌','Nova · 遗物'].map((title,i)=>({id:'demo'+i,title,category:'设计',status:'草稿',
   content:['## 角色\n### 夜暗\n最大生命：70\n\n## 机制\n### 附属法力\n选择当前法力类型，资源变化时刷新界面。\n\n### 法力流转\n每回合开始时获得法力。','## 卡牌\n### 破晓\n类型：攻击\n费用：1\n效果：造成 6 点伤害。','## 遗物\n### 辉光\n每场战斗开始时触发。'][i]}))
 await f.call('project-design-save',{kind:'design',name:'workspace',value:{version:1,items:[],docs}})
 const {drafts}=await f.call('state')
 drafts.cards=['破晓','聚势','一闪'].map((title,i)=>({uid:['Dawn','Focus','Flash'][i],className:['Dawn','Focus','Flash'][i],title,cost:1,type:i===1?'Skill':'Attack',rarity:'Common',descriptionManual:true,description:'示例卡牌。',enabled:true}))
 drafts.relics=[{uid:'glow',className:'Glow',title:'辉光',rarity:'Common',timing:'pickup',effect:'draw',value:1,enabled:true}]
 await f.call('save-drafts',{drafts})
 async function reload(){await page.reload();await page.waitForFunction(()=>window.studioReady)}
 const button=(scope,name)=>scope.getByRole('button',{name,exact:true}).first()
 const main=frame.locator('.ms2-page').first(),dlg=frame.locator('.collab').last()
 await page.setViewportSize({width:1640,height:940})
 await reload()
 await nav('AI 协作')
 await main.getByText(/未连接/).first().waitFor()
 state='unbound'
 await button(main,'刷新连接').click()
 await button(main,'确认绑定当前工程').waitFor()
 state='bound'
 await button(main,'刷新连接').click()
 await main.getByText(tasks[0].title,{exact:true}).first().waitFor()
 await frame.locator('.ca-chip').getByText('异常 1',{exact:true}).waitFor({state:'attached'})
 await main.locator('[data-task-id=review] summary').click()
 await shot('board')
 const defaults=main.locator('.ca-model-settings')
 await defaults.locator('summary').click()
 await defaults.getByLabel('工程默认 Codex 执行 模型',{exact:true}).selectOption('example-1')
 await defaults.getByLabel('工程默认 Codex 执行 推理强度',{exact:true}).selectOption('high')
 await button(defaults,'保存工程默认').click()
 await defaults.getByText('已保存工程默认').waitFor()
 await shot('models')
 await button(defaults,'分工模板').click()
 await defaults.getByLabel('模板名称',{exact:true}).fill('夜暗机制复核')
 await defaults.getByLabel('分工模板 DSH 复核 模型',{exact:true}).selectOption('demo/pro')
 await button(defaults,'保存模板').click()
 await defaults.getByText('已保存模板 · 夜暗机制复核').waitFor()
 await shot('template')
 await defaults.locator('summary').click()
 await button(main,'依赖关系图').click()
 await main.locator('.tb-graph').waitFor()
 await shot('graph')
 for(const s of ['结果复核','历史记录','任务分配']){
  await button(main,s).click()
  await shot(s)
 }
 await nav('design')
 await button(main,'全选').first().click()
 const rail=frame.locator('.dd-settings-pane')
 await rail.locator('[data-recognition-target=dsh]').click()
 await rail.getByText('已选全文 · 3 篇').waitFor()
 await shot('dsh')
 await rail.locator('[data-recognition-target=dual]').click()
 await button(rail,'查看任务分配').click()
 await button(dlg,'核对派发').waitFor()
 const sel=dlg.getByLabel('协作方式')
 assert.equal(await sel.inputValue(),'smart')
 await shot('assignment')
 await dlg.locator('.ca-model-settings summary').click()
 await button(dlg,'分工模板').click()
 await button(dlg,'套用到本批').click()
 await dlg.locator('.ca-model-settings summary').click()
 await dlg.locator('.mt-items summary').click()
 await dlg.getByRole('checkbox',{name:/逐项复核/}).check()
 await dlg.getByLabel('夜暗 · 角色与机制 复核方',{exact:true}).selectOption('dsh')
 await dlg.getByLabel('夜暗 · 角色与机制 DSH 执行 模型',{exact:true}).selectOption('demo/flash')
 await dlg.getByLabel('夜暗 · 角色与机制 DSH 执行 推理强度',{exact:true}).selectOption('low')
 await dlg.getByLabel('雷横 · 卡牌 Codex 执行 模型',{exact:true}).selectOption('example-2')
 await dlg.getByLabel('雷横 · 卡牌 Codex 执行 推理强度',{exact:true}).selectOption('high')
 await dlg.locator('.mt-items').scrollIntoViewIfNeeded()
 await shot('per-task')
 await button(dlg,'核对派发').click()
 await button(dlg,'返回修改').waitFor()
 await shot('preview')
 const routed=plans.pop().routing.choices
 assert.deepEqual(routed.map(x=>x.choice.model),['demo/flash','demo/pro','example-2','example-1'])
 assert.equal(routed[1].slot,'audit')
 await button(dlg,'返回修改').click()
 await sel.selectOption('parallel')
 const dst=dlg.locator('[data-destination=codex]')
 await dlg.locator('[data-destination=dsh] span[draggable]').first().dragTo(dst)
 assert.equal(await sel.inputValue(),'manual')
 await button(dlg,'下移 夜暗 · 角色与机制').click()
 await button(dlg,'核对派发').click()
 await button(dlg,'返回修改').click()
 assert.equal(plans[0].documents[0].id,'demo1')
 assert.equal(plans[0].documents[1].to,'codex')
 await sel.selectOption('audit')
 await button(dlg,'核对派发').click()
 await button(dlg,'返回修改').click()
 assert.equal(plans[1].reviewer,'codex')
 await sel.selectOption('compare')
 await button(dlg,'核对派发').click()
 await button(dlg,'返回修改').click()
 assert.equal(plans[2].compare,true)
 await reload()
 await nav('cards')
 await button(main,'更多操作').click()
 await button(main,'批量协作').click()
 await main.locator('.ct-tile').nth(0).click()
 await main.locator('.ct-tile').nth(1).click()
 await button(main,'分配任务…').click()
 await dlg.getByText('拖动分配与排队顺序').click()
 await shot('cards')
 await reload()
 await nav('relics')
 await button(main,'分配任务…').click()
 await button(frame,'分配以上材料').click()
 await button(dlg,'核对派发').click()
 await button(dlg,'返回修改').waitFor()
 assert.equal(plans[3].brief.category,'contents')
 await reload()
 await button(frame,'协作状态').click()
 await button(frame.locator('.ca-pop'),'任务分配').click()
 await main.locator('.tb-sources').waitFor()
 await nav('design')
 for(const width of [1104,1440,2123]){
   await page.setViewportSize({width,height:950})
   if(!await rail.isVisible())await button(main,'识别栏').click()
   await rail.locator('[data-recognition-target=dual]').click()
   assert.ok(await rail.evaluate(el=>el.scrollWidth<=el.clientWidth+1))
   assert.ok(await frame.locator('.ms2-header').evaluate(el=>el.scrollWidth<=el.clientWidth+1))
   await shot('rail-'+width)
 }
}
