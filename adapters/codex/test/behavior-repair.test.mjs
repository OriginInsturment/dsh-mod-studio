import test from 'node:test'
import assert from 'node:assert/strict'
import {repairBehaviors} from '../src/behavior-repair.mjs'
import {behaviorInExcerpt,relatedRuleLines,rulesForItem} from '../src/rule-evidence.mjs'
import {simulate} from '../src/shell/mechanism-rules.mjs'

const entry={name:'潮鸣',kind:'mechanism',line:1,end:3,fields:[],parts:[]}
const one={line:2,origin:'explicit',quote:'若有潮声且有星光，那么抽1张牌。',trigger:'',
  condition:{op:'always',keys:[],text:''},actions:['抽1张牌'],cleanup:'',dependencies:[],assets:[]}
const two={...one,line:3,quote:'回合结束时，潮汐大于20%时，恢复1点能量。',trigger:'回合结束时',
  condition:{op:'all',keys:[],text:'潮汐大于20%时'},actions:['恢复1点能量']}
const lines=['潮鸣',one.quote,two.quote]

test('仅凭完整原句补足条件项，保留短语、出处和先后顺序，复核仍用原有校验',()=>{
  const input={...entry,behaviors:[two,one]}
  const original=structuredClone(input)
  const {behaviors,notes}=repairBehaviors(input,lines)
  assert.deepEqual(input,original)
  assert.deepEqual(notes,[])
  assert.deepEqual(behaviors.map(b=>b.quote),lines.slice(1))
  assert.deepEqual(behaviors[0].condition,{op:'all',keys:['有潮声','有星光'],text:'若有潮声且有星光'})
  assert.deepEqual(behaviors[1].condition,{...two.condition,keys:['潮汐大于20%时']})
  assert.ok(behaviors.every(b=>behaviorInExcerpt(b,1,lines)))
  assert.equal(simulate(behaviors[0],{有潮声:true,有星光:false}).value,false)
  assert.equal(simulate(behaviors[0],{有潮声:true,有星光:true}).value,true)
  const doc={id:'a',content:lines.join('\n')}
  const rows=rulesForItem(doc,{...entry,docId:'a',excerpt:doc.content,behaviors})
  assert.deepEqual(rows.map(r=>r.condition),behaviors.map(b=>b.condition))
})

test('同一行多个时机独立保留，单条格式、顺序、外部引用或条件失败均不影响其他行为',()=>{
  const a={...one,quote:'战斗开始时，抽1张牌，获得【星光】。',trigger:'战斗开始时',actions:['抽1张牌','获得【星光】']}
  const b={...one,quote:'若有潮声且有星光那么抽1张牌。'}
  const body=[entry.name,a.quote+b.quote,'没有动作']
  const bad=[{...a,id:'author'},{...a,actions:[...a.actions].reverse()},{...a,dependencies:['星']},
    {...a,assets:['虚构图标']},{...b,line:3},{...b,quote:'抽1张牌。'},null,
    {...b,condition:{op:'all',keys:[],text:'有星光'}},{...b,condition:{op:'all',keys:[],text:'未出现'}}]
  const {behaviors,notes}=repairBehaviors({...entry,behaviors:[b,...bad,a]},body)
  assert.deepEqual(behaviors.map(v=>v.quote),[a.quote,b.quote])
  assert.equal(notes.length,bad.length)
  assert.ok(notes.every(v=>typeof v==='string'&&!v.includes('虚构图标')))
})

test('模糊分支、成对素材、截断条件、排除区和跨条目不得借修复改变含义',()=>{
  for(const quote of ['若有潮声或有星光，那么抽1张牌。','若有潮声且有星光，那么抽1张牌，否则不抽。','若两张素材都有消耗，那么抽1张牌。',
    '若拥有【潮且明】且有星光，那么抽1张牌。','若有潮声且有星光，那么抽1张牌。若有月光，获得格挡。']){
    const {behaviors,notes}=repairBehaviors({...entry,behaviors:[{...one,quote}]},[entry.name,quote,''])
    assert.deepEqual(behaviors,[],quote)
    assert.equal(notes.length,1)
  }
  const doc=['~~~',one.quote,'~~~',entry.name,two.quote]
  assert.deepEqual(repairBehaviors({...entry,behaviors:[one,{...two,line:5}]},doc).behaviors,[])
})

test('条件紧接动作时只能沿用完整的条件短语，否定条件和其他前置要求不能截掉',()=>{
  const text='潮汐大于120%时'
  const quote=text+'进入潮鸣状态。'
  const b={...one,quote,actions:['进入潮鸣状态'],condition:{op:'all',keys:[],text}}
  const result=(row,raw=row.quote)=>repairBehaviors({...entry,behaviors:[row]},[entry.name,raw,''])
  assert.deepEqual(result(b).behaviors[0]?.condition,{op:'all',keys:[text],text})
  assert.deepEqual(result({...b,trigger:text}).behaviors[0]?.condition,{op:'all',keys:[text],text})
  const shortened=text.slice(0,-1)
  assert.deepEqual(result({...b,condition:{...b.condition,text:shortened}}).behaviors[0]?.condition.keys,[shortened])
  assert.deepEqual(result(b,'除非'+quote).behaviors,[])
  assert.deepEqual(result(b,'并非'+quote).behaviors,[])
  assert.deepEqual(result({...b,quote:text+'且有星光，进入潮鸣状态。'}).behaviors,[])
  assert.deepEqual(result({...b,quote:text+'，且有星光，那么进入潮鸣状态。'}).behaviors,[])
  assert.deepEqual(result({...b,quote:text+'，有星光时，进入潮鸣状态。'}).behaviors,[])
})

test('按宿主限定的事件片段、单行范围及排除区过滤',()=>{
  const excerpt=[]
  excerpt[1]=lines[1]
  const e={...entry,kind:'events',behaviors:[one,two]}
  const {behaviors,notes}=repairBehaviors(e,lines,{start:1,excerpt,excluded:[false,false,false]})
  assert.deepEqual(behaviors.map(b=>b.line),[2])
  assert.equal(notes.length,1)
  assert.deepEqual(repairBehaviors(e,lines,{start:2,excerpt:['抽1张牌。']}).behaviors,[])
  assert.deepEqual(repairBehaviors(e,lines,{excluded:[false,true,true]}).behaviors,[])
})

test('跨段仅列明确提及同名机制的原文行，保留原始空白，不吸收其他主体、近似名和废案',()=>{
  const lines=['进度大于120%时进入潮鸣状态。','潮鸣状态','持续2回合。','  天气、地形不吃潮鸣状态。  ',
    '基础灵力消耗为2，实际为0，不受潮鸣状态影响。','清除【潮鸣状态】。','获得【大潮鸣状态】。','进入潮鸣状态机。','进入大潮鸣状态。',
    '### 其他','详见上一段。','~~~','获得潮鸣状态。','~~~','## 废案','退出潮鸣状态。']
  assert.deepEqual(relatedRuleLines('潮鸣状态',lines,2,3),[1,4,5,6].map(line=>({line,text:lines[line-1]})))
  assert.deepEqual(relatedRuleLines('',lines,2,3),[])
  assert.deepEqual(relatedRuleLines('潮鸣状态',lines,0,1),[])
})
