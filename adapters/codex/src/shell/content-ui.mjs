import {studioElement as h} from '../client-bridge.mjs'
import {designExcerpt} from './content-model.mjs'
export const btn=(text,onClick,cls='',props={})=>h('button',{type:'button',className:'ms2-btn btn '+(cls.includes('accent')?'ac ':'')+(cls.includes('tiny')?'sm ':'')+cls,onClick,...props},text)
export const hint=(...text)=>h('p',{className:'ms2-hint'},...text)
export const bar=(...children)=>h('div',{className:'ct-bar'},...children)
export const box=(title,...children)=>h('section',{className:'cs-box ct-box'},h('h3',null,title),...children)
export const field=(label,control,key)=>h('label',{key,className:'ct-field'+(['名称','类名','卡池','出现方式','遗物池','药水池'].includes(label)?' s2':control?.type==='textarea'?' s4':'')},h('span',null,label),control)
export const input=(value,set,props={})=>h('input',{className:'ms2-input in2',value:value??'',onChange:e=>set(e.target.value),...props})
export const check=(label,value,set)=>h('label',{className:'ct-check'},h('input',{type:'checkbox',checked:!!value,onChange:e=>set(e.target.checked)}),label)
export const select=(label,value,options,set,names={})=>h('select',{'aria-label':label,className:'ms2-select se2',value:value??'',onChange:e=>set(e.target.value)},
  [...new Set(options)].map(k=>h('option',{key:k,value:k},Object.hasOwn(names,k)?names[k]:k)))
export const area=(value,set)=>h('textarea',{className:'ms2-input ms2-textarea',rows:4,value:value||'',onChange:e=>set(e.target.value)})
export const valid=value=>/^[A-Za-z_]\w*$/.test(value||'')
export function Links({ctx,item,code,kind=ctx.tab}){
  const text=designExcerpt(ctx.designDocs||ctx.drafts.design,item)
  const langs=Object.keys(item.localizations||code?.localizations||{}).filter(lang=>/^[a-z]{2,3}$/i.test(lang))
  const file=({keywords:'card_keywords',tips:'static_hover_tips',variables:'static_hover_tips',character:'characters'})[kind]||kind
  const locales=[...new Set((ctx.state.project.localizationFiles||[]).map(path=>path.replaceAll('\\','/').split('/')).filter(parts=>parts.at(-1)===file+'.json').map(parts=>parts.at(-2)).filter(Boolean))]
  return h('div',{className:'ct-links'},
    text&&h('div',null,h('b',null,'设计原文'),h('p',null,text)),
    langs.length>0?hint('语言 · '+langs.join(' · ')):locales.length>0&&hint('已有语言文件 · '+locales.join(' · ')),
    code?.file&&h('code',null,code.file),
    bar(code?.file&&btn(ctx.editor?.label||'打开文件',()=>ctx.openFile(code.file)),
      text&&btn('查看设计文档',()=>ctx.setTab('design')),
      btn('交给 AI',()=>ctx.openAI(['请结合当前工程检查并完善',item.title||item.label||item.className,code?.file||item.fieldName||item.className,text].filter(Boolean).join('\n')))))
}

export const segment=(text,onClick,active,key=text,ariaLabel)=>h('b',{role:'button',tabIndex:0,key,'aria-label':ariaLabel,className:active?'on':'','aria-pressed':active,onClick,
  onKeyDown:e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();onClick()}}},text)

export const upgradeSwitch=(up,toggle)=>h('div',{className:'up'},h('div',{className:'seg2'},
  ...[false,true].map(v=>segment(v?'升级后':'升级前',()=>toggle(v),up===v,String(v),v?'查看升级后':'查看升级前'))))
