import {studioElement as h} from '../client-bridge.mjs'
import {flowHost,methods,triggers,needsEnemy,isAttack} from './flow-model.mjs'

const modelOf=r=>flowHost[r.flow.trigger]
const methodOf=r=>methods[r.flow.trigger]
const kinds={CardModel:'卡牌',RelicModel:'遗物',PowerModel:'状态'}
const folders={CardModel:'Cards',RelicModel:'Relics',PowerModel:'Powers'}
const rarity={Common:'普通',Uncommon:'罕见',Rare:'稀有'}
const draftModel=draft=>draft.options.cardType?'CardModel':draft.options.powerType?'PowerModel':'RelicModel'
const hint=msg=>h('small',null,msg)
const grid=(...children)=>h('div',{className:'fc-grid'},...children)
const field=(label,node)=>h('label',{className:'vf-field'},h('span',null,label),node)
const input=(label,value,set,props={})=>field(label,h('input',{className:'mc-control','aria-label':label,value,onChange:e=>set(e.target.value),...props}))
const select=(label,value,set,options)=>field(label,h('select',{className:'mc-control','aria-label':label,value,onChange:e=>set(e.target.value)},
 ...Object.entries(options).map(([key,name])=>h('option',{key,value:key},name))))
export const eligibleFlows=item=>item.rules.filter(r=>r.flow&&!r.file&&!r.invalidBinding&&!r.extraBindings?.length)
export function flowClassDraft(item,project,model){
 const rules=eligibleFlows(item)
 const first=model?rules.find(r=>modelOf(r)===model):rules[0]
 model=modelOf(first)
 const folder=folders[model],setting=project.layout?.modules?.[folder.toLowerCase()]
 const cardType=first.flow.steps.some(s=>isAttack(s.action))?'Attack':'Skill'
 const options=model==='CardModel'?{cardType,cost:1,rarity:'Common'}:model==='RelicModel'?{rarity:'Common'}:{powerType:'Buff'}
 return {name:'',namespace:setting?.ns||project.namespace||project.modId,folder:setting?.dir||'Scripts/'+folder,ruleIds:[first.id],options}
}
export function classIssue(item,draft){
 if(!draft.ruleIds.length)return '请至少选择一条编排。'
 const selected=eligibleFlows(item).filter(r=>draft.ruleIds.includes(r.id))
 if(selected.length!==draft.ruleIds.length||selected.some(r=>modelOf(r)!==draftModel(draft)))return '编排已变化，请重新打开。'
 if(new Set(selected.map(methodOf)).size!==selected.length)return '同一回调只能选择一条编排。'
 if(!/^[a-zA-Z_]\w{0,79}$/.test(draft.name))return '类名请使用英文标识符。'
 if(!draft.namespace||!draft.folder)return '请填写命名空间和工程内的输出目录。'
 if('cost' in draft.options&&!/^[0-9]$/.test(String(draft.options.cost)))return '费用需为 0–9 的整数。'
}
export function FlowClassEditor({item,project,draft,patch}){
 const {name,namespace,folder,ruleIds,options}=draft
 const model=draftModel(draft),card=model==='CardModel',power=model==='PowerModel'
 const rules=eligibleFlows(item),available=rules.filter(r=>modelOf(r)===model)
 const selected=available.filter(r=>ruleIds.includes(r.id))
 const used=new Set(selected.map(methodOf))
 const hosts=Object.fromEntries(rules.map(r=>[modelOf(r),kinds[modelOf(r)]]))
 const option=(key,value)=>patch({options:{...options,[key]:value}})
 const target=selected.some(r=>r.flow.steps.some(needsEnemy))?'单个敌人':'自身'
 const defaults=card?'无色牌池 · '+target+' · 默认不可升级':power?'计数叠层 · 默认合并':'共享遗物池'
 return h('div',{className:'vf-editor fc-editor'},
  grid(select('内容类型',model,next=>patch({...flowClassDraft(item,project,next),name}),hosts),
   input('类名',name,v=>patch({name:v}),{placeholder:card?'FrostStrike':power?'FrostPower':'FrostDial',maxLength:80,spellCheck:false})),
  grid(input('命名空间',namespace,v=>patch({namespace:v}),{maxLength:180,spellCheck:false}),
   input('输出目录',folder,v=>patch({folder:v}),{spellCheck:false})),
  h('div',{className:'fc-grid fc-options'},
   card&&select('卡牌类型',options.cardType,v=>option('cardType',v),{Attack:'攻击',Skill:'技能',Power:'能力'}),
   card&&input('费用',options.cost,v=>option('cost',v===''?'':Number(v)),{type:'number',min:0,max:9,step:1}),
   power?select('状态类型',options.powerType,v=>option('powerType',v),{Buff:'增益',Debuff:'减益'}):
    select('稀有度',options.rarity,v=>option('rarity',v),rarity)),
  h('div',{className:'vf-row'},h('strong',null,'绑定编排 · '+selected.length),hint('每个回调可选一条，已有绑定的细则不参与。')),
  h('div',{className:'fc-choices'},...available.map(rule=>{
   const checked=ruleIds.includes(rule.id),method=methodOf(rule),conflict=!checked&&used.has(method)
   const toggle=()=>patch({ruleIds:checked?ruleIds.filter(id=>id!==rule.id):[...ruleIds,rule.id]})
   return h('label',{key:rule.id,className:'fc-choice'+(checked?' active':'')},
    h('input',{type:'checkbox',checked,disabled:conflict,onChange:toggle,'aria-label':rule.name}),
    h('span',null,h('b',null,rule.name),hint(conflict?'同一回调已选，请先取消另一条。':triggers[rule.flow.trigger]+' · '+rule.flow.steps.length+' 步')),
    h('code',null,method))
  })),
  h('div',{className:'vf-info'},h('code',null,folder+'/'+(name||'类名')+'.cs'),
   hint((project.library==='base'?'BaseLib':project.library==='ritsu'?'RitsuLib':'请核对框架')+' · '+defaults+'。只新建可编辑的 C# 文件并绑定方法。')),
  hint('素材、本地化与升级效果需另行配置。生成后仍需编译并进游戏验证。'))
}
