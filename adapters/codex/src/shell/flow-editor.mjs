import {Fragment,useState,useRef,useLayoutEffect} from 'react'
import {studioElement as h} from '../client-bridge.mjs'
import {replayFlow,replayCase} from './flow-replay.mjs'
import {afterPlay,cardTypes,chargeFlow,actions,bases,conditions,triggers,methods,outcomes,templates,step,choice,hasLimit,freshFlow,defaultScene,sceneFields,checkedFlow,describeStep,flowHost,isAttack,needsEnemy,canChoose,defaultStacks} from './flow-model.mjs'
import {resourceEntry,isResource,resourceRefs,readsStatus,gamePowers,isPower,noAmount,keyOfStatus,statusTitle,distinctStatus,linkedField,checkRefs} from './flow-status.mjs'
import {casesIssue} from './verification-cases.mjs'
import {flowCode,resourcePlayGate} from './flow-code.mjs'

const row=(...c)=>h('div',{className:'vf-row'},...c)
const hint=x=>h('small',null,x)
const btn=(title,onClick,disabled=false,props={})=>h('button',{type:'button',className:'mc-action',disabled,onClick,...props},title)
const field=(label,input)=>h('label',{className:'vf-field'},h('span',null,label),input)
const select=(name,entries,value,set)=>field(name,h('select',{className:'mc-control','aria-label':name,value,onChange:e=>set(e.target.value)},
 ...Object.entries(entries).map(([id,label])=>h('option',{key:id,value:id},label))))
