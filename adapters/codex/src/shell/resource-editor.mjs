import {useState} from 'react'
import {studioElement as h} from '../client-bridge.mjs'
import {nightResource,checkedResource,beginResource,turnResource,actResource,defaultHud} from './resource-model.mjs'

const div=(className,...nodes)=>h('div',{className},...nodes)
const row=(...nodes)=>div('vf-row',...nodes)
const hint=text=>h('small',null,text)
const button=(text,onClick,disabled=false,props={})=>h('button',{type:'button',className:'mc-action',onClick,disabled,...props},text)
const field=(label,node)=>h('label',{className:'vf-field'},h('span',null,label),node)
const input=(label,value,onChange,props={})=>h('input',{'aria-label':label,className:'mc-control',value,onChange:e=>onChange(e.target.value),...props})
const number=(label,value,update,min=0,max=9999)=>input(label,value,v=>update(v===''?'':Number(v)),{type:'number',min,max,step:1,required:true})
const select=(label,value,onChange,options)=>field(label,h('select',{className:'mc-control','aria-label':label,value,onChange:e=>onChange(e.target.value)},
 ...options.map(([id,name])=>h('option',{key:id,value:id},name))))
const colours=['#6098fa','#f1ae4a','#40c5b0','#b391ff','#ec7d99','#8bc879']
const resourcesOf=catalog=>catalog.filter(x=>x.kind==='resource')

export function resourceDraft(project,spec){
 return {spec:spec||nightResource(project),source:spec?'':'base'}
}

