// Power names in saved data are type references, never arbitrary expressions.
export const gamePowers=Object.freeze({StrengthPower:'力量',DexterityPower:'敏捷',WeakPower:'虚弱',VulnerablePower:'易伤',FrailPower:'脆弱',PoisonPower:'中毒'})
export const resourceActions={gainResource:'获得资源',spendResource:'消耗资源',switchResource:'切换资源槽'}
export const isResource=a=>typeof a==='string'&&Object.hasOwn(resourceActions,a)
export const resourceRefs=flow=>[...new Set(flow.steps.filter(s=>isResource(s.action)).map(s=>s.resource))]
export const resourceEntry=(catalog,type)=>catalog.find(x=>x.kind==='resource'&&!x.invalid&&x.type===type)
export function checkResources(flow,catalog,currentFile){
 for(const s of flow.steps){
  if(!isResource(s.action))continue
  const entry=resourceEntry(catalog,s.resource)
  if(!entry?.spec)throw Error('未找到资源遗物 '+(s.resource||'')+'。请先创建资源并刷新机制库。')
  if(currentFile&&entry.file===currentFile)throw Error('请在其他类中引用资源遗物。')
  if(s.slot>=entry.spec.slots.length)throw Error('所选资源槽已失效，请重新选择。')
 }
}
export const powerActions={applyPower:'施加状态',reducePower:'减少层数',removePower:'移除状态',tickPower:'递减持续时间'}
export const isPower=action=>typeof action==='string'&&Object.hasOwn(powerActions,action)
export const noAmount=action=>action==='removePower'||action==='tickPower'
export const foe=s=>isPower(s.action)&&s.recipient==='enemy'
export const gamePower=type=>typeof type==='string'&&Object.hasOwn(gamePowers,type)
const reserved=new Set(('abstract as base bool break byte case catch char checked class const continue decimal default delegate do double else enum event explicit extern false finally fixed float for foreach goto if implicit in int interface internal is lock long namespace new null object operator out override params private protected public readonly ref return sbyte sealed short sizeof stackalloc static string struct switch this throw true try typeof uint ulong unchecked unsafe ushort using virtual void volatile while global dynamic var record required file scoped nint nuint __arglist __makeref __reftype __refvalue').split(' '))
export function validPower(type){
 return gamePower(type)||typeof type==='string'&&type.length<=180&&type.includes('.')&&!/^(?:MegaCrit|BaseLib|STS2RitsuLib|Godot|System)\./i.test(type)&&type.split('.').every(x=>/^[A-Za-z_]\w*$/.test(x)&&!reserved.has(x))
}
export const powerLabel=type=>gamePower(type)?gamePowers[type]:type
export const keyOfStatus=s=>s.recipient+':'+s.power
export const targetLabel=r=>r==='enemy'?'敌人':'自身'
export const statusTitle=s=>targetLabel(s.recipient)+' · '+powerLabel(s.power)
export const readsStatus=s=>s.basis==='powerLevel'||s.condition==='powerAtLeast'
export const readRef=s=>({recipient:s.readRecipient,power:s.readPower})
export function distinctStatus(flow){
 const map=new Map()
 for(const s of flow.steps){
  if(readsStatus(s)&&validPower(s.readPower))map.set(keyOfStatus(readRef(s)),readRef(s))
  if(isPower(s.action)&&validPower(s.power))map.set(keyOfStatus(s),s)
 }
 return [...map.values()]
}
export function checkRefs(flow,catalog,currentFile){
 checkResources(flow,catalog,currentFile)
 for(const s of distinctStatus(flow)){
  if(gamePower(s.power))continue
  const match=catalog.find(x=>x.kind!=='resource'&&x.type===s.power)
  if(!match)throw Error('未找到可用的计数状态 '+s.power+'。请先生成并同步状态文件，刷新机制库后重新选择。')
  if(currentFile&&match.file===currentFile)throw Error('本条编排不能按类型操作自身状态。递减自身请用状态预设的持续时间。')
 }
}
export function validateInitial(map){
 if(!map||typeof map!=='object'||Array.isArray(map)||Object.keys(map).length>32)throw Error('初始状态最多 32 项。')
 const result={}
 for(const [key,v] of Object.entries(map)){
  const [recipient,type,...extra]=key.split(':')
  const n=typeof v==='string'&&/^\d{1,4}$/.test(v)?Number(v):v
  if(extra.length||!['self','enemy'].includes(recipient)||!validPower(type)||!Number.isInteger(n)||n<0||n>9999)throw Error('初始状态层数需为 0–9999 的整数。')
  result[key]=n
 }
 return result
}
export const linkedField=key=>({'self:StrengthPower':'strength','self:DexterityPower':'dex','self:WeakPower':'weak','self:FrailPower':'frail','enemy:VulnerablePower':'vulnerable'})[key]
export function startStatus(f,start){
 const levels={},skip=new Set()
 for(const s of distinctStatus(f)){
  const key=keyOfStatus(s),linked=linkedField(key)
  const amount=start.initialPowers?.[key]??Number(linked?start[linked]:0)
  levels[key]=amount
  if(start.skipTicks?.[key]&&amount>0)skip.add(key)
 }
 return {levels,skip}
}
export function combatField(state,key){
 const attr=linkedField(key)
 return state.levels[key]??state[attr]
}
export function changeStatus(s,state,value,ending,events,catalog){
 const key=keyOfStatus(s),old=state.levels[key],label=statusTitle(s)
 if(foe(s)&&!state.enemyHp){events.push('无存活目标，跳过状态操作');return false}
 if(ending&&s.action!=='removePower'){events.push('战斗收尾，不再改变层数');return false}
 if(s.action!=='applyPower'&&!old){events.push(label+' 不存在，跳过');return false}
 if(s.action==='tickPower'&&state.skip.delete(key)){events.push(label+' 跳过本次持续时间递减');return true}
 const next=s.action==='applyPower'?old+value:s.action==='removePower'?0:Math.max(0,old-(s.action==='tickPower'?1:value))
 if(!old&&s.action==='applyPower'&&s.recipient==='self'&&(['WeakPower','VulnerablePower','FrailPower','PoisonPower'].includes(s.power)||catalog.some(x=>x.kind!=='resource'&&x.type===s.power&&x.powerType==='Debuff')))state.skip.add(key)
 if(!next)state.skip.delete(key)
 state.levels[key]=next
 events.push(label+' '+old+' → '+next+(next?'':'（移除）'))
 return true
}
const powerType=p=>'global::'+(gamePower(p)?'MegaCrit.Sts2.Core.Models.Powers.':'')+p
export function readLevelCode(s){
 const target=s.readRecipient==='enemy'?'flowTarget':'self'
 const amount=target+'.GetPower(global::MegaCrit.Sts2.Core.Models.ModelDb.Power<'+powerType(s.readPower)+'>().Id)?.Amount ?? 0'
 const positive='global::System.Math.Max(0, '+amount+')'
 return target==='self'?positive:'cardPlay.Target is { IsAlive: true, IsEnemy: true } flowTarget ? '+positive+' : 0'
}
export function statusCode(s,trigger){
 const type=powerType(s.power)
 const cmd='global::MegaCrit.Sts2.Core.Commands.PowerCmd.'
 const target=foe(s)?'target':'self'
 const tail=', self, '+(trigger==='play'?'this':'null')+');'
 const lines=foe(s)?['if (cardPlay.Target is not { IsAlive: true, IsEnemy: true } target) break;']:[]
 if(s.action==='applyPower')lines.push('await '+cmd+'Apply<'+type+'>(choiceContext, '+target+', amount'+tail)
 else{
  lines.push('var currentPower = '+target+'.GetPower(global::MegaCrit.Sts2.Core.Models.ModelDb.Power<'+type+'>().Id);','if (currentPower is null) break;')
  if(s.action==='reducePower'){
   lines.push('if (currentPower.Amount <= 0) break;',
    'await '+cmd+'ModifyAmount(choiceContext, currentPower, -global::System.Math.Min(amount, currentPower.Amount)'+tail)
  }else if(s.action==='removePower')lines.push('await '+cmd+'Remove(currentPower);')
  else lines.push('await '+cmd+'TickDownDuration(currentPower);')
 }
 return lines
}