const number=(name,value,set,min=0,max=99)=>field(name,h('input',{type:'number','aria-label':name,className:'mc-control',min,max,step:1,required:true,value,onChange:e=>set(e.target.value)}))
const tabNames={edit:'步骤设置',trial:'试算',code:'C# 预览'}
const targetOf=a=>isAttack(a)?'选中敌人':a==='store'?'本次触发':choice(a)?'自己的手牌':'自身'
const problem=e=>h('div',{role:'alert',className:'mc-alert'},e)
const templateNames={...Object.fromEntries(templates.map((t,i)=>[i,t.name])),charge:'蓄力循环 · 工程状态'}
function ChargeSetup({catalog,apply,cancel}){
 const [power,setPower]=useState(''),[type,setType]=useState('Skill'),[limit,setLimit]=useState(3),[reward,setReward]=useState(6)
 const options=catalog.filter(p=>p.kind!=='resource'&&p.powerType==='Buff')
 const selected=options.find(p=>p.type===power)
 const valid=selected&&/^[1-9]\d?$/.test(limit)&&/^[1-9]\d?$/.test(reward)
 return h('div',{className:'vf-info vf-charge'},
  h('strong',null,'蓄力循环 · 确认后替换为遗物出牌监听'),
  options.length?h(Fragment,null,
   h('div',{className:'vf-values'},
    select('计数状态',{'':'选择工程增益',...Object.fromEntries(options.map(p=>[p.type,p.type]))},power,setPower),
    select('累计牌型',cardTypes,type,setType),
    h('div',{className:'vf-pair'},number('消耗层数',limit,setLimit,1),number('奖励格挡',reward,setReward,1))),
   hint('每次匹配出牌加 1 层。达到阈值后扣除指定层数并获得格挡，每次最多结算一次。请选择没有自动递减和额外效果的专用增益。'),
   selected&&hint(selected.file),
   Number(limit)>10&&hint('连续试算上限为 10 次。可在试算输入中设置起始层数，检查接近阈值时的效果。'),
   row(btn('确认替换步骤',()=>apply(chargeFlow(power,limit,reward,type),'蓄力循环'),!valid),btn('取消替换',cancel))):
   row(hint('请先在状态页创建计数增益，选默认合并、不自动递减，预览同步后再进入。'),btn('取消替换',cancel)))
}
function ResourceSettings({step:s,resources,patch,gated}){
 const switching=s.action==='switchResource'
 const entry=resourceEntry(resources,s.resource)
 const choices=Object.fromEntries(resources.map(r=>[r.type,r.spec.title+' · '+r.type]))
 if(!entry)choices[s.resource]=s.resource?'失效 · '+s.resource:'请选择资源遗物'
 const slots=Object.fromEntries((entry?.spec.slots||[]).map((slot,i)=>[i,(i+1)+' · '+slot.label]))
 if(!switching)slots[-1]='当前槽'
 if(!Object.hasOwn(slots,s.slot))slots[s.slot]='请重新选择'
 return h(Fragment,null,
  select('资源遗物',choices,s.resource,resource=>patch({resource,slot:switching?0:-1})),
  entry?h('div',{className:'vf-pair'},
   select('资源槽',slots,s.slot,slot=>patch({slot:Number(slot)})),
   !switching&&number('固定值',s.amount,amount=>patch({amount}),1)):
   hint('请先在机制管理创建资源遗物，再刷新机制库。'),
  hint(gated?'新建卡牌会检查手动出牌所需资源。自动或重复打出时，余额不足只会中止本次编排，仍可能触发其他效果。':
   switching?'切到同一槽或没有剩余切换次数时，终止后续步骤。':
   s.action==='spendResource'?'只在执行到本步骤时扣除资源，不会阻止出牌。资源不足时终止后续步骤。':'达到上限后不再增加。'),
  hint('依赖玩家持有此遗物。未持有时终止后续步骤，已执行的操作不回退。'))
}
function ResourceSummary({run,catalog}){
 const types=Object.keys(run.initialResources)
 if(!types.length)return null
 return h(Fragment,null,
  hint('假定玩家已持有对应遗物，首次输入取自己第一回合恢复后的值。连续触发不自动恢复或刷新切换次数。'),
  ...types.map(type=>{
   const spec=resourceEntry(catalog,type).spec
   const from=run.initialResources[type],to=run.state.resources[type]
   return h('div',{key:type,className:'vf-info'},
    row(h('strong',null,spec.title),hint(type)),
    row(hint('当前槽 '+spec.slots[from.active].label+' → '+spec.slots[to.active].label),hint('剩余切换 '+from.left+' → '+to.left)),
    h('div',{className:'vf-out vf-status'},...spec.slots.map((s,i)=>
     h('div',{key:i,style:{borderLeftColor:s.color}},
      hint(s.label+' / '+s.cap),h('b',{'data-resource':type+':'+i},from.values[i]+' → '+to.values[i])))))
  }))
}
function StepSettings({flow,index,change,catalog}){
 const s=flow.steps[index]
 function updateStep(next){
  if(readsStatus(next)){
   next.readPower??=next.power||'StrengthPower'
   next.readRecipient??=next.recipient||'self'
  }else{
   delete next.readPower
   delete next.readRecipient
  }
  change(next)
 }
 const patch=d=>updateStep({...s,...d})
 const resources=catalog.filter(p=>p.kind==='resource'&&!p.invalid&&p.spec)
 const powerOptions={...gamePowers,...Object.fromEntries(catalog.filter(p=>p.kind!=='resource').map(p=>[p.type,'工程 · '+p.type]))}
 if(isPower(s.action)&&!Object.hasOwn(powerOptions,s.power))powerOptions[s.power]='失效 · '+s.power
 const readOptions={...powerOptions}
 if(readsStatus(s)&&!Object.hasOwn(readOptions,s.readPower))readOptions[s.readPower]='失效 · '+s.readPower
 function actionChange(action){
  const {power,recipient,resource,slot,...base}=s
  const next={...base,action}
  if(isPower(action)){next.power=power||'StrengthPower';next.recipient=recipient||'self'}
  if(isResource(action)){
   const switching=action==='switchResource'
   next.resource=resource||resources[0]?.type||''
   const slots=resourceEntry(resources,next.resource)?.spec.slots||[]
   const alternative=slots.findIndex((_,i)=>i!==resourceEntry(resources,next.resource)?.spec.initial)
   next.slot=switching?(slot>=0?slot:Math.max(0,alternative)):(slot??-1)
   next.amount=switching?0:(Number(s.amount)||1)
   next.basis='fixed'
   next.repeat=1
  }else if(noAmount(action)||choice(action)){next.amount=0;next.basis='fixed'}
  else if(noAmount(s.action)||choice(s.action)||s.action==='switchResource'){next.amount=1;next.basis='fixed'}
  if(action==='store'||noAmount(action))next.repeat=1
  updateStep(next)
 }
 const validAction=Object.fromEntries(Object.entries(actions).filter(([k])=>k===s.action||((!isAttack(k)||flow.trigger==='play')&&(!choice(k)||canChoose(flow.trigger)))))
 const validBases=Object.fromEntries(Object.entries(bases).filter(([k])=>k===s.basis||k!=='stacks'||flowHost[flow.trigger]==='PowerModel'))
 const validConditions=Object.fromEntries(Object.entries(conditions).filter(([k])=>k===s.condition||k!=='targetAlive'||flow.trigger==='play'))
 return h(Fragment,null,
  row(h('strong',null,'步骤 '+(index+1)),hint('目标 · '+(s.recipient==='enemy'?'选中敌人':targetOf(s.action)))),
  h('div',{className:'vf-pair'},
   select('执行动作',validAction,s.action,actionChange),
   s.action!=='store'&&!noAmount(s.action)&&!isResource(s.action)&&number(s.action==='multiAttack'?'连击次数':'重复次数',s.repeat,v=>patch({repeat:v}),1,10)),
  isPower(s.action)&&h(Fragment,null,
   h('div',{className:'vf-pair'},
    select('状态目标',flow.trigger==='play'||s.recipient==='enemy'?{self:'自身',enemy:'选中敌人'}:{self:'自身'},s.recipient,recipient=>patch({recipient})),
    select('状态类型',powerOptions,s.power,power=>patch({power}))),
   hint(catalog.find(p=>p.type===s.power)?.file||'工程状态需先在状态页生成并写入。仅列出可核对的默认合并计数类。')),
  isResource(s.action)?h(ResourceSettings,{step:s,resources,patch,gated:flow.trigger==='play'&&index===0&&s.action==='spendResource'&&s.condition==='always'}):
  noAmount(s.action)?hint(s.action==='removePower'?'存在时移除全部层数。':'调用 TickDownDuration。跳过标记会先抵消一次递减。'):
  choice(s.action)?hint('每次等待选择一张手牌。无可选牌时按下方处理。'):
   h('div',{className:'vf-pair'},
    select('数值来源',validBases,s.basis,basis=>patch({basis})),
    number(s.basis==='fixed'?'固定值':'额外加值',s.amount,v=>patch({amount:v}))),
  select('执行条件',validConditions,s.condition,condition=>patch({condition,threshold:1})),
  h('div',{className:'vf-pair'},
   hasLimit(s.condition)&&number('条件阈值',s.threshold,v=>patch({threshold:v}),1,99),
   (s.condition!=='always'||choice(s.action))&&select(choice(s.action)?'条件不满足或未选牌':'条件不满足时',outcomes,s.otherwise,otherwise=>patch({otherwise}))),
  readsStatus(s)&&h(Fragment,null,
   h('div',{className:'vf-pair'},
    select('读取对象',flow.trigger==='play'||s.readRecipient==='enemy'?{self:'自身',enemy:'选中敌人'}:{self:'自身'},s.readRecipient,readRecipient=>patch({readRecipient})),
    select('读取状态',readOptions,s.readPower,readPower=>patch({readPower}))),
   hint('只读取正层数，缺失按 0 层。数值和条件共用本步开始时读取的层数。')),
  h('div',{className:'vf-info'},describeStep(s)),
  hint('条件和数值在每步开始时取一次。临时计数从 0 开始，仅在本次触发内有效。'),
  flowHost[flow.trigger]==='PowerModel'&&hint('仅玩家持有的状态触发。状态正层数取当前 Amount，负数按 0 计算，再加额外值。'),
  isAttack(s.action)&&hint((s.action==='multiAttack'?'一次攻击命令，数值为每段伤害。':'重复攻击逐次执行独立命令。')+'需要单个敌人目标。目标死亡时跳过剩余攻击，最后一个主敌死亡会影响后续命令。'))
}

