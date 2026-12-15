import test from 'node:test'
import assert from 'node:assert/strict'
import {auditRules,rulesForItem} from '../src/rule-evidence.mjs'
import {checkAnswers,buildPrompt,modelSource,deepSchema,deepGroupSchema,schema,groupSchema} from '../src/ai-document.mjs'
import {deepStage} from '../src/recognition-stages.mjs'
import {pageKey,currentPageKey,recognitionIndex,savePage} from '../src/recognition-cache.mjs'
import {hash} from '../src/review-store.mjs'
import {reviewRows} from '../src/shell/review-model.mjs'
import {scenarios,simulate} from '../src/shell/mechanism-rules.mjs'

test('没有原句的推断不能变成作者决定，错行、过期或不完整来源都要报出',()=>{
  const doc={id:'a',revision:1,content:'领域\r\n结界'}
  const rule={id:'r',source:{docId:'a',revision:1,line:1,quote:'结界'},origin:'explicit'}
  const codes=(source,origin)=>auditRules([doc],[{...rule,source:{...rule.source,...source},origin}]).map(i=>i.code)
  assert.ok(codes({},'explicit').includes('quote-mismatch'))
  assert.ok(codes({quote:''},'inferred').includes('quote-mismatch'))
  assert.ok(codes({line:2,revision:2},'explicit').includes('revision-mismatch'))
  assert.ok(codes({line:2},'inferred').includes('inferred'))
  assert.ok(codes({docId:'z'},'explicit').includes('missing-document'))
})

const quote='战斗开始时，获得【星火】，然后抽1张牌，移除【星火】。'
const doc={id:'a',revision:2,title:'草稿',content:'星灯\r\n'+quote+'\r\n战斗结束时，恢复1点生命。'}
const behavior={line:2,quote,origin:'explicit',trigger:'战斗开始时',condition:{op:'always',text:'',keys:[]},
  actions:['获得【星火】','抽1张牌'],cleanup:'移除【星火】',dependencies:['星火'],assets:[]}
const entry={name:'星灯',kind:'relics',line:1,end:3,parts:[],fields:[]}
const answer=(b,deep=true)=>checkAnswers([doc],{items:[{...entry,behaviors:[b]}]},deep)[0]

test('深度专用 schema 同时覆盖单篇与多篇，保留旧回传并核实行为、脚注和次序',()=>{
  for(const [deep,base,docs] of [[deepSchema,schema,doc],[deepGroupSchema,groupSchema,[doc]]]){
    const item=s=>(s.properties.documents?.items??s).properties.items.items
    assert.equal(item(base).properties.behaviors,undefined)
    assert.ok(!item(deep).required.includes('behaviors'))
    for(const previous of [[{}],[{},{}]]){
      const step=deepStage({schema:deep,prompt:buildPrompt(docs,'',true)},previous)
      assert.ok(item(step.schema).properties.behaviors)
      assert.match(step.prompt,/behaviors/)
    }
  }
  assert.ok(!answer(behavior,false).parsed)
  const [legacy]=checkAnswers([doc],{items:[entry]},true)
  assert.ok(!Object.hasOwn(legacy.parsed.items[0],'behaviors'))
  const item=answer(behavior).parsed.items[0]
  assert.deepEqual(item.behaviors,[behavior])
  assert.ok(modelSource(doc,item,new Map(),[item]).source)
  const [r]=rulesForItem(doc,item)
  assert.deepEqual(r.source,{docId:'a',revision:2,line:2,quote})
  assert.deepEqual(r.actions,['获得【星火】','抽1张牌'])
  assert.deepEqual(r.dependencies,['星火'])
  assert.equal(r.cleanup,'移除【星火】')
  const changed=structuredClone(item)
  changed.behaviors[0].trigger='战斗结束时'
  assert.ok(modelSource(doc,changed,new Map(),[changed]).error)
})

test('拒绝模型伪造身份、作者决定、借用其他行、动作倒序与未提及的依赖',()=>{
  for(const override of [{id:'x'},{decision:'approved'},{origin:'author'},{line:3},{quote:''},
    {actions:['抽1张牌','获得【星火】']},{assets:['伪造图标']},{dependencies:['伪造状态']},
    {condition:{op:'all',keys:['星火'],text:'未出现'}}]){
    assert.ok(!answer({...behavior,...override}).parsed,JSON.stringify(override))
  }
  const other={...entry,name:'新灯',line:4,end:5,behaviors:[{...behavior,line:2}]}
  const [result]=checkAnswers([{...doc,content:doc.content+'\n新灯\n'+quote}],{items:[entry,other]},true)
  assert.deepEqual(result.parsed.items.map(i=>i.name),['星灯'])
})

