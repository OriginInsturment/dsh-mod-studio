import {actResource,beginResource,turnResource} from './resource-model.mjs'
import {resourceActions,isResource,resourceRefs,resourceEntry,checkResources,gamePower,readsStatus,readRef,powerActions,isPower,noAmount,foe,validPower,statusTitle,distinctStatus,startStatus,changeStatus,combatField,keyOfStatus,validateInitial,linkedField} from './flow-status.mjs'
import {initialCombat,simulateCombat} from './combat-model.mjs'

export const afterPlay=t=>t==='played'||t==='powerPlayed'
export const cardTypes={any:'任意牌',Attack:'攻击牌',Skill:'技能牌',Power:'能力牌'}
export const triggers={played:'遗物 · 自己出牌后',powerPlayed:'状态 · 玩家持有者出牌后',play:'卡牌 · 打出时',turn:'遗物 · 自己回合开始后',end:'遗物 · 己方回合结束前',powerTurn:'状态 · 玩家持有者回合开始后',powerEnd:'状态 · 玩家持有者回合结束前'}
export const methods={played:'AfterCardPlayed',powerPlayed:'AfterCardPlayed',play:'OnPlay',turn:'AfterPlayerTurnStart',end:'BeforeSideTurnEnd',powerTurn:'AfterPlayerTurnStart',powerEnd:'BeforeSideTurnEnd'}
export const flowHost={played:'RelicModel',powerPlayed:'PowerModel',play:'CardModel',turn:'RelicModel',end:'RelicModel',powerTurn:'PowerModel',powerEnd:'PowerModel'}
export const actions={attack:'攻击选中敌人',multiAttack:'连击选中敌人',block:'自身获得格挡',heal:'自身恢复生命',draw:'抽牌',energy:'自身获得能量',discard:'选一张手牌弃掉',exhaust:'选一张手牌消耗',store:'设置临时计数',...powerActions,...resourceActions}
export const isAttack=action=>action==='attack'||action==='multiAttack'
export const needsEnemy=s=>isAttack(s.action)||foe(s)||(readsStatus(s)&&s.readRecipient==='enemy')||s.condition==='targetAlive'
export const canChoose=trigger=>trigger==='play'||trigger==='turn'||trigger==='powerTurn'
export const bases={fixed:'固定值',counter:'临时计数',block:'自身格挡',missing:'自身已损生命',stacks:'状态正层数',powerLevel:'指定状态层数'}
export const conditions={always:'始终执行',noBlock:'自身无格挡',half:'自身生命不高于一半',guarded:'自身格挡至少',counter:'临时计数至少',targetAlive:'选中目标存活',powerAtLeast:'指定状态层数至少'}
export const outcomes={skip:'跳过本步',stop:'终止后续步骤'}
export const choice=action=>action==='discard'||action==='exhaust'
export const hasLimit=k=>k==='guarded'||k==='counter'||k==='powerAtLeast'
export const step=(action='block',amount=5,extra={})=>({action,basis:'fixed',amount:choice(action)?0:amount,repeat:1,condition:'always',threshold:1,otherwise:'skip',...extra})
export const templates=[
 {name:'蓄势反击',trigger:'play',steps:[step('block',5),step('store',0,{basis:'block'}),step('attack',2,{basis:'counter',repeat:2,condition:'counter',threshold:5})]},
 {name:'空手整备',trigger:'turn',steps:[step('block',6,{condition:'noBlock'}),step('discard',0,{otherwise:'stop'}),step('draw',2)]},
 {name:'残血守护',trigger:'end',steps:[step('heal',3,{condition:'half'}),step('block',4,{condition:'noBlock'})]},
 {name:'层数护盾',trigger:'powerTurn',steps:[step('block',0,{basis:'stacks'})]},
 {name:'回合末再生',trigger:'powerEnd',steps:[step('heal',0,{basis:'stacks'})]},
 {name:'三段连击',trigger:'play',steps:[step('multiAttack',4,{repeat:3})]},
 {name:'破绽追击',trigger:'play',steps:[step('applyPower',2,{recipient:'enemy',power:'VulnerablePower'}),step('attack',6),step('reducePower',1,{recipient:'enemy',power:'VulnerablePower'})]},
 {name:'回合净化',trigger:'turn',steps:[step('removePower',0,{recipient:'self',power:'WeakPower'})]},
 {name:'技能整备',trigger:'played',cardType:'Skill',steps:[step('block',3)]},
 {name:'以毒为盾',trigger:'play',steps:[step('block',0,{basis:'powerLevel',condition:'powerAtLeast',threshold:2,readPower:'PoisonPower',readRecipient:'enemy'})]},
 {name:'攻击回响',trigger:'powerPlayed',cardType:'Attack',steps:[step('block',0,{basis:'stacks'})]}
]
// A positive, mergeable project status carries progress between matching events.
export function chargeFlow(power,threshold=3,reward=6,cardType='Skill'){
 const ref={power,recipient:'self'}
 return checkedFlow({version:1,trigger:'played',cardType,steps:[
  step('applyPower',1,ref),
  step('reducePower',threshold,{...ref,condition:'powerAtLeast',threshold,readPower:power,readRecipient:'self',otherwise:'stop'}),
  step('block',reward)
 ]})
}
export const freshFlow=(index=0)=>({version:1,trigger:templates[index].trigger,...(templates[index].cardType?{cardType:templates[index].cardType}:{}),steps:templates[index].steps.map(s=>({...s}))})
export function integer(value,min,max,label){
 const n=typeof value==='string'&&/^\d{1,6}$/.test(value)?Number(value):value
 if(!Number.isSafeInteger(n)||n<min||n>max)throw Error(label+'需为 '+min+'–'+max+' 的整数。')
 return n
}
const record=x=>x&&typeof x==='object'&&!Array.isArray(x)
function exactKeys(x,keys){
 if(!record(x)||Object.keys(x).some(k=>!keys.includes(k))||!keys.every(k=>Object.hasOwn(x,k)))throw Error('编排数据格式不兼容，请检查版本。')
}
export function checkedFlow(flow){
 const listening=afterPlay(flow?.trigger)
 exactKeys(flow,['version','trigger','steps',...(listening?['cardType']:[])])
 if(listening&&(typeof flow.cardType!=='string'||!Object.hasOwn(cardTypes,flow.cardType)))throw Error('请核对监听牌型。')
 const {version,trigger,steps}=flow
 if(version!==1||typeof trigger!=='string'||!Object.hasOwn(triggers,trigger))throw Error('请核对触发时机。')
 if(!Array.isArray(steps)||steps.length<1||steps.length>16)throw Error('每条编排需要 1–16 步。')
 const result=Array.from(steps,(s,i)=>{
  exactKeys(s,['action','basis','amount','repeat','condition','threshold','otherwise',...(isResource(s?.action)?['resource','slot']:[]),...(isPower(s?.action)?['power','recipient']:[]),...(s&&readsStatus(s)?['readPower','readRecipient']:[])])
  const {action,basis,condition,otherwise}=s,where='第 '+(i+1)+' 步 · '
  for(const [map,key] of [[actions,action],[bases,basis],[conditions,condition],[outcomes,otherwise]]){
   if(typeof key!=='string'||!Object.hasOwn(map,key))throw Error(where+'存在未知选项。')
  }
  if(readsStatus(s)&&(!validPower(s.readPower)||!['self','enemy'].includes(s.readRecipient)))throw Error(where+'请选择要读取的状态和持有者。')
  if(isPower(action)&&(!validPower(s.power)||!['self','enemy'].includes(s.recipient)))throw Error(where+'请选择有效状态和目标。')
  if(trigger!=='play'&&needsEnemy(s))throw Error(where+'只有卡牌打出时才有选中敌人。请更换动作、条件或触发时机。')
  if(!canChoose(trigger)&&choice(action))throw Error(where+'选牌只支持打出时或自己回合开始后。')
  if(basis==='stacks'&&flowHost[trigger]!=='PowerModel')throw Error(where+'状态正层数只支持状态触发。')
  const amount=integer(s.amount,0,99,where+'数值')
  const repeat=integer(s.repeat,1,action==='store'?1:10,where+(action==='multiAttack'?'连击次数':'重复次数'))
  const threshold=integer(s.threshold,1,99,where+'阈值')
  const resource=isResource(action)
  if(resource){
   const switching=action==='switchResource'
   if(!validPower(s.resource)||gamePower(s.resource))throw Error(where+'请选择完整的工程资源遗物。')
   if(!Number.isInteger(s.slot)||s.slot<(switching?0:-1)||s.slot>5)throw Error(where+'请重新选择资源槽。')
   if(repeat!==1||basis!=='fixed'||(switching?amount!==0:!amount))throw Error(where+'资源操作只执行一次，切换不填数值，获得和消耗请填固定正整数。')
  }
  if(noAmount(action)&&(amount||basis!=='fixed'||repeat!==1))throw Error(where+'移除或持续时间递减每步执行一次。')
  if(choice(action)&&(amount||basis!=='fixed'))throw Error(where+'选牌每次固定一张。')
  if(!resource&&!noAmount(action)&&!choice(action)&&action!=='store'&&!amount&&basis==='fixed')throw Error(where+'固定值需大于 0。')
  return {action,basis,amount,repeat,condition,threshold,otherwise,...(resource?{resource:s.resource,slot:s.slot}:{}),...(isPower(action)?{power:s.power,recipient:s.recipient}:{}),...(readsStatus(s)?{readPower:s.readPower,readRecipient:s.readRecipient}:{})}
 })
 if(!result.some(s=>s.action!=='store'))throw Error('请至少添加一个会产生游戏效果的动作。')
 return {version,trigger,...(listening?{cardType:flow.cardType}:{}),steps:result}
}

