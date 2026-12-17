import assert from 'node:assert/strict'
import {mkdir,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
export async function run({frame,page,nav,shot,fixture}){
 const {root,call}=await fixture('empty')
 const file='Scripts/Gear.cs'
 await mkdir(join(root,'Scripts'),{recursive:true})
 await writeFile(join(root,file),'namespace Demo; public class Gear { public int Refund() => 2; }')
 const {library,revision}=await call('mechanism-library-read')
 library.groups.push({id:'g',name:'器具体系',goal:'统一管理器具与持位',commonRule:'返还铸器消耗的一半',directory:'Scripts/Gear',namespace:'Demo.Equipment'})
 library.items.push({id:'i',kind:'规则',name:'损毁返还',text:'返还',groupIds:['g'],sources:[],rules:[{id:'m',name:'偶数返还',text:'返还',test:'消耗 4 返还 2',state:'已实现',result:'未验证',file,method:'Refund'}]})
 const saved=await call('mechanism-library-save',{library,revision})
 await call('mechanism-library-save',{revision:saved.revision,library:saved.library,verification:{itemId:'i',ruleId:'m',operationId:'simulated-manual',evidenceKey:saved.library.items[0].rules[0].evidenceKey,result:'游戏验证通过',note:'模拟人工报告'}})
 const click=name=>frame.getByText(name,{exact:true}).first().click()
 await nav('机制管理')
 await frame.locator('.mc-entry').filter({hasText:'器具体系'}).first().click()
 await frame.getByText('本版本分层通过',{exact:true}).waitFor()
 const scores=await frame.locator('.mc-pane .mc-box strong').allTextContents()
 assert.deepEqual(scores.slice(-3),['1 / 1','1 / 1','0 / 1'])
 await shot('overview')
 await click('整组实施计划')
 await frame.getByText(/可写候选 1/).waitFor()
 await shot('plan')
}
