import {checkedFlow,flowHost,methods,needsEnemy} from './shell/flow-model.mjs'
import {resourceRefs,distinctStatus,validPower} from './shell/flow-status.mjs'
import {flowCode,resourcePlayGate} from './shell/flow-code.mjs'

const reserved=new Set([
 ...Object.values(methods),'IsPlayable','IsMutable','Type','Amount','StackType','Rarity','Owner','GainsBlock','MaxUpgradeLevel',
 'Pool','PoolAttribute','RegisterCard','RegisterRelic','RegisterPower',
 'RegisterCardAttribute','RegisterRelicAttribute','RegisterPowerAttribute',
 'PowerType','PowerStackType','CardType','CardRarity','RelicRarity','TargetType',
 'CustomCardModel','CustomRelicModel','CustomPowerModel','ModCardTemplate','ModRelicTemplate','ModPowerTemplate'
])
const rarities=['Common','Uncommon','Rare']
function validateOptions(host,options){
 const fields=host==='CardModel'?['cost','cardType','rarity']:host==='PowerModel'?['powerType']:['rarity']
 if(!options||typeof options!=='object'||Array.isArray(options)||
    Object.keys(options).length!==fields.length||!fields.every(k=>Object.hasOwn(options,k)))
  throw Error('请核对当前类的生成选项。')
 if(host==='PowerModel'){
  if(!['Buff','Debuff'].includes(options.powerType))throw Error('请选择增益或减益。')
  return
 }
 if(!rarities.includes(options.rarity))throw Error('请选择有效稀有度。')
 if(host==='CardModel'){
  if(!Number.isInteger(options.cost)||options.cost<0||options.cost>9)throw Error('卡牌费用应为 0–9 的整数。')
  if(!['Attack','Skill','Power'].includes(options.cardType))throw Error('请选择有效卡牌类型。')
 }
}

// Keep the direct base name and the literal constructor target visible to
// the same Roslyn checks used for later method edits.
export function renderFlowClass({library,namespace,name,flows,options}){
 if(library!=='base'&&library!=='ritsu')throw Error('仅支持 BaseLib 和 RitsuLib。')
 if(typeof name!=='string'||!/^[A-Za-z_]\w{0,79}$/.test(name)||reserved.has(name)||
    typeof namespace!=='string'||!namespace||!namespace.split('.').every(x=>x.length<=80&&!reserved.has(x))||
    !validPower(namespace+'.'+name))throw Error('请检查类名与命名空间的长度、保留字或命名冲突。')
 if(!Array.isArray(flows)||!flows.length||flows.length>3)throw Error('请选择 1–3 条已保存的编排。')
 const rules=Array.from(flows,checkedFlow)
 const host=flowHost[rules[0].trigger]
 if(rules.some(f=>flowHost[f.trigger]!==host))throw Error('只可合并同一宿主的编排。')
 const hooks=new Set(rules.map(f=>methods[f.trigger]))
 if(hooks.size!==rules.length)throw Error('同名方法只能生成一次，请先合并相同触发时机的步骤。')
 if(rules.some(f=>distinctStatus(f).some(s=>s.power===namespace+'.'+name)))
  throw Error('新类不能同时作为编排依赖的状态。')
 if(rules.some(f=>resourceRefs(f).includes(namespace+'.'+name)))throw Error('新类不能同时作为编排依赖的资源。')
 validateOptions(host,options)
 const base=library==='base'
 const kind=host.slice(0,-'Model'.length)
 const imports=['MegaCrit.Sts2.Core.Entities.'+kind+'s']
 if(base){
  imports.push('BaseLib.Abstracts')
  if(kind!=='Power')imports.push('BaseLib.Utils')
 }else imports.push('STS2RitsuLib.Interop.AutoRegistration','STS2RitsuLib.Scaffolding.Content')
 const lines=[...imports.map(ns=>'using '+ns+';'),'','namespace '+namespace+';','']
 if(kind==='Power'){
  if(!base)lines.push('[RegisterPower]')
 }else{
  const pool=kind==='Card'?'CardPools.ColorlessCardPool':'RelicPools.SharedRelicPool'
  lines.push('['+(base?'Pool':'Register'+kind)+'(typeof(global::MegaCrit.Sts2.Core.Models.'+pool+'))]')
 }
 const parent=base?'Custom'+host:'Mod'+kind+'Template'
 lines.push('public sealed class '+name+' : '+parent,'{')
 if(kind==='Card'){
  const steps=rules[0].steps
  const target=steps.some(needsEnemy)?'AnyEnemy':'Self'
  lines.push('    public '+name+'() : base('+options.cost+', CardType.'+options.cardType+', CardRarity.'+options.rarity+', TargetType.'+target+', true) {}',
   '    public override int MaxUpgradeLevel => 0;')
  const gate=resourcePlayGate(rules[0])
  if(gate)lines.push('    '+gate)
  if(steps.some(s=>s.action==='block'))lines.push('    public override bool GainsBlock => true;')
 }else if(kind==='Relic'){
  lines.push('    public override RelicRarity Rarity => RelicRarity.'+options.rarity+';')
 }else{
  lines.push('    public override PowerType Type => PowerType.'+options.powerType+';',
   '    public override PowerStackType StackType => PowerStackType.Counter;')
 }
 for(const f of rules)lines.push('',...flowCode(f).split('\n').map(line=>line?'    '+line:''))
 return [...lines,'}',''].join('\n')
}