test('旧版摘录只从确切来源拆出多个时机，条件不明不补分支，标识稳定',()=>{
  const content='星灯\n战斗开始时，获得【星火】；回合结束时，若有余量，抽1张牌。\n战斗结束时，清空【星火】。'
  const d={id:'a',content},item={docId:'a',id:'local',line:1,kind:'relics',name:'星灯',excerpt:content}
  const rules=rulesForItem(d,item)
  assert.deepEqual(rules.map(r=>r.trigger),['战斗开始时','回合结束时','战斗结束时'])
  assert.deepEqual(rules.map(r=>r.source.line),[2,2,3])
  assert.equal(rules[1].condition.op,'unknown')
  assert.deepEqual(rules[0].dependencies,['星火'])
  assert.equal(new Set(rules.map(r=>r.id)).size,3)
  assert.deepEqual(rulesForItem(d,structuredClone(item)),rules)
  assert.deepEqual(rulesForItem({...d,content:'无来源'},item),[])
  assert.deepEqual(rulesForItem({...d,id:'b'},item),[])
  assert.ok(auditRules([{...d,content:content+'\n新段落'}],rules).some(i=>i.code==='revision-mismatch'))
})

test('t4 深度缓存仍可查看，但新识别采用带行为的协议，快速识别缓存不变',()=>{
  const d={id:'a',title:'草稿',content:'星灯',category:'设计'}
  const settings={transport:'desktop',model:'gpt-6.3-astra',effort:'high',instructionHash:''}
  const key='2de953ca4da0f2683a95ef3b6234e7e6a715d944ac0d5806d64b72f7f8a381db'
  const req={settings,mode:'deep',docIds:['a'],inputs:[{docId:'a',key}]}
  const digest=hash([['a','草稿','星灯',undefined]])
  assert.equal(currentPageKey('root','mod',d,req,{docs:[d]}),key)
  assert.equal(currentPageKey('root','mod',d,{...req,key,inputs:undefined},{docs:[d]}),key)
  assert.notEqual(pageKey('root','mod',d,settings,'deep',digest),key)
  assert.equal(pageKey('root','mod',d,settings,'quick',digest),'cee9a338a20048c91eb91f80a18849e6142d970b4cea7a5eb94486a9b5619994')
})

test('核验过的行为在签名缓存、目录和提取复核中一致，设计编号重映射不丢失对应规则',()=>{
  const d={...doc,category:'设计'},workspace={docs:[d],items:[]}
  const settings={transport:'desktop',model:'gpt-6.3-astra',effort:'high',instructionHash:''}
  const digest=hash([['a','草稿',doc.content,undefined]])
  const input={docId:'a',key:pageKey('root','mod',d,settings,'deep',digest)}
  const req={source:'model',modId:'mod',batchId:'model-r',requestId:'r',seq:1,docIds:['a'],sendIds:['a'],mode:'deep',
    settings,inputs:[input],groups:[{groupId:1,docIds:['a']}],pages:[],failures:[]}
  savePage(req,input,1,answer(behavior).parsed)
  req.view={refs:[{docId:'a',requestId:'r',signature:req.pages[0].signature}],designDigest:digest}
  req.signature=hash([req.batchId,req.view.refs,digest])
  const index=recognitionIndex({root:'root',requests:[req]},'mod',workspace)
  assert.equal(index.recognitionStates[0].status,'ready')
  assert.deepEqual(index.outlines[0].items[0].behaviors,[behavior])
  const [row]=reviewRows({workspace,batch:{id:req.batchId,source:'model',seq:1,...index.view(req)}})
  assert.notEqual(row.status,'blocked',row.reason)
  assert.deepEqual(row.item.behaviors,[behavior])
  const saved={...row.item,id:row.designId}
  assert.deepEqual(rulesForItem(d,saved),rulesForItem(d,row.item))
  const quick={...req,mode:'quick',inputs:[{docId:'a',key:pageKey('root','mod',d,settings,'quick',digest)}],pages:[]}
  savePage(quick,quick.inputs[0],1,answer(behavior).parsed)
  quick.view={refs:[{docId:'a',requestId:'r',signature:quick.pages[0].signature}],designDigest:digest}
  quick.signature=hash([quick.batchId,quick.view.refs,digest])
  assert.deepEqual(recognitionIndex({root:'root',requests:[quick]},'mod',workspace).outlines,[])
})

test('同一稿提供条目后才检查覆盖、别名和升级归属，忽略代码示例',()=>{
  const d={id:'a',revision:3,content:'甲\n别名：乙\n甲\n升级后：抽2张牌\n战斗开始时，获得1点能量\n~~~\n战斗结束时，抽3张牌\n~~~'}
  const items=[{id:'x',name:'甲',kind:'cards',docId:'a',line:1,excerpt:'甲\n别名：乙'},
    {id:'y',name:'甲',kind:'cards',docId:'a',line:3,excerpt:'甲'}]
  assert.deepEqual(auditRules([d],[]),[])
  const issues=auditRules([{...d,items}],[])
  for(const [code,line] of [['duplicate-name',3],['alias',2],['upgrade-mismatch',4],['uncovered',5]])
    assert.ok(issues.some(i=>i.code===code&&i.line===line),code)
  assert.ok(!issues.some(i=>i.line>=6))
})