function Trial({flow,scene,catalog,update,replay,count,setCount,invalid,addCase,caseCount}){
 const [focus,setFocus]=useState(-1)
 const runs=replay?.runs||[]
 const n=focus<0||focus>=runs.length?runs.length-1:focus
 const run=runs[n]
 const inputs=useRef()
 useLayoutEffect(()=>{if(invalid&&inputs.current)inputs.current.open=true},[invalid])
 const enemy=flow.steps.some(needsEnemy)
 const power=flowHost[flow.trigger]==='PowerModel'
 const refs=distinctStatus(flow),linked=new Set(refs.map(s=>linkedField(keyOfStatus(s))).filter(Boolean))
 const visible=Object.keys(sceneFields).filter(k=>invalid||!linked.has(k)&&(k==='stacks'?power:enemy||!['enemyHp','enemyBlock','strength'].includes(k)))
 return h(Fragment,null,
  row(select('连续触发',Object.fromEntries(Array.from({length:10},(_,i)=>[i+1,(i+1)+' 次'])),count,v=>{setFocus(-1);setCount(Number(v))}),
   hint(afterPlay(flow.trigger)?'只计自己的匹配出牌 · '+cardTypes[flow.cardType]:'重复当前触发，不模拟完整回合')),
  runs.length>1&&h('div',{className:'vf-history'},
   row(...runs.map((r,i)=>btn('第 '+(i+1)+' 次',()=>setFocus(i),false,{key:i,'aria-pressed':n===i}))),
   hint('临时计数每次归零。验收用例保存初始输入、触发次数和末次结果。')),
  replay?.reason&&hint(replay.reason),
  h('details',{className:'vf-initial',ref:inputs},h('summary',null,'调整试算输入'),
  row(h('strong',null,'触发前'),btn('恢复初始输入',()=>update(defaultScene()))),
  h('div',{className:'vf-values'},...visible.map(k=>number(sceneFields[k],k==='stacks'?scene[k]??defaultStacks:scene[k],v=>update({...scene,[k]:v}),['hp','maxHp'].includes(k)?1:0,k==='hand'?10:9999))),
  row(...Object.entries({weak:'攻击者虚弱',vulnerable:'敌人易伤',frail:'自身脆弱',lastEnemy:'最后一个主敌'}).filter(([k])=>!linked.has(k)&&(k==='frail'?flow.trigger==='play':enemy)).map(([k,label])=>
   h('label',{key:k},h('input',{type:'checkbox',checked:scene[k],onChange:e=>update({...scene,[k]:e.target.checked})}),label))),
  ...refs.map(s=>{
   const key=keyOfStatus(s)
   return h('div',{key,className:'vf-row vf-level'},
    number(statusTitle(s)+' 初始层数',scene.initialPowers?.[key]??Number(scene[linkedField(key)]||0),v=>update({...scene,initialPowers:{...scene.initialPowers,[key]:v}}),0,9999),
    flow.steps.some(x=>x.action==='tickPower'&&keyOfStatus(x)===key)&&h('label',null,h('input',{type:'checkbox',checked:!!scene.skipTicks?.[key],onChange:e=>update({...scene,skipTicks:{...scene.skipTicks,[key]:e.target.checked}})}),'跳过首次递减'))
  }),
  enemy&&hint('勾选最后一个主敌后，击杀将进入战斗收尾。未模拟阻止结束的其他机制。')),
  run&&h('div',{className:'vf-trace'},
   power&&hint('假定状态由玩家持有，本次试算使用 '+run.start.stacks+' 层。'),
   row(h('strong',null,runs.length>1?'第 '+(n+1)+' 次 · '+(run.stopped?'已提前终止':'触发完成'):run.stopped?'已提前终止':'本次触发完成'),hint('临时计数 '+run.state.counter),btn('加入验收用例',addCase,caseCount>=100)),
   h(ResourceSummary,{run,catalog}),
   h('div',{className:'vf-out'},...['hp','block','hand','energy',...(enemy?['enemyHp','enemyBlock']:[])].map(k=>
    h('div',{key:k},hint(sceneFields[k]),h('b',{'data-vf':k},run.start[k]+' → '+run.state[k])))),
   refs.length>0&&h('div',{className:'vf-out vf-status'},...refs.map(s=>{
    const k=keyOfStatus(s)
    return h('div',{key:k},hint(statusTitle(s)),h('b',{'data-level':k},run.initialLevels[k]+' → '+run.state.levels[k]))
   })),
   refs.length>0&&hint('只模拟所列动作的层数变化及力量、敏捷、虚弱、易伤和脆弱对本次攻击或格挡的影响。未执行自定义回调或回合推进。'),
   ...run.trace.map(t=>h('div',{key:t.index,className:'vf-event'+(t.skipped?' skipped':'')},
    h('strong',null,(t.index+1)+'　'+actions[t.action]),...t.events.map((e,i)=>h('div',{key:i},e))))),
  hint('仅重复编排本身，不模拟出牌费用、牌本身效果或回合重置。假定手牌均可选，不洗牌，手牌上限 10。忽略额外触发、抽牌堆以外的补牌、遗物修正和补丁。'))
}

