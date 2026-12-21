import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {workflowFixture} from './fixtures.mjs'
import {parseClass} from '../src/entry-csharp.mjs'
import {flowReplacement} from '../src/flow-write.mjs'
import {step,defaultScene,describeFlow} from '../src/shell/flow-model.mjs'

const method='AfterCardPlayed'
const header='public override async Task AfterCardPlayed(PlayerChoiceContext ctx, CardPlay played)'
const source=(model,member='')=>'namespace Demo; class Seal : '+model+' { '+member+' }'
const locate=(text,key='normal',insert=false)=>parseClass(text,{kind:'flowTarget',className:method,key},insert?['insert']:[])
const rule=trigger=>({version:1,trigger,cardType:'Skill',steps:[step('draw',1)]})

test('after-card dispatch uses public CardPlay hooks only on the matching relic or power model',async()=>{
 const member=header+' => await Old(ctx, played);'
 for(const [model,key] of [['RelicModel','normal'],['CustomRelicModel','normal'],['ModRelicTemplate','normal'],
  ['PowerModel','power'],['CustomPowerModel','power'],['ModPowerTemplate','power']]){
  const text=source(model,member)
  const match=await locate(text,key)
  assert.deepEqual(match.parameters,['ctx','played'])
  assert.equal(text.slice(match.start,match.end),'=> await Old(ctx, played);')
  assert.match((await locate(text,key==='power'?'normal':'power')).error,/直接基类/)
 }
 assert.match((await locate(source('CardModel',member))).error,/直接基类/)
 assert.match((await locate(source('RelicModel',member),'enemy')).error,/不支持/)
 for(const invalid of [
  header.replace('public','protected'),header.replace('async ',''),header.replace('override ',''),
  header.replace('CardPlay played','Player played'),header.replace('CardPlay played','Other.CardPlay played'),
  header.replace('CardPlay played','CardPlay flowTarget'),header.replace('CardPlay played','CardPlay flowStacks'),
  header.replace('ctx','currentPower'),header.replace('ctx','played'),header.replace('ctx','flowPlayer')
 ])assert.match((await locate(source('RelicModel',invalid+' {}'))).error,/签名|冲突/,invalid)
 for(const member of ['int AfterCardPlayed;','void AfterCardPlayed() {}','int @AfterCardPlayed => 1;']){
  assert.match((await locate(source('PowerModel',member),'power',true)).error,/同名/)
  assert.match((await locate(source('RelicModel',member+header+' {}'))).error,/同名|唯一/)
 }
})

test('after-card body uses positional aliases, not identifier order or text in qualified type names',async()=>{
 const flow=rule('powerPlayed')
 flow.steps.push(step('applyPower',2,{recipient:'self',power:'Demo.cardPlay.choiceContext.SealPower'}))
 const text=source('PowerModel',header.replace('ctx','cardPlay').replace('played','choiceContext')+' => await Old(); // keep\n')
 const {after,body}=await flowReplacement(text,flow)
 assert.match(body,/choiceContext\.Card\.Owner/)
 assert.match(body,/choiceContext\.Card\.Type/)
 assert.match(body,/CardPileCmd\.Draw\(cardPlay,/)
 assert.match(body,/Apply<global::Demo\.cardPlay\.choiceContext\.SealPower>\(cardPlay,/)
 assert.equal(after,text.replace('=> await Old();',body))
})

test('after-card insert requires confirmation and can be replaced and undone for both hosts',async()=>{
 for(const [trigger,model] of [['played','RelicModel'],['powerPlayed','PowerModel']]){
  const f=await workflowFixture('base',true)
  const file='Scripts/Seal.cs',filePath=join(f.project,file)
  const before=source(model,'void AfterCardPlayedLate() {}')
  await writeFile(filePath,before)
  const call=async(action,args={})=>(await f.host.dispatch(action,{projectRoot:f.project,...args})).body
  const read=()=>call('mechanism-library-read')
  const {library,revision}=await read()
  const flow=rule(trigger)
  library.items.push({id:'s',name:'封印',kind:'规则',text:'',groupIds:[],sources:[],rules:[{id:'r',name:'技能后抽牌',text:describeFlow(flow),test:'检查',state:'未实现',result:'未验证',file,method,flow,flowScene:defaultScene()}]})
  const saved=await call('mechanism-library-save',{library,revision})
  assert.ok(saved.ok,JSON.stringify(saved.error))
  const send=async(operation,token,allowInsert=false)=>call('source-ops-flow',{modId:'ExampleMod',itemId:'s',ruleId:'r',path:file,operation,libraryRevision:(await read()).revision,token,confirm:!!token,allowInsert})
  const plan=await send('preview')
  assert.ok(plan.ok&&plan.insert,JSON.stringify(plan.error))
  assert.match(plan.after,/public override async global::System\.Threading\.Tasks\.Task AfterCardPlayed\(/)
  assert.match(plan.after,/CardType\.Skill/)
  assert.equal((await send('apply',plan.token)).ok,false)
  assert.equal(await readFile(filePath,'utf8'),before)
  assert.ok((await send('apply',plan.token,true)).ok)
  const again=await send('preview')
  assert.ok(again.ok&&again.unchanged&&!again.insert,JSON.stringify(again.error))
  assert.ok((await send('undo',(await send('undo-preview')).token)).ok)
  assert.equal(await readFile(filePath,'utf8'),before)
 }
})
