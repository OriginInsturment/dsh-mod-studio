import test from 'node:test'
import assert from 'node:assert/strict'
import {coverage,behaviorRows} from '../src/behavior-coverage.mjs'
import {localBehavior} from '../src/shell/local-behavior.mjs'

test('空钩子编译通过仍待实现',()=>{
  assert.equal(coverage({expected:true,body:'stub',compiled:true,played:false}),'待实现')
  assert.equal(coverage({expected:true,body:'changed',compiled:true,played:false}),'待实测')
  assert.equal(coverage({expected:true,body:'missing',compiled:true,played:true}),'待实现')
  assert.equal(coverage({expected:true,body:'uncertain',compiled:true,played:true}),'待核对')
  assert.equal(coverage({expected:true,body:'changed',compiled:false,played:false}),'待编译')
  assert.equal(coverage({expected:true,body:'changed',compiled:true,played:true}),'已实测')
})

const card=(body,upgrade='')=>'class Card { protected override async Task OnPlay() { '+body+' } protected override void OnUpgrade() { '+upgrade+' } }'
const local=(generated,before=null)=>localBehavior({type:before?'update':'create',path:'Card.cs',before,generated})
test('本地预览区分跳过、冲突、仅文案和缺少源码',()=>{
  assert.match(localBehavior({type:'conflict',reason:'base-potion-manual'}).reason,/框架/)
  assert.match(localBehavior({type:'conflict',reason:'user-edited',generated:card('Play();')}).reason,/冲突/)
  assert.match(localBehavior({section:'localization',path:'cards.json'}).reason,/描述/)
  assert.equal(localBehavior({type:'update',path:'Card.cs'}).status,'待核对')
  assert.equal(localBehavior({type:'remove',path:'Card.cs'}).status,'待核对')
})
test('本地模板只比较钩子，忽略字符串中的假代码、注释和空升级',()=>{
  for(const body of ['','/* Gain(); */','await Task.CompletedTask;','// Play();\nreturn;'])
    assert.equal(local(card(body,'Modify();')).body,'stub')
  assert.equal(local('class Card { string Text => "void OnPlay() { Gain(); }"; }').body,'missing')
  assert.equal(local(card('await CreatureCmd.GainBlock(Owner,3);','// TODO: upgrade\n')).body,'changed')
  assert.equal(local(card('Gain(); // note\n'),card('Gain();')).body,'uncertain')
  assert.equal(local(card('Gain(); await Task.CompletedTask;'),card('Gain();')).body,'uncertain')
  assert.equal(local(card('SetDescription("new");')).body,'uncertain')
  assert.equal(local(card('Gain(); Description="new";'),card('Gain();')).body,'uncertain')
  assert.equal(local(card('Gain();'),card('await Task.CompletedTask;')).body,'changed')
  assert.equal(local('class Relic { public override Task AfterObtained() => Task.CompletedTask; }').body,'stub')
  assert.equal(local('class Card { void OnPlay() { Draw(); } }').body,'uncertain')
})

