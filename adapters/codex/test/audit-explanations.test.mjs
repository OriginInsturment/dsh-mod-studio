import test from 'node:test'
import assert from 'node:assert/strict'
import {auditChanges,explainAudit} from '../src/insight-protocol.mjs'

const entry=(props={})=>({kind:'mechanism',name:'雾灯',line:1,modelEvidence:{end:2,fields:[]},...props})
const idea=(text,props={})=>({kind:'rule',text,lines:[1,2],origin:'explicit',target:'',...props})
const behavior=(quote,props={})=>({line:2,quote,trigger:'',origin:'explicit',actions:[quote],assets:[],
  condition:{op:'unknown',text:'',keys:[]},cleanup:'',dependencies:[],...props})
function audit(before,items,themes=[]){
  const parsed={items:structuredClone(items),warnings:[]}
  auditChanges(parsed,{before,unsent:[],themes})
  return parsed
}
const compare=(previous,current)=>audit([entry({behaviors:[previous]})],[entry({behaviors:current})])

test('同稿新条目承接独立原行的行为和字段，旧提示可定位且不改动已存内容',()=>{
  const quote='回合末获得星光',b=behavior(quote,{trigger:'回合末',actions:['获得星光']})
  const fields=[{line:2,key:'description',value:quote}]
  const draft=entry({behaviors:[b],modelEvidence:{end:2,fields}})
  const top=entry({modelEvidence:{end:1,fields:[]}})
  const own=entry({...draft,name:'星灯',line:2})
  assert.deepEqual(audit([draft],[top,own]).warnings,[])
  const change={line:1,name:top.name,reason:'终审删改了 1 条字段，原因待核对。',previous:fields}
  const items=[top,own],snapshot=structuredClone({items,change})
  assert.match(explainAudit(change,items),/第 2 行.*星灯.*原值/)
  assert.deepEqual({items,change},snapshot)
  for(const current of [[entry(),own],[top,own,{...own,name:'小灯'}],[top,{...own,kind:'cards'}],[top,{...own,line:3}]]){
    assert.equal(audit([draft],current).audit.changes.length,2)
  }
  assert.ok(audit([draft,own],items).issues.length)
})

test('动作依次拆到同出处各行，触发和概率有逐字对应，无需重复核对',()=>{
  const quote='抽一张牌，有25%概率获得星光'
  const prior=behavior(quote)
  const draw=behavior(quote,{actions:['抽一张牌']})
  const gain=behavior(quote,{condition:{op:'all',keys:['25%概率'],text:'25%概率'},actions:['获得星光']})
  assert.deepEqual(compare(prior,[draw,gain]).warnings,[])
  for(const changed of [[draw],[gain,draw],[draw,{...gain,condition:draw.condition}],[draw,{...gain,actions:['获得']}]]){
    const parsed=compare(prior,changed)
    assert.match(parsed.warnings[0],/第 2 行.*动作/)
    assert.equal(parsed.items[0].insights[0].kind,'question')
  }
  const trigger='回合开始时'
  assert.deepEqual(compare(behavior(trigger+quote),[behavior(trigger+quote,{trigger,actions:[quote]})]).warnings,[])
  assert.deepEqual(compare(behavior(trigger+quote,{actions:[quote]}),[behavior(trigger+quote,{trigger,actions:[quote]})]).warnings,[])
})

test('引文中的否定或前提不能因初稿条件未定而自动归为无条件',()=>{
  const prior=behavior('若无灯则不受影响',{actions:['不受影响']})
  const fresh={...prior,condition:{op:'always',text:'',keys:[]}}
  assert.match(compare(prior,[fresh]).warnings[0],/待核对/)
  const multi=behavior('若有灯且有雾则触发')
  const split=condition=>({...multi,actions:['触发'],condition})
  const both={text:'有灯且有雾',op:'all',keys:['有灯','有雾']}
  assert.deepEqual(compare(multi,[split(both)]).warnings,[])
  assert.ok(compare(multi,[split({...both,op:'any'})]).issues.length)
  assert.ok(compare(multi,[split({...both,keys:['有灯']})]).issues.length)
  assert.ok(compare(multi,[split({...both,keys:['有灯','灯']})]).issues.length)
})

