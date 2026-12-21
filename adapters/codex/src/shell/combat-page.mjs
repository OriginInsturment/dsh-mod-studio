import {Fragment,useState,useRef} from 'react'
import {studioElement as h} from '../client-bridge.mjs'
import {initialCombat,fields,samples,normalizeCombat,simulateCombat,checkedCases} from './combat-model.mjs'
import {useVanillaPreferences} from './vanilla-custom.mjs'

const row=(...c)=>h('div',{className:'vr-row'},...c)
const hint=t=>h('small',null,t)
const btn=(text,onClick,props={})=>h('button',{className:'vr-btn',type:'button',onClick,...props},text)
const title=t=>h('h3',null,t)
const badge=(text,kind='')=>h('span',{className:'cb-tag '+kind},text)
const metric=(label,value,tone,key)=>h('div',{className:'cb-metric '+tone,'data-stat':key},hint(label),h('strong',null,value))
const modes={attack:'攻击',loss:'穿透伤害',block:'获得格挡'}
const labels={weak:'虚弱 ×0.75',vulnerable:'易伤 ×1.5',frail:'脆弱 ×0.75',unblockable:'无视格挡',unpowered:'不受力量等强化',intangible:'无实体',fairy:'瓶中精灵 ×1'}
const groupNames={attack:'攻击次数',damage:'扣除格挡',hp:'生命损失',results:'结果回调',death:'死亡判定',block:'获得格挡',modifiers:'修正顺序'}
const loadSample=(name,params)=>({name,params:{...initialCombat(),...params},selected:0,group:params.mode==='block'?'block':'damage'})
function CaseTools({params,valid,load}){
 const pref=useVanillaPreferences()
 const [name,setName]=useState(''),[msg,tell]=useState(''),[remove,ask]=useState('')
 const cases=pref.value.cases||[]
 const locked=!pref.ready||!!pref.cached
 async function save(){
  if(!valid||locked)return
  try{
   const next=checkedCases([...cases,{name,params}])
   if(await pref.save({...pref.value,cases:next})){setName('');tell('已保存到本工程')}
  }catch(e){tell(e.message)}
 }
 const choose=e=>{if(!e.target.value)return;const entry=cases[Number(e.target.value)];if(entry)load(entry.name,entry.params);ask('');tell('')}
 return h('details',{className:'cb-cases'},
  h('summary',null,'工程样例 · '+cases.length+' / 12'),
  hint('仅保存当前参数，不保存游戏进度。载入会替换本页输入。'),
  row(h('input',{'aria-label':'战斗样例名称',disabled:locked,value:name,maxLength:32,placeholder:'例如　双重打击破防',onChange:e=>{setName(e.target.value);tell('')}}),
   btn('保存样例',save,{disabled:locked||!valid||!name.trim()||cases.length>=12})),
  pref.cached&&hint('请先保存或放弃「我的设置」里的修改。'),
  pref.error&&row(hint(pref.error),!pref.cached&&btn('重新读取',pref.reload)),
  msg&&h('small',{role:'status'},msg),
  cases.length>0&&row(h('select',{'aria-label':'载入战斗样例',value:'',onChange:choose},
    h('option',{value:'',disabled:true},'载入已保存的样例'),...cases.map((x,i)=>h('option',{key:x.name,value:i},x.name.replace(/ /g,'\u00a0')))),
   btn('管理',()=>ask(remove?'':cases[0].name),{disabled:locked})),
  remove&&row(h('select',{'aria-label':'待删除样例',disabled:locked,value:remove,onChange:e=>ask(e.target.value)},...cases.map(x=>h('option',{key:x.name,value:x.name},x.name.replace(/ /g,'\u00a0')))),
   btn('确认删除',async()=>{if(await pref.save({...pref.value,cases:cases.filter(x=>x.name!==remove)})){ask('');tell('已删除样例')}},{disabled:locked||!cases.some(x=>x.name===remove)})))
}

