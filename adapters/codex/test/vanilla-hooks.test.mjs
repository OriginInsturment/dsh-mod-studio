import test from 'node:test'
import assert from 'node:assert/strict'
import {indexHooks} from '../src/vanilla-hooks.mjs'

const file=(name,text)=>({path:'code/MegaCrit/sts2/Core/'+name+'.cs',text})

test('按方法列出调用，保留重复调用、分支、异步、行号，排除注释和字符串',()=>{
  const files=[
    file('Models/CardModel',[
      'class CardModel {',
      ' public async Task OnPlayWrapper() {',
      '   // Hook.Fake();',
      '   string text = @"Hook.Fake();"; /* Hook.Fake(); */',
      '   if (live) { await Hook.BeforeCardPlayed(); }',
      '   await Hook.AfterCardPlayed(); Hook.AfterCardPlayed();',
      ' }',
      ' public bool CanPlay() => Hook.ShouldPlay();',
      '}'
    ].join('\r\n')),
    file('Hooks/Hook',[
      'public static class Hook {',
      ' public static async Task AfterCardPlayed() {',
      '   foreach (var x in IterateCombatHookListeners(state)) { await x.AfterCardPlayed(); }',
      '   foreach (var x in IterateCombatHookListeners(state)) { await x.AfterCardPlayedLate(); }',
      ' }',
      ' public static Task BeforeCardPlayed() => Task.CompletedTask;',
      ' public static bool ShouldPlay() => true;',
      '}'
    ].join('\n')),
    file('Models/AbstractModel','class AbstractModel { public virtual Task AfterCardPlayedLate() {} }')
  ]
  const result=indexHooks(files)
  assert.deepEqual(indexHooks([...files].reverse()),result)
  const play=result.rows.find(row=>row.name.includes('OnPlayWrapper'))
  assert.equal(play.group,'常用流程')
  assert.deepEqual(play.links.map(link=>link.line),[5,6,6])
  assert.match(play.links[0].label,/条件.*await.*BeforeCardPlayed/)
  assert.equal(result.stats.definitions,3)
  assert.equal(result.stats.calls,4)
  assert.equal(result.stats.flows,2)
  assert.equal(result.stats.unresolved,0)
  const hook=result.rows.find(row=>row.name==='Hook.AfterCardPlayed')
  assert.deepEqual(hook.links.filter(link=>link.path===files[1].path).map(link=>link.line),[3,4])
  assert.ok(hook.links.some(link=>link.path===files[2].path && link.label.includes('AfterCardPlayedLate')))
  assert.equal(hook.links.filter(link=>link.path===files[0].path).length,2)
  assert.ok(result.warnings.some(s=>s.includes('静态')))
})

test('记录阶段参数、内部方法、异步汇合和监听器入口',()=>{
  const files=[
    file('Hooks/Hook',[
      'public static class Hook {',
      ' public static decimal ModifyDamage() { return ModifyDamageInternal(); }',
      ' private static decimal ModifyDamageInternal() {',
      '   if (enabled) { return item.ModifyDamageCap(); } return 0;',
      ' }',
      ' public static async Task BeforeSideTurnEnd() {',
      '   Task task = item.BeforeSideTurnEndEarly();',
      '   await Task.WhenAll(tasks);',
      ' }',
      '}'
    ].join('\n')),
    file('Commands/CreatureCmd','class CreatureCmd { public static Task<int> Damage() { foreach (var x in targets) { Hook.ModifyDamage(ModifyDamageHookType.All); } } }'),
    file('Combat/CombatState','class CombatState { public IEnumerable<AbstractModel> IterateHookListeners() { list.AddRange(creature.Powers); yield return item; } }')
  ]
  const {rows,stats}=indexHooks(files)
  assert.equal(stats.definitions,2)
  assert.equal(stats.listeners,1)
  assert.match(rows.find(row=>row.name.includes('CreatureCmd.Damage')).links[0].label,/循环.*ModifyDamageHookType.All/)
  const damage=rows.find(row=>row.name==='Hook.ModifyDamage')
  assert.ok(damage.links.some(link=>link.line===4 && /条件.*ModifyDamageCap/.test(link.label)))
  const turn=rows.find(row=>row.name==='Hook.BeforeSideTurnEnd')
  assert.match(turn.links[0].label,/Task.*Early/)
  assert.match(turn.links[1].label,/WhenAll/)
  assert.ok(rows.some(row=>row.group==='监听器顺序' && row.links.some(link=>/Powers/.test(link.label))))
})

test('缺少定义时只提供已见调用，报告盲区，不读取文件',()=>{
  const {rows,stats,warnings}=indexHooks([file('Commands/CardCmd','class CardCmd { public void Play() { Hook.\nAfterX(); } }')])
  assert.equal(stats.unresolved,1)
  assert.equal(rows.length,1)
  assert.match(rows[0].links[0].label,/AfterX/)
  assert.ok(warnings.some(s=>s.includes('定义')))
  assert.deepEqual(indexHooks([]).rows,[])
})

test('构造函数中的匿名函数不吞掉后续方法，识别元组返回值、默认参数与 for 循环',()=>{
  const source=[
    'class CardModel {',
    ' public CardModel() : this(() => Task.CompletedTask) {}',
    ' public async Task<(int, int)> SpendResources(bool use = true) {',
    '   for (int i=0; i<2; i++) {',
    '     if (use && Hook.ShouldPay()) { await Hook.AfterPay(); }',
    '   }',
    ' }',
    '}'
  ].join('\n')
  const {rows}=indexHooks([file('Models/CardModel',source)])
  assert.equal(rows.length,1)
  assert.equal(rows[0].name,'CardModel.SpendResources')
  assert.equal(rows[0].line,3)
  assert.match(rows[0].links[1].label,/条件.*循环.*await.*AfterPay/)
})