export function describeStep(s){
 const source=readsStatus(s)?statusTitle(readRef(s)):''
 const gate=s.condition==='always'?'':(s.condition==='powerAtLeast'?source+' 层数至少':conditions[s.condition])+(hasLimit(s.condition)?' '+s.threshold:'')+' → '
 const value=choice(s.action)||noAmount(s.action)?'':s.basis==='fixed'?' '+s.amount:' '+(s.basis==='powerLevel'?source+' 层数':bases[s.basis])+(+s.amount?' + '+s.amount:'')
 const count=s.action==='multiAttack'?'，一次攻击 '+s.repeat+' 段':+s.repeat>1?'，独立执行 '+s.repeat+' 次':''
 const fallback=s.condition!=='always'||choice(s.action)?'，'+(s.condition!=='always'&&choice(s.action)?'条件不满足或未选牌':choice(s.action)?'未选牌':'条件不满足')+'时'+outcomes[s.otherwise]:''
 if(isResource(s.action)){
  const slot=s.slot===-1?'当前槽':'第 '+(s.slot+1)+' 槽'
  return gate+actions[s.action]+' · '+(s.resource||'未选择')+' · '+slot+(s.action==='switchResource'?'':value)+fallback+'，操作失败时终止'
 }
 return gate+actions[s.action]+(isPower(s.action)?' · '+statusTitle(s):'')+value+count+fallback
}
export function describeFlow(raw){
 const {trigger,steps}=checkedFlow(raw)
 return [triggers[trigger]+' · '+methods[trigger]+(afterPlay(trigger)?' · '+cardTypes[raw.cardType]:''),...steps.map((s,i)=>(i+1)+'. '+describeStep(s))].join('\n')
}
export const defaultScene=()=>({hp:20,maxHp:40,block:0,energy:3,hand:3,deck:8,enemyHp:30,enemyBlock:3,strength:0,dex:0,weak:false,vulnerable:false,frail:false,lastEnemy:true})
export const defaultStacks=1
export const sceneFields={hp:'自身生命',maxHp:'自身生命上限',block:'自身格挡',energy:'当前能量',hand:'可选手牌数',deck:'可抽牌数',enemyHp:'敌人生命',enemyBlock:'敌人格挡',strength:'力量',dex:'敏捷',stacks:'状态正层数'}
export function checkedScene(raw){
 const scene=defaultScene()
 // An absent optional field must stay absent when reopening a t5 record.
 if(record(raw)&&Object.hasOwn(raw,'stacks'))scene.stacks=defaultStacks
 if(record(raw)&&Object.hasOwn(raw,'initialPowers'))scene.initialPowers=validateInitial(raw.initialPowers)
 if(record(raw)&&Object.hasOwn(raw,'skipTicks')){
  const ticks=raw.skipTicks
  if(!record(ticks)||Object.values(ticks).some(v=>typeof v!=='boolean'))throw Error('持续时间标记无效。')
  validateInitial(Object.fromEntries(Object.keys(ticks).map(k=>[k,0])))
  scene.skipTicks={...ticks}
 }
 exactKeys(raw,Object.keys(scene))
 for(const k of Object.keys(scene)){
  if(k==='initialPowers'||k==='skipTicks')continue
  if(typeof scene[k]==='boolean'){
   if(typeof raw[k]!=='boolean')throw Error('试算状态无效。')
   scene[k]=raw[k]
  }else scene[k]=integer(raw[k],k==='hp'||k==='maxHp'?1:0,k==='hand'?10:9999,sceneFields[k])
 }
 if(scene.hp>scene.maxHp)throw Error('自身生命不能超过生命上限。')
 return scene
}
function resourceText(spec,state){
 const slots=spec.slots.map((s,i)=>s.label+' '+state.values[i]+'/'+s.cap).join('、')
 return spec.title+'（'+spec.name+'）'+slots+'，当前'+spec.slots[state.active].label+'，可切换 '+state.left+' 次'
}

