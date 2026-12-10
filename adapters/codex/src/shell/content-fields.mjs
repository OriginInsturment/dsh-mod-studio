import {studioElement as h} from '../client-bridge.mjs'
import {btn,hint,bar,input,check,select,field,area} from './content-ui.mjs'
import {labels,pools} from './content-catalog.mjs'
import {EventFields,invalidTargets} from './content-event.mjs'

const manualNotes={powers:'触发时机和自定义行为需要手写。',relics:'需要玩家选择的动作仅支持回合开始时触发。',events:'选项效果只保存为说明，不生成战斗命令。',enchantments:'附着限制和首次触发逻辑需要手写。'}
const trigger=['turn-start','combat-victory','pickup']
const effects=['draw','energy','block','heal','maxhp','gold','power','none']
const names={...labels,draw:'抽牌',energy:'获得能量',block:'获得格挡',heal:'回复生命',maxhp:'增加生命上限',gold:'获得金币',power:'施加状态',none:'无效果','':'请选择'}
export function capabilities(kind,value,project={}){
  const manual=[manualNotes[kind]].filter(Boolean)
  if(project.library==='none'||project.library==='base'&&['potions','enchantments'].includes(kind))manual.push('当前基础库需要手写此类代码。')
  if(['powers','potions'].includes(kind))manual.push('自定义悬浮提示需要手写。')
  let issue=''
  if(kind==='events'){
    const stages=value.stages||[],bad=invalidTargets(stages)[0]
    if(bad)issue='目标页已失效：'+bad.stage+' / '+bad.option+' → '+(bad.target||'未指定')
    else if(!stages.length||stages.some(s=>!s.terminal&&!s.options?.length))issue='每个非结束页至少需要一个选项。'
    else if(stages.some(s=>!s.title?.trim()||s.options?.some(o=>!o.title?.trim())))issue='请填写页面和选项名称。'
  }
  if(kind==='relics'){
    if(!value.rarity||!trigger.includes(value.timing))issue='请先选择稀有度和触发时机。手写逻辑不会自动转成预设。'
    else if(!effects.includes(value.effect))issue='请选定可生成的遗物效果。'
    else if(value.effect==='power'&&!/^[A-Za-z_]\w*$/.test(value.powerName||''))issue='请填写状态类名。'
    else if(value.effect!=='none'&&!(value.value>=1))issue='效果数值至少为 1。'
    if(value.timings?.length>1||value.timings?.some(t=>!trigger.includes(t)))manual.push('原始时机为 '+value.timings.map(t=>labels[t]||t).join('、')+'。此处仅生成所选单一时机。')
  }
  if(kind==='potions'&&['cards','heal','energy'].some(k=>value[k]<0))issue='药水数值不能为负数。'
  return {manual,issue}
}
export function timingChange(value){
  if(!Array.isArray(value.timings))return null
  const original=value.timings, selected=value.timing
  const missed=original.filter(k=>k!==selected).map(k=>labels[k]||k)
  const hook={'turn-start':'AfterPlayerTurnStart','combat-victory':'AfterCombatVictory',pickup:'AfterObtained'}[selected]
  const otherHooks=(value.hooks||[]).filter(name=>name!==hook)
  const comparison='原代码：'+(original.map(k=>labels[k]||k).join('、')||'未识别')+' → 当前预设：'+(labels[selected]||'未选择')
  const message=[comparison,missed.length&&'未覆盖：'+missed.join('、'),otherHooks.length&&'需核对手写方法：'+otherHooks.join('、')].filter(Boolean).join('。')
  return {message,changed:!!selected&&(!original.includes(selected)||!!missed.length||!!otherHooks.length)}
}
export function potionSummary(x){
  const effects=Object.entries({cards:'抽牌',energy:'能量',heal:'回复生命'}).filter(([k])=>x[k]>0).map(([k,name])=>name+' '+x[k])
  return [labels[x.usage]||x.usage||'时机未识别',labels[x.target]||x.target||'目标未识别',effects.join('、')||'未配置基础效果'].join(' · ')
}
const effectNotes={powers:'叠层与独立实例见基本设置；特殊行为需手写触发',relics:'按选定的单一时机触发',potions:'使用时结算基础效果；自定义效果需代码',enchantments:'附着限制和首次触发需手写'}
const notes={基本:'名称、类型与归属',效果:'按顺序结算；升级值写在每一行右侧',词条:'关键词、提示、动态数值，在“词条”页统一管理',升级:'费用与升级变化',文本:'名称和描述的本地化',页面与选项:'页面、选项与跳转目标'}
export const section=(title,...children)=>sectionNote(title,notes[title],...children)
const sectionNote=(title,note,...children)=>h('details',{className:'sect',open:!['升级','文本'].includes(title)},
  h('summary',null,title,h('small',null,note)),
  title==='基本'?children:h('div',{className:title==='词条'?'kw ct-termsBody':title==='效果'||title==='页面与选项'?'ct-sectionBody':'fm2'},...children))