function Breakdown({p,r,pick,select,show}){
 const a=r.rows[pick]||r.rows[0],isBlock=p.mode==='block'
 return h(Fragment,null,
  h('div',{className:'cb-metrics'},
   metric('剩余生命',r.hp+' / '+p.maxHp,'health','hp'),
   metric('剩余格挡',r.block,'guard','block'),
   isBlock?metric('实际新增','+'+r.gain,'guard','gain'):metric('累计损血',r.lost,'loss','lost'),
   isBlock?metric('修正后数值',r.rawBlock,'','raw'):metric('实际结算',r.rows.length+' / '+p.hits,'','hits')),
  h('div',{className:'cb-bars'},h('div',{style:{width:(100*r.hp/p.maxHp)+'%'}})),
  isBlock?h(Fragment,null,title('格挡计算'),
   h('div',{className:'cb-formula'},'基础 '+p.gain+' ＋ 敏捷 ('+p.dex+')，再乘 '+(p.frail?'0.75':'1')+' → '+r.rawBlock+'，实际增加 '+r.gain),
   hint('按给自己获得格挡计算。修正值不低于零，写入格挡时舍去小数。即使结果为零，满足进入条件后仍有 AfterBlockGained。'),
   show&&row(btn('追踪获得格挡',()=>show('block')),btn('查看修正顺序',()=>show('modifiers')))):
  h(Fragment,null,
   row(title('逐击结果'),hint('选中一击查看计算与分支')),
   h('div',{className:'cb-rounds'},...r.rows.map(x=>btn(h(Fragment,null,
    h('strong',null,'第 '+x.hit+' 击'),h('span',null,'挡 '+x.blocked),h('span',null,'失去 '+x.lost),
    h('div',{className:'cb-flags'},x.broken&&badge('破防','amber'),x.full&&badge('完全格挡','blue'),
     x.redirect&&badge('奥斯提 −'+x.petLost),x.buffered&&badge('缓冲 −1','blue'),x.lethal&&badge(x.restored?'免死 +'+x.restored:'致死','red'),x.excess>0&&badge('溢出 '+x.excess,'amber')),
    h('strong',null,'生命 '+x.hp)),()=>select(x.hit-1),{key:x.hit,'aria-pressed':a===x,className:'vr-btn cb-hit'}))),
   r.skipped>0&&hint('目标已死亡，未继续结算后续 '+r.skipped+' 击。'),
   h('div',{className:'cb-trace'},
    title('第 '+a.hit+' 击 · 计算过程'),
    h('p',null,'基础 '+p.damage+' → 加算后 '+a.adjusted+' × '+a.scale+' → 限幅后 '+a.modified),
    h('p',null,'格挡 '+a.before.block+' → '+a.block+'，抵挡量 '+a.consumed+'，未挡住 '+a.pending),
    a.redirect&&h('p',null,'奥斯提生命 '+a.before.osty+' → '+a.osty+'，转回原目标 '+a.overflow),
    a.buffered&&h('p',null,'缓冲 '+a.before.buffer+' → '+a.buffer+'，本次原目标损血归零'),
    h('p',null,'目标生命 '+a.before.hp+' → '+(a.before.hp-a.lost)+(a.restored?' → '+a.hp+'（瓶中精灵）':'')+(a.excess?'，超出剩余生命 '+a.excess:'')),
    hint(a.lethal?'此击先记录致死，跳过该结果的 AfterDamageReceived，再检查是否阻止死亡。':a.full&&a.broken?'格挡归零且整数损血为零，破防和完全格挡同时成立。':'每次命中独立结算，扣除生命时舍去小数。未列出的效果不参与试算。'),
    show&&row(btn('追踪扣挡',()=>show('damage')),btn('追踪损血',()=>show('hp')),btn('结果回调',()=>show('results')),btn('死亡判定',()=>show('death'))))))
}