const modes=[['off','关闭'],['display','仅显示'],['switch','单人可切换']]
const clamp=(n,min,max)=>Math.max(min,Math.min(max,n))
function bounds(layout,count){
 const {width,scale,anchor,x,y}=layout
 const w=width*scale/100,h=(48+42*count)*scale/100
 const u=anchor==='right'?1920-w-x:x,v=540+y-h/2
 return {left:clamp(u,8,1920-w-8),top:clamp(v,8,1080-h-8),w,h,u,v}
}
export function overlappingHuds(spec,records){
 if(!spec.hud||spec.hud.mode==='off')return []
 const a=bounds(spec.hud,spec.slots.length)
 return records.filter(r=>{
  if(r.invalid||!r.spec?.hud||r.spec.hud.mode==='off'||r.type===spec.namespace+'.'+spec.name)return false
  const b=bounds(r.spec.hud,r.spec.slots.length)
  return a.left<b.left+b.w&&a.left+a.w>b.left&&a.top<b.top+b.h&&a.top+a.h>b.top
 }).map(r=>r.spec.title+' ('+r.type+')')
}
function HudLayout({spec,state,layout,change,issue}){
 const {mode,anchor}=layout
 const enabled=mode!=='off'
 const set=delta=>change({hud:{...layout,...delta}})
 const adjust=(caption,key,min,max)=>field(caption,number(caption,layout[key],v=>set({[key]:v}),min,max))
 const {left,top,w,h:hgt,u,v}=bounds(layout,spec.slots.length)
 const place=e=>{
  if(!enabled||issue)return
  const rect=e.currentTarget.getBoundingClientRect()
  const cx=1920*(e.clientX-rect.left)/rect.width,cy=1080*(e.clientY-rect.top)/rect.height
  set({anchor:cx<960?'left':'right',x:clamp(Math.round(Math.min(cx,1920-cx)-w/2),0,800),y:clamp(Math.round(cy-540),-450,450)})
 }
 const fraction=i=>100*state.values[i]/spec.slots[i].cap+'%'
 return div('rh-layout',
  div('rs-fields',
   select('表盘模式',mode,value=>set(value==='off'&&issue?{...defaultHud(),mode:'off'}:{mode:value}),modes),
   enabled?h('div',{className:'rs-fields'},
    select('停靠侧',anchor,value=>set({anchor:value}),[['left','左侧 · 水平向右'],['right','右侧 · 水平向左']]),
    div('vf-pair',adjust('水平内缩','x',0,800),adjust('垂直偏移','y',-450,450)),
    div('vf-pair',adjust('面板宽度','width',180,360),adjust('缩放比例','scale',75,150)),
    hint('水平从停靠边向内，垂直从中线向下。缩放比例按百分比填写。'),
    row(button('恢复布局',()=>set({...defaultHud(),mode})),hint('位置与尺寸恢复默认值。')),
    div('vf-info',mode==='switch'?'单人战斗中，轮到自己且可以操作时，点击其他槽切换。联机和回放仅显示。':'显示各槽数值。切换由卡牌、遗物等编排触发。'),
    mode==='switch'&&(spec.slots.length===1||!spec.switches)&&div('mc-alert','已有配置无法切换。请至少保留两个槽，并将每回合切换次数设为正数。')):
    div('vf-info','保留遗物数值计数。要在战斗界面显示各资源槽，请选择「仅显示」或「单人可切换」。')),
  div('rh-view',
   div('rh-caption',h('strong',null,'战斗位置示意'),hint('1920 × 1080')),
   h('div',{className:'rh-scene','data-enabled':enabled&&!issue,onClick:place,'aria-hidden':true},
    div('rh-topbar','战斗界面'),
    div('rh-combatant rh-player','玩家'),div('rh-combatant rh-enemy','敌人'),
    div('rh-energy','能量'),div('rh-cards',...[0,1,2,3,4].map(i=>h('i',{key:i,style:{'--rh-i':i-2}}))),
    div('rh-end','结束回合'),
    enabled&&!issue&&h('div',{className:'rh-marker',style:{left:left/19.2+'%',top:top/10.8+'%',width:w/19.2+'%',height:hgt/10.8+'%'}},
     h('b',null),...spec.slots.map((s,i)=>h('span',{key:i,style:{'--resource-color':s.color}},
      h('i',{style:{width:fraction(i)}})))),
    !enabled&&div('rh-off','表盘已关闭')),
   issue?h('div',{role:'alert',className:'mc-alert'},issue):
    enabled&&div('rh-caption',hint('点击画面定位，也可直接输入坐标。'),hint(Math.round(w)+' × '+Math.round(hgt)+' px'+(left!==u||top!==v?' · 已限位':''))),
   enabled&&div('rh-detail',
    div('rh-caption',h('strong',null,spec.title),hint('剩余切换 '+state.left+' 次')),
    div('rh-items',...spec.slots.map((s,i)=>h('div',{key:i,className:'rh-slot','data-current':state.active===i,style:{'--resource-color':s.color}},
     h('b',{title:s.label},s.label),hint(state.values[i]+' / '+s.cap),
     h('span',{className:'rs-track'},h('span',{style:{width:fraction(i)}}))))),
    hint('沿用当前试算数值。实际位置按窗口边缘限位。'))))
}

