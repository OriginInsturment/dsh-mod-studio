import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {freshFlow,defaultScene,describeFlow} from '../../src/shell/flow-model.mjs'

export async function run({frame,page,nav,fixture,shot}){
 const {root,call}=await fixture('empty')
 const {library,revision}=await call('mechanism-library-read')
 const rule=(id,name,index)=>{
  const flow=freshFlow(index)
  return {id,name,flow,flowScene:defaultScene(),text:describeFlow(flow),test:'核对触发次序',file:'',method:'',state:'未实现',result:'未验证'}
 }
 const rules=[rule('a','技能整备',8),rule('b','回合净化',7),rule('c','空手整备',1),rule('d','三段连击',5)]
 library.items.push({id:'dial',name:'霜纹表盘',kind:'规则',text:'自己回合开始时移除虚弱，打出技能牌后获得格挡。',groupIds:[],rules,sources:[]})
 await call('mechanism-library-save',{library,revision})
 await page.setViewportSize({width:1460,height:990})
 await nav('机制管理')
 const dialog=frame.locator('.mc-dialog'),center=frame.locator('.mc-center')
 const click=(name,scope=dialog)=>scope.getByRole('button',{name,exact:true}).first().click({timeout:18000})
 const field=name=>dialog.getByLabel(name,{exact:true})
 const close=()=>dialog.waitFor({state:'hidden',timeout:18000})
 const path='Scripts/Relics/FrostDial.cs'
 const disk=()=>readFile(join(root,path),'utf8')
 await click('从编排新建类',center)
 assert.equal(await field('内容类型').inputValue(),'RelicModel')
 assert.equal(await field('三段连击').count(),0)
 await field('技能整备').uncheck()
 await click('预览完整类')
 await dialog.getByText('请至少选择一条编排。',{exact:true}).waitFor()
 await field('技能整备').check()
 await field('类名').fill('FrostDial')
 await field('命名空间').fill('Demo.Relics')
 await field('输出目录').fill('Scripts/Relics')
 await field('稀有度').selectOption('Rare')
 await field('回合净化').check()
 assert.ok(await field('空手整备').isDisabled())
 await shot('choose')
 await click('预览完整类')
 await click('返回修改')
 assert.equal(await field('类名').inputValue(),'FrostDial')
 assert.ok(await field('回合净化').isChecked())
 await click('预览完整类')
 const preview=dialog.locator('.mc-diff-block pre')
 await preview.waitFor({timeout:18000})
 const code=await preview.textContent()
 assert.match(code,/class FrostDial\b/)
 assert.match(code,/RelicRarity\.Rare/)
 assert.match(code,/AfterCardPlayed\(/)
 assert.match(code,/AfterPlayerTurnStart\(/)
 await assert.rejects(disk(),{code:'ENOENT'})
 await shot('preview')
 await click('确认生成并绑定')
 await close()
 assert.equal(await disk(),code)
 const readRules=async()=>(await call('mechanism-library-read')).library.items.find(x=>x.id==='dial').rules
 const after=await readRules()
 assert.deepEqual(after.map(r=>r.method),['AfterCardPlayed','AfterPlayerTurnStart','',''])
 assert.ok(after.slice(0,2).every(r=>r.file===path&&r.boundLine>0&&!r.invalidBinding))
 await center.getByText('技能整备',{exact:false}).first().waitFor()
 await shot('bound')
 await click('恢复上次对象生成',center)
 await dialog.getByRole('button',{name:'确认恢复文件及绑定'}).waitFor({timeout:18000})
 await shot('restore')
 await click('确认恢复文件及绑定')
 await close()
 await assert.rejects(disk(),{code:'ENOENT'})
 assert.ok((await readRules()).every(r=>!r.file&&!r.method&&r.flow))
}