export function CombatPage({state,set,report,read,follow}){
 const data=state||loadSample(...samples[0])
 const {params:p,selected,group}=data
 const blockPanel=useRef()
 const load=(name,params)=>{
  if(blockPanel.current)blockPanel.current.open=!!(params.gain||params.dex||params.frail)
  set(loadSample(name,params))
 }
 const patch=delta=>set({...data,params:{...p,...delta},selected:0,edited:true})
 const groups=report?.combat?.groups||[]
 const active=groups.find(g=>g.key===group)||groups[0]
 const show=key=>set({...data,group:key})
 const isAttack=p.mode==='attack',isBlock=p.mode==='block'
 let r,error
 try{r=simulateCombat(p)}catch(e){error=e.message}
 const number=key=>{
  const [name,min,max]=fields[key]
  return h('label',{key},h('span',null,name),h('input',{type:'number',min,max,step:1,required:true,value:p[key],'aria-label':name,onChange:e=>patch({[key]:e.target.value})}))
 }
 const check=(key,disabled=false)=>h('label',{key},h('input',{type:'checkbox',checked:p[key],disabled,onChange:e=>patch({[key]:e.target.checked})}),labels[key])
 return h('section',{className:'cb-lab'},
  row(h('strong',null,'单目标试算'),h('select',{'aria-label':'试算示例',value:'',onChange:e=>load(...samples[+e.target.value])},
    h('option',{value:'',disabled:true},'切换示例'),...samples.map(([name],i)=>h('option',{key:name,value:i},name))),
    hint(data.name+(data.edited?' · 已调整':'')+' · v0.111.1 基础规则'),btn('重置参数',()=>load(...samples[0]))),
  h('div',{className:'cb-work'},
   h('div',{className:'cb-inputs'},
    row(...Object.entries(modes).map(([k,label])=>btn(label,()=>{if(k!==p.mode)load('手动试算',{hp:p.hp,maxHp:p.maxHp,block:p.block,mode:k})},{key:k,'aria-pressed':p.mode===k}))),
    h('div',{className:'cb-grid'},...['hp','maxHp','block',...(isBlock?['gain','dex']:['damage','hits','cap'])].map(number)),
    isBlock?row(check('frail')):h(Fragment,null,
     isAttack&&h(Fragment,null,title('攻击修正'),h('div',{className:'cb-grid'},number('strength'),number('osty')),
      row(check('weak',p.unpowered),check('vulnerable',p.unpowered),check('unblockable'),check('unpowered')),
      p.unpowered&&hint('未强化时忽略力量、虚弱、易伤和奥斯提转移。'),
      h('details',{ref:el=>{if(el&&blockPanel.current!==el){el.open=!!(p.gain||p.dex||p.frail);blockPanel.current=el}}}, h('summary',null,'攻击前先给目标格挡'),h('div',{className:'cb-grid'},number('gain'),number('dex')),row(check('frail')))),
     !isAttack&&hint('按 Unblockable + Unpowered 计算固定伤害，绕过格挡与奥斯提，不模拟中毒逐次减层。'),
     title('目标保护'),h('div',{className:'cb-grid'},number('buffer')),row(check('intangible'),check('fairy')),
     hint('伤害上限填 0 表示不限制。'+(isAttack?'奥斯提生命填 0 表示未召唤。':''))),
    h(CaseTools,{params:p,valid:!!r,load}),
    hint('仅试算所列效果，忽略其他遗物、附魔、特殊状态及 Mod 补丁。默认双方存活，战斗进行中。切换类型保留生命与已有格挡，其余参数重置。')),
   h('div',{className:'cb-output'},
    error?h('p',{role:'alert',className:'vr-error'},error):h(Breakdown,{p:normalizeCombat(p),r,pick:selected,select:i=>set({...data,selected:i}),show:groups.length?show:null}),
    active?h('div',{className:'cb-evidence'},
     row(title('源码对照'),hint(report.combat.count+' 处定位 · 静态顺序，分支不一定执行')),
     row(...groups.map(g=>btn(groupNames[g.key]||g.title,()=>show(g.key),{key:g.key,'aria-pressed':active===g,title:g.title}))),
     ...active.steps.map((s,i)=>h('div',{key:i,className:'cb-step'},
      btn(h(Fragment,null,h('span',null,s.label),hint(s.path.split('/').at(-1)+' · L'+s.line)),()=>read(s),{className:'vr-btn cb-ref'}),
      s.jump&&btn('分发 ↗',()=>follow(s.jump),{'aria-label':'查看分发 '+s.jump.name,className:'vr-btn link'})))):
     hint('完整源码对照需要在原版图鉴中索引匹配的 code 与 project。试算可独立使用。'))))
}