// Pass transient resource states directly between simulations. Never add
// execution history or project resource data to the persisted scene.
export function runFlow(raw,scene,catalog=[],previousResources){
 const f=checkedFlow(raw),start=checkedScene(scene)
 if(flowHost[f.trigger]==='PowerModel')start.stacks??=defaultStacks
 const state={...start,counter:0,...startStatus(f,start)}
 checkResources(f,catalog)
 const initialResources={}
 for(const type of resourceRefs(f)){
  const spec=resourceEntry(catalog,type).spec
  initialResources[type]=previousResources?.[type]??turnResource(spec,beginResource(spec))
 }
 state.resources=initialResources
 const initialLevels={...state.levels}
 const trace=[]
 let stopped=false,ending=false
 for(const [i,s] of f.steps.entries()){
  const traceRow={index:i,action:s.action,events:[],state:null}
  trace.push(traceRow)
  const events=traceRow.events
  if(stopped){events.push('未执行');traceRow.skipped=true;continue}
  const level=readsStatus(s)?(s.readRecipient==='enemy'&&!state.enemyHp?0:state.levels[keyOfStatus(readRef(s))]):0
  if(readsStatus(s))events.push('读取 '+statusTitle(readRef(s))+' '+level+' 层')
  const ok={powerAtLeast:level>=s.threshold,always:true,noBlock:state.block===0,half:state.hp*2<=state.maxHp,guarded:state.block>=s.threshold,counter:state.counter>=s.threshold,targetAlive:state.enemyHp>0}[s.condition]
  const value=Math.min(99999,s.amount+({powerLevel:level,fixed:0,counter:state.counter,block:state.block,missing:state.maxHp-state.hp,stacks:state.stacks})[s.basis])
  if(!ok){
   events.push('条件未满足，'+outcomes[s.otherwise])
   traceRow.skipped=true
   stopped=s.otherwise==='stop'
  }else if(ending&&['block','energy','draw','discard','exhaust'].includes(s.action)){
   events.push(choice(s.action)?'战斗收尾，无选牌结果，'+outcomes[s.otherwise]:'战斗收尾，命令不再生效')
   traceRow.skipped=true
   stopped=choice(s.action)&&s.otherwise==='stop'
  }else if(isResource(s.action)){
   const spec=resourceEntry(catalog,s.resource).spec
   const result=actResource(spec,state.resources[s.resource],s.action,s.slot,value)
   state.resources={...state.resources,[s.resource]:result.state}
   stopped=!result.ok
   const gated=f.trigger==='play'&&i===0&&s.action==='spendResource'&&s.condition==='always'
   events.push(spec.title+' · '+result.message+(stopped?(gated?' 首步资源不足，终止后续步骤。':' 终止后续步骤。'):''))
  }else if(s.action==='store'){
   state.counter=value
   events.push('临时计数 = '+value)
  }else if(value===0&&!choice(s.action)&&!noAmount(s.action)){
   events.push('数值为零，不执行')
  }else for(let j=0;j<s.repeat;j++){
   if(isPower(s.action)){
    if(!changeStatus(s,state,value,ending,events,catalog))break
   }else if(isAttack(s.action)){
    if(!state.enemyHp){events.push('无存活目标，跳过剩余攻击');break}
    const result=simulateCombat({...initialCombat(),damage:value,hp:state.enemyHp,maxHp:start.enemyHp,block:state.enemyBlock,weak:!!combatField(state,'self:WeakPower'),vulnerable:!!combatField(state,'enemy:VulnerablePower')},combatField(state,'self:StrengthPower'))
    state.enemyHp=result.hp
    state.enemyBlock=result.block
    if(!state.enemyHp&&state.lastEnemy)ending=true
    const prefix=s.action==='multiAttack'?'连击第 '+(j+1)+'/'+s.repeat+' 段，攻击 ':'攻击 '
    events.push(prefix+value+'，挡 '+result.blocked+'，损血 '+result.lost+'，剩 '+state.enemyHp)
    if(ending)events.push('最后一个主敌死亡，进入战斗收尾')
   }else if(s.action==='block'){
    const gained=f.trigger==='play'?Math.trunc((value+combatField(state,'self:DexterityPower'))*(combatField(state,'self:FrailPower')?0.75:1)):value
    state.block+=gained
    events.push('格挡 +'+gained+' → '+state.block)
   }else if(s.action==='heal'){
    const amount=Math.min(value,state.maxHp-state.hp)
    state.hp+=amount;events.push('恢复 '+amount+' → '+state.hp)
   }else if(s.action==='energy'){
    state.energy+=value;events.push('能量 +'+value+' → '+state.energy)
   }else if(s.action==='draw'){
    const n=Math.min(value,state.deck,10-state.hand)
    state.hand+=n;state.deck-=n
    events.push('抽牌 '+n+' → 手牌 '+state.hand+(n<value?'（受抽牌堆或手牌上限限制）':''))
   }else if(choice(s.action)){
    if(!state.hand){events.push('无可选手牌，'+outcomes[s.otherwise]);stopped=s.otherwise==='stop';break}
    state.hand--;events.push((s.action==='discard'?'弃掉':'消耗')+' 1 张 → 手牌 '+state.hand)
   }
  }
  traceRow.state={...state,levels:{...state.levels},skip:new Set(state.skip)}
 }
 return {start,state,trace,stopped,ending,initialLevels,initialResources}
}