test('条件分支只按原文，不能从双方都有消耗推出单方结论，不能抹去已知条件',()=>{
  const text='两张素材都有消耗时'
  const quote=text+'，继承消耗。'
  const d={id:'a',content:'结合\n'+quote}
  const item={...entry,id:'m',docId:'a',name:'结合',kind:'mechanism',excerpt:d.content}
  const [rule]=rulesForItem(d,item)
  assert.deepEqual(rule.condition,{op:'bothOnly',keys:['素材1','素材2'],text})
  const bad={...behavior,quote,trigger:'',actions:['继承消耗'],cleanup:'',dependencies:[]}
  assert.deepEqual(rulesForItem(d,{...item,behaviors:[bad]}),[])
  const other={...rule,id:'alt',condition:{...rule.condition,op:'any'}}
  const issues=auditRules([d],[rule,{...rule,id:'dup'},other])
  assert.ok(issues.some(i=>i.code==='duplicate-rule'&&i.ruleId==='dup'))
  assert.ok(issues.some(i=>i.code==='conflict'&&i.ruleId==='alt'))
})

test('前置条件和同一行另一时机不能被截成单一无条件动作',()=>{
  const quote='若有余量，战斗开始时，抽1张牌；战斗结束时，清空余量。'
  const d={id:'a',content:'星灯\n'+quote}
  const item={...entry,id:'x',docId:'a',excerpt:d.content}
  const [first,second]=rulesForItem(d,item)
  assert.equal(first.condition.op,'unknown')
  assert.equal(first.condition.text,'若有余量')
  assert.equal(first.trigger,'战斗开始时')
  assert.deepEqual(first.actions,['抽1张牌'])
  assert.equal(second.cleanup,'清空余量')
  const truncated={...behavior,quote:'战斗开始时，抽1张牌',actions:['抽1张牌'],cleanup:'',dependencies:[]}
  assert.deepEqual(rulesForItem(d,{...item,behaviors:[truncated]}),[])
  const joined={...truncated,quote,actions:['清空余量'],condition:{op:'unknown',keys:[],text:'若有余量'}}
  assert.deepEqual(rulesForItem(d,{...item,behaviors:[joined]}),[])
})

test('行为不能把括号内名称拆成部分引用，跨行回传按原文次序排列',()=>{
  assert.ok(!answer({...behavior,dependencies:['星']}).parsed)
  const second={...behavior,line:3,quote:'战斗结束时，恢复1点生命。',trigger:'战斗结束时',actions:['恢复1点生命'],cleanup:'',dependencies:[]}
  const [result]=checkAnswers([doc],{items:[{...entry,behaviors:[second,behavior]}]},true)
  assert.deepEqual(result.parsed.items[0].behaviors,[behavior,second])
})