const windows={skip:process.platform!=='win32'}
function fixture(entries){
  const items=[],stages=[],changes=[]
  for(const [n,{before='class Card {}',after,rules=1,kind='cards'}] of entries.entries()){
    const id='i'+n,file=id+'.cs',ruleIds=Array.from({length:rules},(_,i)=>id+'-'+i)
    items.push({id,kind,name:'雾灯'+n,files:[file],ruleIds})
    stages.push({ids:[id],files:[{file,before,base:before??'class Card {}'}],materials:ruleIds.map(key=>({
      label:'#1 · 雾灯'+n+' · 第 2 行 · 打出时',
      text:JSON.stringify({id:key,source:{line:2,quote:'抽一张牌'},decision:{op:'always',note:'保留效果'}})
    }))})
    if(after)changes.push({file,before:before??'',creating:before===null,after,ruleIds})
  }
  return {plan:{items,stages},proposal:{changes,compileStatus:'passed',played:true}}
}
test('Roslyn 区分空钩子、无方法、仅描述、未变的旧逻辑和新逻辑，忽略其他 TODO',windows,async()=>{
  const {plan,proposal}=fixture([
    {after:card('/* Gain(); */ await System.Threading.Tasks.Task.CompletedTask;','Buff();')},
    {after:'class Card { public Task OnPlay() => throw new NotImplementedException(); }'},
    {after:'class Card { public string Description => "抽一张牌"; }'},
    {after:'class Card { public Card(){} }'},
    {before:card('Hit();'),after:card('Hit(); // TODO: verify\n')},
    {before:card('Hit();'),after:card('Hit(); Draw();','// TODO: upgrade\n')},
    {before:null,kind:'mechanism',after:'class Card { public static bool Merge(bool a,bool b)=>a||b; }'},
    {after:'class Card { void OnPlay(){ if (true) return; } }'},
    {after:'class Card { void OnPlay(){ Broken('},
    {after:'class Card { public Task OnPlay()=>Task.CompletedTask; }'},
    {after:card('return;')},
    {before:card('Draw();'),after:card('Draw();','Apply();')},
    {after:card('await PlayerCmd.Draw();')},
    {after:'class Card { string GetDescription() => "Draw()"; }'},
    {before:card('Gain();'),after:card('Gain(); await Task.CompletedTask;')},
    {before:card('Gain();'),after:card('Gain(); Description="new";')},
    {before:card('Gain();'),after:card('Gain(); SetDescription("new");')},
    {before:card('Gain();'),after:card('Gain(); void NeverCalled(){ Draw(); }')},
    {before:card('Say("before");'),after:card('Say("after");')},
    {after:'class Card { private void Unused() { Draw(); } }'},
  ])
  const rows=await behaviorRows(plan,proposal)
  assert.deepEqual(rows.map(r=>r.body),[
    'stub','stub','missing','missing','uncertain','changed','changed','uncertain',
    'uncertain','stub','stub','uncertain','changed','missing',
    'uncertain','uncertain','uncertain','uncertain','uncertain','uncertain'
  ])
  assert.match(rows[2].reason,/描述/)
  assert.match(rows[3].reason,/方法/)
  assert.equal(rows[5].status,'待实测')
  assert.ok(rows.every(r=>r.compiled&&r.played===false))
})
test('只取已返回阶段，逐项关联规则和文件，缺证、共享或多规则均不夸大覆盖',windows,async()=>{
  const {plan,proposal}=fixture([
    {rules:2,after:card('Draw();')},{after:card('Heal();')},{after:card('Draw();')},
    {after:card('Draw();')},{after:card('Draw();')},{}
  ])
  proposal.changes[1].ruleIds=['unrelated']
  plan.stages[2].materials=[]
  proposal.changes[3].before='class Card { void Stale(){} }'
  proposal.compileStatus='skipped'
  const rows=await behaviorRows(plan,proposal)
  assert.deepEqual(rows.map(r=>r.id),['i0','i1','i2','i3','i4'])
  assert.equal(rows[0].rules.length,2)
  assert.match(rows[0].rules[0],/抽一张牌.*保留效果/)
  assert.deepEqual(rows[0].files,['i0.cs'])
  assert.deepEqual(rows.map(r=>r.status),['待核对','待核对','待核对','待核对','待编译'])
  assert.ok(rows.every(r=>!r.compiled&&!r.played))
})
test('共用文件不按归属推断覆盖，多个文件的空钩子不会被其他改动掩盖',windows,async()=>{
  const {plan,proposal}=fixture([{after:card('Gain();')},{after:card('Draw();')},{after:card('')}])
  const [a,b,c]=plan.items
  b.files=a.files
  const [s,t,u]=plan.stages
  s.ids.push(b.id)
  s.materials.push(...t.materials)
  plan.stages=[s,u]
  proposal.changes.splice(1,1)
  proposal.changes[0].ruleIds=[...a.ruleIds,...b.ruleIds]
  assert.deepEqual((await behaviorRows(plan,proposal)).map(r=>r.status),['待核对','待核对','待实现'])
  a.files=[...a.files,...c.files]
  plan.stages=[{...s,ids:[a.id],files:[...s.files,...u.files]}]
  for(const change of proposal.changes)change.ruleIds=a.ruleIds
  const [row]=await behaviorRows(plan,proposal)
  assert.equal(row.status,'待核对')
  assert.match(row.reason,/多个目标/)
  assert.deepEqual(row.gaps,['i2.cs'])
  assert.match(row.reason,/i2\.cs.*钩子为空/)
})
test('默认私有的方法不推断调用，缺口仅列可定位的待实现文件',windows,async()=>{
  const {plan,proposal}=fixture([
    {after:'class Card { void Unused() { Draw(); } }'},
    {after:'class Card { static bool Unused(bool a,bool b) => a || b; }'},
    {after:'class Card { internal static bool Merge(bool a,bool b) => a || b; }'},
    {after:card('Draw();')},
    {after:'class Card { int Value; }'},
    {after:'class Card { public string Description => "抽牌"; }'},
    {after:card('return;')}
  ])
  const rows=await behaviorRows(plan,proposal)
  assert.deepEqual(rows.map(row=>row.status),['待核对','待核对','待实测','待实测','待实现','待实现','待实现'])
  assert.deepEqual(rows.map(row=>row.gaps),[[],[],[],[],['i4.cs'],['i5.cs'],['i6.cs']])
  const item=plan.items[3]
  item.files=plan.items.slice(3).flatMap(i=>i.files)
  plan.stages[3].files=plan.stages.slice(3).flatMap(s=>s.files)
  plan.stages.length=4
  for(const change of proposal.changes.slice(3))change.ruleIds=item.ruleIds
  const mixed=(await behaviorRows(plan,proposal)).at(-1)
  assert.deepEqual(mixed.gaps,['i4.cs','i5.cs','i6.cs'])
  assert.match(mixed.reason,/i4\.cs.*方法.*i5\.cs.*描述.*i6\.cs.*占位/s)
  assert.doesNotMatch(mixed.reason,/i3\.cs/)
})
test('同一文件逐个核对已知钩子，即使有 OnPlay 也要列出其他空钩子，跳过私有辅助方法',windows,async()=>{
  const active='public override void AfterTurnStart() { Draw(); }'
  const play='protected override void OnPlay() { Gain(); }'
  const empty='public override Task AfterCombatStart() => Task.CompletedTask;'
  const helper='private void Helper() {} private void BeforeTurnStart() {} void OnUse() {}'
  const entries=[
    empty+active,play+empty+active,empty+play+'public void BeforeTurnStart() { return; }',
    active+helper,play+helper,helper,'void OnPlay() {}','public void AfterDebug() {}'
  ].map(code=>({after:'class Card { '+code+' }'}))
  const {plan,proposal}=fixture(entries)
  const rows=await behaviorRows(plan,proposal)
  assert.deepEqual(rows.map(row=>row.gaps),[['i0.cs'],['i1.cs'],['i2.cs'],[],[],[],[],[]])
  assert.deepEqual(rows.map(row=>row.body),['stub','stub','stub','changed','changed','uncertain','uncertain','uncertain'])
  for(const [i,row] of rows.slice(0,3).entries()){
    assert.match(row.reason,/AfterCombatStart/)
    assert.doesNotMatch(row.reason,/AfterTurnStart|OnPlay/)
    assert.equal(local(entries[i].after).body,'stub')
    assert.match(local(entries[i].after).reason,/AfterCombatStart/)
  }
  assert.match(rows[2].reason,/BeforeTurnStart/)
  for(const entry of entries.slice(3))assert.notEqual(local(entry.after).body,'stub')
})