export function flowCase(raw,scene,id,name,catalog=[],previousResources){
 const f=checkedFlow(raw)
 const {start,state,stopped,ending,initialLevels,initialResources}=runFlow(f,scene,catalog,previousResources)
 const keys=['hp','maxHp','block','energy','hand','deck','enemyHp','enemyBlock','strength','dex']
 if(flowHost[f.trigger]==='PowerModel')keys.push('stacks')
 const flags=[['weak','攻击者虚弱'],['vulnerable','敌人易伤'],['frail','自身脆弱'],['lastEnemy','最后一个主敌']]
 const status=distinctStatus(f)
 const linked=new Set(status.map(s=>linkedField(keyOfStatus(s))))
 const resources=resourceRefs(f)
 const format=(type,values)=>resourceText(resourceEntry(catalog,type).spec,values[type])
 const input=[...resources.map(type=>format(type,initialResources)),...status.map(s=>statusTitle(s)+' '+initialLevels[keyOfStatus(s)]+(start.skipTicks?.[keyOfStatus(s)]?'（跳过首次递减）':'')),...keys.filter(k=>!linked.has(k)).map(k=>sceneFields[k]+' '+start[k]),...flags.filter(([k])=>!linked.has(k)).map(([key,label])=>label+' '+(start[key]?'是':'否'))].join('，')
 const expected=['hp','block','energy','hand','enemyHp','enemyBlock'].map(k=>sceneFields[k]+' '+state[k])
 expected.push(...status.map(s=>statusTitle(s)+' '+state.levels[keyOfStatus(s)]))
 expected.push(...resources.map(type=>format(type,state.resources)))
 const result=stopped?'提前终止':'走完编排'
 return {id,name,input,steps:describeFlow(f)+(f.trigger==='play'&&f.steps[0].action==='spendResource'&&f.steps[0].condition==='always'?'\n另测手动出牌门槛。自动或重复打出时，资源不足仅终止本次编排。':'')+'\n按上述输入触发一次，逐步核对。仅根据试算创建，需游戏验证。',
  expected:expected.join('，')+'，临时计数 '+state.counter+'，'+result+(ending?'，进入战斗收尾':'')}
}