function Trial({spec,layout,change,issue}){
 const [state,update]=useState(()=>beginResource(spec))
 const [amount,setAmount]=useState(1)
 const [note,status]=useState('战斗已开始。点「下个回合」恢复资源并刷新切换次数。')
 const [error,warn]=useState(false)
 const current=spec.slots[state.active]
 const action=(kind,slot=-1)=>{
  try{
   const result=actResource(spec,state,kind,slot,kind==='switchResource'?0:amount)
   update(result.state)
   warn(!result.ok)
   status(result.message)
  }catch(e){warn(true);status(e.message)}
 }
 const reset=()=>{
  update(beginResource(spec));warn(false);status('已恢复战斗开始时的初始值。')
 }
 const next=()=>{
  try{
   const result=turnResource(spec,state)
   const index=spec.regenTarget==='active'?state.active:spec.regenTarget
   update(result);warn(false);status('第 '+result.turn+' 回合 · '+spec.slots[index].label+' +'+(result.values[index]-state.values[index])+'，剩余切换 '+result.left+' 次。')
  }catch(e){warn(true);status(e.message)}
 }
 const invalid=!Number.isInteger(amount)||amount<1||amount>9999
 if(layout)return h(HudLayout,{spec,state,layout,change,issue})
 return div('rs-trial',
  row(h('strong',null,spec.title+' · 试算'),hint(state.turn?'第 '+state.turn+' 回合':'战斗开始')),
  div('rs-lifecycle',button('战斗开始',reset),button('下个回合',next,false,{className:'mc-action mc-primary'}),hint('剩余切换 '+state.left+' 次')),
  div('rs-dials',...spec.slots.map((slot,i)=>{
   const active=i===state.active
   return h('button',{key:i,type:'button',className:'rs-meter','aria-label':'切换到'+slot.label,'aria-pressed':active,disabled:active,
    onClick:()=>action('switchResource',i),style:{'--resource-color':slot.color}},
    h('span',{className:'rs-level'},h('b',null,slot.label),hint(active?'当前':'切换'),h('strong',{'data-resource-slot':i},state.values[i]+' / '+slot.cap)),
    h('span',{className:'rs-track'},h('span',{style:{width:100*state.values[i]/slot.cap+'%'}})))
  })),
  div('rs-amount',field('操作数量',number('操作数量',amount,setAmount,1)),button('获得',()=>action('gainResource'),invalid),button('消耗',()=>action('spendResource'),invalid)),
  hint('操作对象 · '+current.label),
  h('div',{className:'rs-result'+(error||invalid?' mc-alert':''),role:'status'},invalid?'操作数量需为 1–9999 的整数。':note),
  hint('修改数值或增减资源槽后，试算从战斗开始重新计算。'))
}