test('不能缩短概率、抹去否定或让拆分的第二个动作脱离原触发',()=>{
  const quote='抽牌，有25%概率获得星光'
  const old=behavior(quote)
  const gain=behavior(quote,{condition:{op:'all',text:'25%概率',keys:['5%']},actions:['获得星光']})
  assert.ok(compare(old,[behavior(quote,{actions:['抽牌']}),gain]).issues.length)
  for(const line of ['有25%概率获得星光','无灯时无法获得星光']){
    const previous=behavior(line,{actions:['获得星光']})
    assert.ok(compare(previous,[{...previous,condition:{op:'always',text:'',keys:[]}}]).issues.length)
  }
  const triggered=behavior('回合开始时抽牌，获得星光')
  const draw={...triggered,trigger:'回合开始时',actions:['抽牌']}
  assert.ok(compare(triggered,[draw,{...triggered,actions:['获得星光']}]).issues.length)
  const guarded=behavior('若有灯则抽牌，获得星光')
  const conditional={...guarded,condition:{op:'all',text:'有灯',keys:['有灯']},actions:['抽牌']}
  assert.ok(compare(guarded,[conditional,{...guarded,actions:['获得星光']}]).issues.length)
})

test('时机、条件、例外、引用和动作不能靠相同引文掩盖，已知条件必须逐条保留',()=>{
  const quote='结算时若有雾且有灯，抽牌，获得星光'
  const condition={op:'all',keys:['有雾','有灯'],text:'有雾且有灯'}
  const prior=behavior(quote,{trigger:'结算时',condition,actions:['抽牌','获得星光'],dependencies:['雾'],assets:['灯']})
  const first={...prior,actions:['抽牌']},second={...prior,actions:['获得星光']}
  assert.deepEqual(compare(prior,[first,second]).warnings,[])
  for(const change of [{trigger:''},{condition:{...condition,op:'any'}},{condition:{...condition,keys:['有灯']}},
    {actions:['获得']},{origin:'inferred'}]){
    assert.match(compare(prior,[first,{...second,...change}]).warnings[0],/待核对/)
  }
  assert.match(compare(prior,[{...prior,dependencies:[]}]).warnings[0],/依赖/)
  assert.match(compare(prior,[{...prior,assets:[]}]).warnings[0],/素材/)
  const exception=idea('有雾时不抽牌',{kind:'exception'})
  const diff=audit([entry({insights:[exception]})],[entry({insights:[idea('有雾时抽牌')]})])
  assert.match(diff.warnings[0],/例外/)
  assert.match(diff.items[0].insights.at(-1).text,/有雾时不抽牌/)
})

test('通读按同一行的唯一名称和事件阶段匹配，原结论与依据必须一致',()=>{
  const rule=idea('抵达驿站后进入下一阶段',{lines:[2,3]})
  const phase={name:'驿站',line:2}
  const event=entry({name:'渡河',kind:'events',parts:[phase],insights:[rule]})
  const theme={...phase,insights:[{...rule,lines:[3,2]}]}
  assert.deepEqual(audit([], [event],[theme]).warnings,[])
  const change={...phase,previous:[rule],reason:'终审未覆盖通读结论，原因待核对。'}
  assert.match(explainAudit(change,[event]),/渡河.*事件阶段.*保留/)
  const separate=entry({name:'驿站登记',line:2,insights:[rule]})
  assert.deepEqual(audit([], [separate],[theme]).warnings,[])
  assert.ok(audit([], [separate,{...separate,name:'驿站核验'}],[theme]).issues.length)
  const lost=audit([event],[{...event,parts:[]}])
  assert.match(lost.warnings[0],/阶段.*驿站/)
  for(const change of [{lines:[2]},{origin:'inferred'},{target:'渡河'},{text:'离开驿站后进入下一阶段'}]){
    const parsed=audit([],[{...event,insights:[{...rule,...change}]}],[theme])
    assert.match(parsed.warnings[0],/通读结论待核对/)
    assert.equal(parsed.items[0].insights.at(-1).kind,'question')
  }
})

test('改写的问题仅提示出处，不用同一行的另一条结论抵消疑问',()=>{
  const a=idea('雾灯能否被移除？',{kind:'question'})
  const b=idea('移除雾灯后会重置吗？',{kind:'question'})
  const owner=entry({insights:[b]})
  const change={name:'灯光',line:2,previous:[a],reason:'终审未覆盖通读结论，原因待核对。'}
  const detail=explainAudit(change,[owner])
  assert.match(detail,/雾灯.*重置.*核对/)
  assert.doesNotMatch(detail,/已保留/)
  assert.equal(explainAudit({reason:'本地隔离'},[]),'本地隔离')
  assert.ok(audit([],[owner],[{...change,insights:[a]}]).issues.length)
})
