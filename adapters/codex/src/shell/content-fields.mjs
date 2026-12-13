import {labels} from './content-catalog.mjs'
import {invalidTargets,graphIssue} from './content-event.mjs'

const manualNotes={powers:'触发时机和自定义行为需要手写。',relics:'需要玩家选择的动作仅支持回合开始时触发。',events:'选项效果只保存为说明，不生成战斗命令。',enchantments:'附着限制和首次触发逻辑需要手写。'}
const trigger=['turn-start','combat-victory','pickup']
const effects=['draw','energy','block','heal','maxhp','gold','power','none']
export function capabilities(kind,value,project={}){
  const manual=[manualNotes[kind]].filter(Boolean)
  if(project.library==='none'||project.library==='base'&&['potions','enchantments'].includes(kind))manual.push('当前基础库需要手写此类代码。')
  if(['powers','potions'].includes(kind))manual.push('自定义悬浮提示需要手写。')
  let issue=''
  if(kind==='events'){
    const stages=value.stages||[],bad=invalidTargets(stages)[0]
    if(!stages[0]?.options?.length)manual.push('初始页没有可用选项，请添加选项并核对目标页。')
    if(bad)issue='目标页已失效：'+bad.stage+' / '+bad.option+' → '+(bad.target||'未指定')
    else if(!stages.length||stages.some(s=>!s.terminal&&!s.options?.length))issue='每个非结束页至少需要一个选项。'
    else if(stages.some(s=>!s.title?.trim()||s.options?.some(o=>!o.title?.trim())))issue='请填写页面和选项名称。'
    else issue=graphIssue(stages)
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