export function ContentFields({ctx,draft:x,setDraft,inline,pendingPage}){
  const {tab,state:{project},drafts,contentTools:tools}=ctx
  const set=(key,value)=>setDraft({...x,[key]:value})
  const text=(label,k,large=false)=>field(label,(large?area:input)(x[k],v=>set(k,v)))
  const flag=(label,k)=>check(label,x[k],v=>set(k,v))
  const num=(label,k,min=0)=>field(label,input(x[k],v=>set(k,Number(v)),{type:'number',min}))
  const pick=(label,k,values,opts=names)=>field(label,select(label,x[k],[...values,...(x[k]?[x[k]]:[])],v=>set(k,v),opts))
  const power=tab==='powers',relic=tab==='relics',potion=tab==='potions',event=tab==='events',enchant=tab==='enchantments'
  const poolKey=pools[tab]
  const poolNames=poolKey?['',drafts.character?.[poolKey],...(project[poolKey+'s']||[]).map(p=>p.className)].filter(k=>k!=null):[]
  const tips=(drafts.tips||[]).map(t=>['custom:'+t.key,t.label])
  const existing=x.hoverTips||[]
  return h('div',null,
    section('基本',h('div',{className:'fm2'},
      text('名称','title'),text('类名','className'),
      power&&pick('类型','powerType',['Buff','Debuff','None']),power&&pick('叠加方式','stackType',['Counter','Single','None']),
      power&&pick('实例','instanceType',['None','Instanced']),
      (relic||potion)&&pick('稀有度','rarity',relic?['','Starter','Common','Uncommon','Rare','Boss','Shop','Event','Ancient']:['Common','Uncommon','Rare'],{'':'请选择',...tools.RARITY_LABEL}),
      poolKey&&pick(relic?'遗物池':'药水池','pool',poolNames,{'':'默认池'}),
      relic&&flag('初始遗物','starter'),relic&&check('可在商店出现',x.shop!==false,v=>set('shop',v)),
      potion&&pick('使用时机','usage',['CombatOnly','AnyTime','Automatic','None']),
      potion&&pick('使用目标','target',['Self','AnyEnemy','AllEnemies','None']),
      enchant&&h('div',{className:'s2'},flag('显示数值','showAmount'),hint('数值显示在卡面的附魔标记处；关闭后保留附文。')),event&&text('出现幕','act'),
      check('启用',x.enabled!==false,v=>set('enabled',v)))),
    event?section('页面与选项',h(EventFields,{draft:x,setDraft,pendingPage})):sectionNote('效果',effectNotes[tab],
      power&&text('动态描述','smartDescription',true),
      relic&&h('div',{className:'fm2'},pick('触发时机','timing',['',...trigger]),pick('效果','effect',['',...effects]),
        x.effect!=='none'&&num('效果数值','value',1),x.effect==='power'&&text('状态类名','powerName')),
      relic&&timingChange(x)&&hint(timingChange(x).message),
      potion&&h('div',{className:'fm2'},num('抽牌','cards'),num('能量','energy'),num('回复生命','heal')),
      enchant&&text('卡面附文','extraText',true),
      btn('交给 AI 扩展',()=>ctx.openAI('请结合工程完善 '+x.className+' 的效果。'),'tiny')),
    (relic||power||potion)&&section('词条',relic?bar(
      select('添加提示','',['',...tips.map(([key])=>key)],v=>{if(v)set('hoverTips',[...new Set([...existing,v])])},{'':'添加悬浮提示',...Object.fromEntries(tips)}),
      btn('新建提示',()=>inline('tips'),'tiny'),
      existing.map(v=>btn(v+' ×',()=>set('hoverTips',existing.filter(k=>k!==v)),'tiny',{key:v})),
      hint('动态数值和其他提示可在完整表单编辑。')):bar(hint('自定义悬浮提示需要手写。'),btn('交给 AI 添加词条',()=>ctx.openAI('为 '+x.className+' 添加提示，优先复用已有词条。'),'tiny'))),
    section('文本',(relic||potion)&&flag('手动编辑描述','descriptionManual'),
      (relic||potion)&&!x.descriptionManual?hint('采用实时预览中的自动描述。'):text('描述','description',true),
      power&&text('远程描述','remoteDescription',true),relic&&text('风味文字','flavor',true)))
}
