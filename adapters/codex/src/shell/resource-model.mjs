import {validPower} from './flow-status.mjs'

const requireOk=(ok,msg)=>{if(!ok)throw Error(msg)}
const exact=(x,fields)=>requireOk(x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).sort().join(',')===fields,'资源数据格式不兼容。')
const words=new Set('_amounts _combat _remaining _active IsLive ResolveSlot Capacity DeepCloneFields IsMutable HasBeenRemovedFromState ActiveSlot Read Gain CanSpend CanSwitch TrySpend TrySwitch BeforeCombatStart AfterCombatEnd AfterPlayerTurnStartEarly DisplayAmount ShowCounter Rarity SwitchesLeft Owner RelicRarity CustomRelicModel ModRelicTemplate RegisterRelic RegisterRelicAttribute Pool PoolAttribute AssertMutable InvokeDisplayAmountChanged'.split(' '))
function number(value,label,low=0,high=9999){
 const n=typeof value==='string'&&/^\d{1,4}$/.test(value)?Number(value):value
 requireOk(Number.isInteger(n)&&n>=low&&n<=high,label+'需为 '+low+'–'+high+' 的整数。')
 return n
}
function title(value,caption){
 requireOk(typeof value==='string'&&value.trim()&&value.length<=32&&!/[\x00-\x1f\x7f]/.test(value),caption+'请填 1–32 个字符。')
 return value.trim()
}
export function nightResource(project={},upgraded=false){
 const layout=project.layout?.modules?.relics
 return {name:upgraded?'ManaDialPlus':'ManaDial',namespace:layout?.ns||project.namespace||project.modId||'Demo',folder:layout?.dir||'Scripts/Relics',
  title:upgraded?'法力 · 升级':'法力',initial:0,switches:1,regenTarget:upgraded?'active':0,regen:upgraded?7:4,
  slots:['魔力','神力','灵力'].map((label,i)=>({label,color:['#699BFF','#F1BC5D','#4CCDB1'][i],cap:20,start:0}))}
}
export function defaultHud(){
 return {mode:'display',anchor:'left',x:28,y:0,width:232,scale:100}
}
function checkedHud(h){
 exact(h,'anchor,mode,scale,width,x,y')
 requireOk(['off','display','switch'].includes(h.mode)&&['left','right'].includes(h.anchor),'请选择游戏表盘的模式和停靠侧。')
 const y=typeof h.y==='string'&&/^-?\d{1,3}$/.test(h.y)?Number(h.y):h.y
 return {mode:h.mode,anchor:h.anchor,x:number(h.x,'水平内缩',0,800),y:number(y,'垂直偏移',-450,450),
  width:number(h.width,'面板宽度',180,360),scale:number(h.scale,'缩放比例',75,150)}
}
export function checkedResource(raw){
 const hud=raw&&Object.hasOwn(raw,'hud')
 exact(raw,'folder,'+(hud?'hud,':'')+'initial,name,namespace,regen,regenTarget,slots,switches,title')
 const {name,namespace,folder}=raw
 if(hud&&raw.hud?.mode!=='off'){
  const members=['_resourceHud','MountResourceHud','ReleaseResourceHud','BuildResourceHud']
  if(raw.hud?.mode==='switch')members.push('CanUseResourceHud','SwitchFromHud')
  requireOk(!members.includes(name),'类名与游戏表盘内部成员重名，请修改后再生成。')
 }
 requireOk(typeof name==='string'&&/^[A-Za-z_]\w{0,79}$/.test(name)&&/[A-Za-z]/.test(name)&&!words.has(name)&&
  typeof namespace==='string'&&!!namespace&&namespace.split('.').every(k=>!words.has(k)&&k.length<=80)&&validPower(namespace+'.'+name),'请检查资源遗物类名与命名空间，避免保留字和同名成员。')
 requireOk(typeof folder==='string'&&/^Scripts(?:\/[\p{L}\p{N}_-]+){0,8}$/u.test(folder)&&folder.length<=210,'请填写 Scripts 内的资源遗物目录。')
 requireOk(Array.isArray(raw.slots)&&raw.slots.length>=1&&raw.slots.length<=6,'请设置 1–6 个资源槽。')
 const slots=Array.from(raw.slots,(slot,i)=>{
  exact(slot,'cap,color,label,start')
  const label=title(slot.label,'槽 '+(i+1)+' 名称')
  const cap=number(slot.cap,label+'上限',1)
  requireOk(typeof slot.color==='string'&&/^#[a-f0-9]{6}$/i.test(slot.color),'请为 '+label+' 选择六位十六进制颜色。')
  return {label,cap,start:number(slot.start,label+'初始值',0,cap),color:slot.color}
 })
 requireOk(new Set(slots.map(s=>s.label.toLowerCase())).size===slots.length,'资源槽名称不能重复。')
 const index=(n,label)=>number(n,label,0,slots.length-1)
 return {name,namespace,folder,title:title(raw.title,'资源名称'),initial:index(raw.initial,'开场类型'),switches:number(raw.switches,'每回合切换次数',0,99),
  regenTarget:raw.regenTarget==='active'?'active':index(raw.regenTarget,'恢复目标'),regen:number(raw.regen,'每回合恢复量'),slots,...(hud?{hud:checkedHud(raw.hud)}:{})}
}
export function beginResource(spec){
 const {initial,slots}=checkedResource(spec)
 return {active:initial,values:slots.map(s=>s.start),left:0,turn:0}
}
function checkState(s,state){
 const {active,values,left,turn}=state
 requireOk(Number.isInteger(active)&&!!s.slots[active]&&Array.isArray(values)&&values.length===s.slots.length&&
  s.slots.every((slot,i)=>Number.isInteger(values[i])&&values[i]>=0&&values[i]<=slot.cap)&&Number.isInteger(left)&&left>=0&&left<=s.switches&&
  Number.isSafeInteger(turn)&&turn>=0&&(turn>0||left===0),'试算输入与资源定义不匹配，请重新开始战斗。')
}
export function turnResource(spec,state){
 const s=checkedResource(spec)
 checkState(s,state)
 const i=s.regenTarget==='active'?state.active:s.regenTarget
 const values=[...state.values]
 values[i]=Math.min(s.slots[i].cap,values[i]+s.regen)
 return {active:state.active,values,left:s.switches,turn:state.turn+1}
}
export function actResource(spec,state,action,slot,amount){
 const s=checkedResource(spec)
 checkState(s,state)
 const fail=message=>({ok:false,state,message})
 const index=slot===-1?state.active:slot
 if(!Number.isInteger(index)||!s.slots[index])return fail('资源槽无效。')
 const {cap,label}=s.slots[index]
 if(action==='switchResource'){
  if(index===state.active)return fail('当前已是'+label+'。')
  if(!state.left)return fail('本回合没有剩余切换次数。')
  return {ok:true,state:{...state,active:index,left:state.left-1},message:'切换到'+label+'，剩余 '+(state.left-1)+' 次'}
 }
 if(!['gainResource','spendResource'].includes(action))return fail('未知资源操作。')
 const n=number(amount,'操作数量',1)
 const values=[...state.values],old=values[index]
 if(action==='spendResource'&&old<n)return fail(label+'不足，需要 '+n+'，现有 '+old+'。')
 values[index]=action==='spendResource'?old-n:Math.min(cap,old+n)
 return {ok:true,state:{...state,values},message:label+' '+old+' → '+values[index]+(action==='gainResource'&&old+n>cap?'（已达上限）':'')}
}