export function newFlowRule(rule,index=0){
 return {...rule,name:templates[index].name,flow:freshFlow(index),flowScene:defaultScene(),test:'按试算输入和触发次数，逐步核对动作、目标与最终数值。'}
}
export function FlowEditor({record,patch,existing,catalog=[],pending}){
 const flow=record.flow,scene=record.flowScene
 const [selected,pick]=useState(0),[tab,switchTo]=useState('edit'),[candidate,setCandidate]=useState(''),[msg,tell]=useState('')
 const choose=value=>{setCandidate(value);pending?.(!!value)}
 const [count,setCount]=useState(1)
 const pane=useRef(),lane=useRef()
 const index=Math.min(selected,flow.steps.length-1)
 useLayoutEffect(()=>{if(pane.current)pane.current.scrollTop=0},[tab,index])
 useLayoutEffect(()=>{
  const box=lane.current,item=box?.querySelector('.vf-step[aria-pressed=true]')
  if(!item)return
  const pos=item.getBoundingClientRect(),bounds=box.getBoundingClientRect()
  if(pos.bottom>bounds.bottom-55)box.scrollTop+=pos.bottom-bounds.bottom+55
  else if(pos.top<bounds.top)box.scrollTop+=pos.top-bounds.top-14
 },[index,flow.steps.length])
 const list=flow.steps
 const cleaned=steps=>{
  const keep=new Set(distinctStatus({steps}).map(keyOfStatus))
  const next={...scene}
  for(const name of ['initialPowers','skipTicks'])if(next[name]){
   next[name]=Object.fromEntries(Object.entries(next[name]).filter(([k])=>keep.has(k)))
   if(!Object.keys(next[name]).length)delete next[name]
  }
  return next
 }
 const modify=(steps,pos=index)=>{patch({flow:{...flow,steps},flowScene:cleaned(steps)});pick(pos);tell('')}
 function move(offset){
  const next=list.slice()
  next.splice(index+offset,0,...next.splice(index,1))
  modify(next,index+offset)
 }
 function applyTemplate(next,name){
  patch({flow:next,flowScene:cleaned(next.steps),...(!existing&&(templates.some(t=>t.name===record.name)||record.name==='蓄力循环')?{name}:{})})
  setCount(candidate==='charge'?Math.min(10,next.steps[1].threshold):1);tell('')
  choose('');pick(0);switchTo('edit')
 }
 const cases=record.cases||[]
 function addCase(){
  let n=cases.length+1
  while(cases.some(c=>c.name.trim()==='试算 '+n))n++
  const item=replayCase(flow,scene,crypto.randomUUID(),'试算 '+n,catalog,count)
  const issue=casesIssue([...cases,item])
  if(issue){tell(issue);return}
  if(cases.some(c=>c.input===item.input&&c.steps===item.steps&&c.expected===item.expected&&!c.excluded)){
   tell('已存在相同输入和预期的用例。');return
  }
  patch({cases:[...cases,item]})
  tell('已添加「'+item.name+'」。保存编排后可在绑定与验收中核对。')
 }
 let issue='',trialError='',run,code=''
 try{checkedFlow(flow);checkRefs(flow,catalog,record.file);code=flowCode(flow)}catch(e){issue=e.message}
 if(!issue)try{run=replayFlow(flow,scene,catalog,count)}catch(e){trialError=e.message+' 请在试算中修正。'}
 return h('section',{className:'vf-editor'},
  h('div',{className:'vf-top'},
   field('细则名称',h('input',{className:'mc-control','aria-label':'细则名称',value:record.name,maxLength:96,onChange:e=>patch({name:e.target.value})})),
   select('触发时机',triggers,flow.trigger,trigger=>{const {cardType,...rest}=flow;patch({flow:{...rest,trigger,...(afterPlay(trigger)?{cardType:cardType||'any'}:{})}});tell('')}),
   select('套用模板',{'':'选择模板',...templateNames},candidate,choose)),
  candidate==='charge'?h(ChargeSetup,{catalog,apply:applyTemplate,cancel:()=>choose('')}):candidate!==''&&row(hint('替换当前步骤和触发时机，保留通用试算输入与验收条件，清除不再使用的状态。'),btn('确认替换步骤',()=>applyTemplate(freshFlow(Number(candidate)),templates[Number(candidate)].name)),btn('取消替换',()=>choose(''))),
  candidate==='charge'?null:h('div',{className:'vf-body'+(tab==='code'?' vf-wide':'')},
   h('div',{className:'vf-lane',ref:lane},
    row(h('strong',null,'执行顺序'),hint(list.length+' / 16')),
    h('div',{className:'vf-start'},h('b',null,triggers[flow.trigger]),h('code',null,methods[flow.trigger])),
    afterPlay(flow.trigger)&&select('监听牌型',cardTypes,flow.cardType,cardType=>{patch({flow:{...flow,cardType}});tell('')}),
    h('div',{className:'vf-steps'},...list.map((s,i)=>h('button',{key:i,type:'button',className:'vf-step','aria-label':'步骤 '+(i+1)+' '+actions[s.action],'aria-pressed':i===index,onClick:()=>{pick(i);switchTo('edit')}},
     h('span',null,String(i+1).padStart(2,'0')),h('div',null,h('strong',null,actions[s.action]),hint(describeStep(s).replace(actions[s.action],'').replace(' → ',' · ').trim()||targetOf(s.action)))))),
    row(btn('＋ 添加步骤',()=>{modify([...list,step('block')],list.length);switchTo('edit')},list.length>=16),
     btn('复制',()=>modify([...list.slice(0,index+1),{...list[index]},...list.slice(index+1)],index+1),list.length>=16),
     btn('上移',()=>move(-1),!index),btn('下移',()=>move(1),index===list.length-1),
     btn('移除',()=>modify(list.filter((_,i)=>i!==index),Math.max(0,index-1)),list.length===1))),
   h('div',{className:'vf-pane',ref:pane},
    row(...Object.entries(tabNames).map(([id,label])=>btn(label,()=>{switchTo(id);tell('')},false,{key:id,'aria-pressed':tab===id}))),
    issue&&problem(issue),trialError&&problem(trialError),
    tab==='edit'&&h(StepSettings,{flow,index,catalog,change:s=>modify(list.map((x,i)=>i===index?s:x))}),
    tab==='trial'&&msg&&hint(msg),
    tab==='trial'&&h(Trial,{flow,scene,catalog,invalid:!!trialError,update:flowScene=>{patch({flowScene});tell('')},replay:run,count,setCount:v=>{setCount(v);tell('')},addCase,caseCount:cases.length}),
    tab==='code'&&code&&h(Fragment,null,
     flow.trigger==='play'&&resourceRefs(flow).length>0&&hint(resourcePlayGate(flow)?
      '新建卡牌会生成手动出牌的 IsPlayable 检查。自动或重复打出仍可能触发其他效果。下方方法只负责本次执行，复制方法不会添加出牌门槛。':
      '资源只在步骤执行时检查。若要限制出牌，请将无条件消耗设为首步并从编排新建卡牌。'),
     afterPlay(flow.trigger)&&hint('仅监听战斗中持有者的匹配出牌，每次 AfterCardPlayed 通知执行一次。重复打出可能多次触发。'),
     flow.trigger==='play'&&flow.steps.some(needsEnemy)&&hint('需要单个敌人目标，请核对 TargetType.AnyEnemy。'),
     flow.trigger==='play'&&flow.steps.some(s=>s.action==='block')&&hint('需要格挡提示时，另在卡牌类核对 GainsBlock。'),
     hint(flowHost[flow.trigger]+' 方法片段 · 检查现有同名方法与目标类型。保存编排只更新机制库。'),
     row(btn('复制完整方法',async()=>{try{await navigator.clipboard.writeText(code);tell('已复制')}catch{tell('请选择下方代码手动复制')}}),hint(msg)),
     h('textarea',{className:'vf-code','aria-label':'完整 C# 方法',value:code,readOnly:true,spellCheck:false,wrap:'off'})))),
  candidate==='charge'?null:field('验收条件',h('textarea',{className:'mc-control','aria-label':'验收条件',rows:2,value:record.test,onChange:e=>patch({test:e.target.value})})),
  candidate==='charge'?hint('确认替换后可继续调整步骤。取消替换会保留原编排。'):hint(cases.length?'已有 '+cases.length+' 个验收用例。修改编排不会自动重写用例，需在绑定与验收中核对。':'保存后可在该细则中绑定源码并核对实现。试算不代表已通过游戏验证。'))
}