export function ResourceEditor({project,draft,patch,catalog=[]}){
 const {spec,source}=draft
 const candidate=draft.candidate||source||'base'
 const [replacing,confirm]=useState(false)
 const [hudPage,setHudPage]=useState(false)
 const records=resourcesOf(catalog)
 const existing=records.find(x=>x.type===source)
 const change=delta=>patch({spec:{...spec,...delta}})
 const setSlot=(i,key,value)=>change({slots:spec.slots.map((s,j)=>i===j?{...s,[key]:value}:s)})
 const add=()=>{
  let n=spec.slots.length+1
  while(spec.slots.some(s=>s.label==='资源'+n))n++
  change({slots:[...spec.slots,{label:'资源'+n,start:0,cap:10,color:colours[spec.slots.length]}]})
 }
 function remove(i){
  const remap=v=>v==='active'?v:v===i?0:v>i?v-1:v
  change({slots:spec.slots.filter((_,j)=>j!==i),initial:remap(spec.initial),regenTarget:remap(spec.regenTarget)})
 }
 const slots=spec.slots.map((s,i)=>[i,s.label||'资源槽 '+(i+1)])
 const plans=[['base','夜暗 · 每回合 4 魔力'],['upgraded','夜暗 · 每回合 7 当前法力'],
  ...records.map(r=>[r.type,(r.invalid?'失效 · ':'工程 · ')+(r.spec?.title||'')+' · '+r.type])]
 const selected=records.find(r=>r.type===candidate)
 const initial=existing?.spec||nightResource(project,source==='upgraded')
 const load=()=>{
  if(!replacing&&JSON.stringify(initial)!==JSON.stringify(spec)){confirm(true);return}
  patch({source:candidate,candidate:'',spec:structuredClone(selected?.spec||nightResource(project,candidate==='upgraded'))})
  confirm(false)
  setHudPage(false)
 }
 const {hud,...base}=spec
 const layout=hud||{...defaultHud(),mode:'off'}
 let result,issue,layoutIssue
 try{result=checkedResource(base)}catch(e){issue=e.message}
 if(result&&hud)try{checkedResource(spec)}catch(e){layoutIssue=e.message}
 const overlaps=result&&!layoutIssue?overlappingHuds(spec,records):[]
 return div('vf-editor rs-editor',
  div('rs-plans',select('载入方案',candidate,v=>{patch({candidate:v===source?'':v});confirm(false)},plans),
   button(replacing?'确认载入':'载入',load,!!selected&&!selected.spec),
   replacing?row(hint('将替换当前未保存的设置。'),button('保留当前',()=>{patch({candidate:''});confirm(false)})):
   draft.candidate?row(hint('点击载入后替换当前设置。'),button('保留当前',()=>patch({candidate:''}))):
   hint(existing?'已载入 '+existing.file+'。修改类名后可另存。':'夜暗上限为示例值，按设计调整。')),
  selected?.invalid&&div('mc-alert','该资源引用已失效，请核对工程文件。'),
  div('rh-tabs',
   button('资源与试算',()=>setHudPage(false),false,{'aria-pressed':!hudPage}),
   button('游戏表盘',()=>setHudPage(true),false,{'aria-pressed':hudPage}),
   hint('表盘 · '+modes.find(([id])=>id===layout.mode)?.[1])),
  overlaps.length>0&&div('mc-alert','同时持有时表盘可能重叠，请调整位置 · '+overlaps.join('、')),
  !hudPage&&layoutIssue&&h('div',{role:'alert',className:'mc-alert'},layoutIssue+' 请在「游戏表盘」中调整。'),
  div(hudPage?'rs-hud':'rs-main',
   !hudPage&&div('rs-fields',
    div('vf-pair',field('资源名称',input('资源名称',spec.title,v=>change({title:v}))),
     field('类名',input('类名',spec.name,v=>change({name:v}),{spellCheck:false}))),
    div('vf-pair',field('命名空间',input('命名空间',spec.namespace,v=>change({namespace:v}),{spellCheck:false})),
     field('输出目录',input('输出目录',spec.folder,v=>change({folder:v}),{spellCheck:false}))),
    div('rs-settings',h('strong',null,'资源槽'),hint(spec.slots.length+' / 6'),button('＋ 添加槽',add,spec.slots.length>=6)),
    div('rs-slots',
     div('rs-slot',...['颜色','名称','初始值','上限',''].map(hint)),
     ...spec.slots.map((s,i)=>{
      const id='资源槽 '+(i+1)+' '
      return h('div',{className:'rs-slot',key:i},
       input(id+'颜色',s.color,v=>setSlot(i,'color',v),{type:'color',title:s.color}),
       input(id+'名称',s.label,v=>setSlot(i,'label',v)),
       number(id+'初始值',s.start,v=>setSlot(i,'start',v)),
       number(id+'上限',s.cap,v=>setSlot(i,'cap',v),1),
       button('×',()=>remove(i),spec.slots.length===1,{'aria-label':'移除资源槽 '+(i+1),title:'移除 '+s.label}))
     })),
    div('vf-pair',
     select('开场类型',spec.initial,v=>change({initial:Number(v)}),slots),
     field('每回合切换',number('每回合切换',spec.switches,v=>change({switches:v}),0,99))),
    div('vf-pair',
     select('恢复目标',spec.regenTarget,v=>change({regenTarget:v==='active'?v:Number(v)}),[['active','当前类型'],...slots]),
     field('每回合恢复',number('每回合恢复',spec.regen,v=>change({regen:v})))),
    hint('战斗结束时清空。回合开始时恢复并刷新切换次数。')),
   result?h(Trial,{spec:result,layout:hudPage?layout:null,change,issue:layoutIssue,key:JSON.stringify([source,result.initial,result.switches,result.regenTarget,result.regen,result.slots.map(s=>[s.start,s.cap])])}):
    h('div',{role:'alert',className:'mc-alert'},issue+(hudPage?' 请在「资源与试算」中调整。':''))),
  hint(existing?'已建资源需改名另存。旧类及引用保持不变，新表盘需持有新遗物。':'游戏内需持有对应遗物。资源创建后可在可视化编排中引用。'))
}