const single=(body,behaviors)=>{
  const d={id:'a',content:'星灯\n'+body}
  const [result]=checkAnswers([d],{items:[{...entry,end:2,...(behaviors?{behaviors}:{})}]},true)
  const items=result.parsed.items
  const rules=rulesForItem(d,items[0])
  return {rules,issues:auditRules([{...d,items}],rules)}
}
const draw={...behavior,quote:'战斗开始时，抽1张牌',actions:['抽1张牌'],cleanup:'',dependencies:[]}
test('省略明确的触发时机应保留未知，重复和冲突同时标记首条与后续规则',()=>{
  const quote='战斗开始，抽1张牌。'
  const {rules:[rule],issues}=single(quote,[{...draw,quote,trigger:''}])
  assert.equal(rule.condition.op,'unknown')
  assert.ok(issues.some(i=>i.code==='unknown-condition'))
  const d={id:'a',content:'星灯\n'+quote}
  const problems=auditRules([d],[rule,{...rule,id:'repeat'},{...rule,id:'other',actions:['抽1张牌。']}])
  for(const [code,id] of [['duplicate-rule','repeat'],['conflict','other']]){
    assert.deepEqual(problems.filter(i=>i.code===code).map(i=>i.ruleId).sort(),[rule.id,id].sort())
  }
})
test('阈值被截在引文前或混入动作时均保留未知，不跨句借条件',()=>{
  const prefix='生命低于50%时'
  const first=prefix+'，战斗开始时，抽1张牌。'
  const second='战斗开始时，'+prefix+'，抽1张牌。'
  for(const [line,b] of [[first,{...draw,quote:draw.quote+'。'}],
    [second,{...draw,quote:second,actions:[prefix+'，抽1张牌']}]]) {
    const {rules:[rule],issues}=single(line,[b])
    assert.equal(rule.source.quote,line)
    assert.deepEqual(rule.condition,{op:'unknown',keys:[],text:prefix})
    assert.equal(simulate(rule).value,null)
    assert.ok(issues.some(i=>i.code==='unknown-condition'))
  }
  assert.equal(single(prefix+'，恢复生命。'+draw.quote,[draw]).rules[0].condition.op,'always')
})
test('整段原句中只记录第一个动作仍提示遗漏，已列动作或清理不重复提示',()=>{
  for(const tail of ['失去1点生命','移除1层余烬','抽1张牌']){
    const quote=draw.quote+'；'+tail+'。'
    assert.ok(single(quote,[{...draw,quote}]).issues.some(i=>i.code==='uncovered'))
    assert.deepEqual(single(quote,[{...draw,quote,actions:['抽1张牌',tail]}]).issues,[])
    assert.deepEqual(single(quote,[{...draw,quote,cleanup:tail}]).issues,[])
  }
})
test('数值条件不可从空条件变成无条件，旧摘录和深度回传均保留未知并提示',()=>{
  for(const text of ['生命低于50%时','生命≤50%','拥有3层余烬时','护甲不足时']){
    const quote='战斗开始时，'+text+'，抽1张牌。'
    for(const rows of [undefined,[{...draw,quote}]]){
      const {rules:[rule],issues}=single(quote,rows)
      assert.deepEqual(rule.condition,{op:'unknown',keys:[],text})
      assert.equal(simulate(rule).value,null)
      assert.ok(issues.some(i=>i.code==='unknown-condition'))
      assert.deepEqual(rule.actions,['抽1张牌'])
    }
  }
})

test('一行内逐时机检查覆盖，已归属但没有明确时机的动作不应漏掉',()=>{
  const second={...draw,quote:'回合结束时，失去1点生命。',trigger:'回合结束时',actions:['失去1点生命']}
  const line=draw.quote+'；'+second.quote
  for(const [body,rows] of [[line,[draw]],[line,[second]],['抽1张牌。',[]],[draw.quote+'；抽1张牌。',[draw]]]){
    const {issues}=single(body,rows)
    assert.ok(issues.some(i=>i.line===2&&i.code==='uncovered'),JSON.stringify({body,rows}))
  }
  assert.deepEqual(single(line,[draw,second]).issues,[])
  assert.deepEqual(single(draw.quote,[draw]).issues,[])
})

test('领域与结界卡牌同时拥有消耗词条仅证明双真情境，保留原型名称',()=>{
  const text='领域与结界卡牌同时拥有消耗词条'
  const quote='结合时，'+text+'，继承消耗。'
  const condition={op:'bothOnly',keys:['领域牌','结界牌'],text}
  for(const rows of [undefined,[{...draw,quote,trigger:'结合时',actions:['继承消耗'],condition}]]){
    const {rules:[rule]}=single(quote,rows)
    assert.deepEqual(rule.condition,condition)
    assert.deepEqual(scenarios(rule).map(s=>s.value),[null,null,null,true])
  }
})

test('分段事件核对所有阶段，回读后保留第二段选项但不借用中间奖励',()=>{
  const quote='选项二：停泊，获得1点能量。'
  const d={id:'a',content:'仅当有铃铛才能触发：\n起航\n选项一：向前\n桅杆\n额外效果\n仅当起航后出现\n登陆\n'+quote+'\n旁项'}
  const field=(key,value,line)=>({key,value,line})
  const chain={kind:'events',name:'起航',line:2,end:8,fields:[field('stageText','仅当有铃铛才能触发：',1),
    field('option','向前',3),field('stageText','仅当起航后出现',6),field('option','停泊，获得1点能量。',8)],
    parts:[{name:'起航',line:2},{name:'登陆',line:7}]}
  const b={...draw,line:8,quote,trigger:'停泊',actions:['获得1点能量']}
  const answer=behavior=>checkAnswers([d],{items:[{...chain,behaviors:[behavior]}]},true)[0]
  const [item]=answer(b).parsed.items
  assert.ok(modelSource(d,item,new Map(),[item]).source)
  assert.deepEqual(item.behaviorSegments.map(x=>x.line),[1,2,3,6,7,8])
  const saved=JSON.parse(JSON.stringify(item))
  delete saved.modelEvidence
  assert.equal(rulesForItem(d,saved)[0].source.line,8)
  assert.deepEqual(rulesForItem({...d,content:d.content.replace('仅当起航','仅当离开')},saved),[])
  assert.ok(!answer({...b,line:5,quote:'额外效果',trigger:'',actions:['额外效果']}).parsed)
})
