import {studioElement as h} from '../client-bridge.mjs'
import {referenceTips,termRef} from './content-terms.mjs'

// The upstream hover-tip section already renders its own static and custom
// chips. Add only the remaining references, including stale ones from disk.
export function FullFormTips({ctx,draft,setDraft}){
  if(!['cards','relics'].includes(ctx.tab))return null
  const native=new Set((ctx.contentTools?.HOVER_TIP_OPTIONS||[]).map(([ref])=>ref))
  native.add('energy')
  for(const tip of ctx.drafts.tips||[])if(tip.key)native.add('custom:'+tip.key)
  const refs=new Map(referenceTips(ctx).filter(t=>!native.has(t.ref)).map(t=>[t.ref,t]))
  const tips=draft.hoverTips||[]
  const selected=[...new Set(tips)].filter(ref=>!native.has(ref))
  const available=[...refs.keys()].filter(ref=>!selected.includes(ref))
  if(!available.length&&!selected.length)return null
  // Both card and relic generators only accept a single identifier after
  // keyword:. Do not promise that a qualified custom keyword will be emitted.
  const presetOnly=ref=>ref.startsWith('keyword:')&&!/^keyword:[A-Za-z0-9_]+$/.test(ref)
  const label=ref=>{
    const item=refs.get(ref)
    if(!item)return '未找到 · '+ref
    return (ref.startsWith('power:')?'状态 · ':'关键词 · ')+item.label+(presetOnly(ref)?'（仅保存到预设）':'')
  }
  const add=e=>{
    const ref=e.target.value
    if(available.includes(ref))setDraft({...draft,hoverTips:[...tips,ref]})
  }
  return h('div',{className:'ms2-keywordGroup'},
    available.length>0&&h('label',{className:'ms2-field'},
      h('span',{className:'ms2-label'},'引用状态或关键词'),
      h('select',{className:'ms2-input','aria-label':'添加悬浮提示',value:'',onChange:add},
        h('option',{value:''},'＋ 添加悬浮提示'),
        available.map(ref=>h('option',{key:ref,value:ref,title:ref},label(ref))))),
    selected.length>0&&h('div',{className:'ms2-keywordChips'},selected.map(ref=>
      h('button',{key:ref,type:'button',className:'ms2-chip is-active',title:ref,'aria-label':'移除悬浮提示 '+ref,
        onClick:()=>setDraft({...draft,hoverTips:tips.filter(x=>x!==ref)})},label(ref),' ×'))),
    selected.some(presetOnly)&&h('p',{className:'ms2-hint'},'自定义关键词引用仅保存到预设，当前不生成悬浮提示。'))
}

// Native keyword chips change one group at a time. Only unlink levels that
// belonged to a removed keyword; moving groups must not discard the value.
export function reconcileLevels(ctx,draft,next){
  if(ctx.tab!=='cards'||!Array.isArray(next.keywords))return next
  const removed=(draft.keywords||[]).filter(ref=>!next.keywords.includes(ref))
  if(!removed.length)return next
  if(next.upgradeKeywordsRemoved?.some(ref=>removed.includes(ref))){
    next={...next,upgradeKeywordsRemoved:next.upgradeKeywordsRemoved.filter(ref=>!removed.includes(ref))}
  }
  const active=new Set([...next.keywords,...(next.upgradeKeywordsAdded||[])])
  const keywords=ctx.drafts.keywords||[],variables=ctx.drafts.variables||[]
  for(const ref of removed){
    const bindings=keywords.filter(k=>termRef(k)===ref)
    if(bindings.length!==1)continue
    const uid=bindings[0].levelVariableUid
    if(!uid||keywords.some(k=>active.has(termRef(k))&&k.levelVariableUid===uid))continue
    const matches=variables.filter(v=>v.uid===uid)
    if(matches.length!==1)continue
    const {className,key}=matches[0]
    if(!className||variables.some(v=>v.uid!==uid&&v.className===className))continue
    const owns=v=>v.className===className&&(!key||v.key===key)
    if(draft.dynamicVars?.some(owns)&&next.dynamicVars?.some(owns)){
      next={...next,dynamicVars:next.dynamicVars.filter(v=>!owns(v))}
    }
  }
  return next
}
