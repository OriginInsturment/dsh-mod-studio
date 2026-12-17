import {sensitive} from '../collaboration-safety.mjs'
import {Fragment,useRef,useState} from 'react'
import {studioElement as h} from '../client-bridge.mjs'
import {DispatchDialog,portal,row,selectionRange} from './collaboration.mjs'
import {btn,hint} from './content-ui.mjs'
import {visibleField,displayValue,resolvedValue} from './mechanism-values.mjs'

const limit=18000
// Do not serialise page state, model configuration, file buffers or attachments.
const field=(name,value)=>['string','number','boolean'].includes(typeof value)&&String(value).trim()?name+' · '+value:''
const lines=(...values)=>values.filter(Boolean).join('\n')
export function contentText(kind,x,source){
  return lines([kind,x.title||x.label||x.name,x.className,x.key||x.locKey||x.fieldName,source].filter(Boolean).join(' · '),
    x.descriptionPlain||x.description||x.smartDescription||x.excerpt,
    field('类型',x.type||x.subtype),field('稀有度',x.rarity),field('数值',x.value),field('触发时机',x.timing),
    field('最大生命',x.maxHp),field('初始金币',x.startingGold),field('文件',x.file||(Array.isArray(x.files)?x.files.join('、'):'')))
}
export function mechanismText(item,lib){
  const type=lib?.types?.find(x=>x.id===item.kind)
  const fields=type?.fields||[]
  return lines([type?.name||item.kind,item.name].filter(Boolean).join(' · '),item.text,
    ...fields.filter(f=>visibleField(f,item,fields)===true).map(f=>field(f.name,displayValue(f,resolvedValue(f,item),lib.items))),
    (item.needsSourceReview||item.sources?.some(s=>s.stale))&&'设计来源待复核',
    ...(item.rules||[]).map(r=>lines('细则 · '+r.name,r.text,field('验收',r.test),
      field('状态',r.state),field('验证',r.result),(r.invalidBinding||r.syncRequired)&&'绑定或同步待核对',
      ...[r,...r.extraBindings||[]].map(b=>[b.file,b.method].filter(Boolean).join(' · ')))))
}
export function groupText(group,items,direct,lib){
  const life=group.lifecycle
  const state=id=>life.states?.find(x=>x.id===id)?.name||'未指定'
  return lines('机制 · '+group.name+' · '+(direct?'仅直接成员':'含下级成员')+' · '+items.length+' 项',
    group.description,field('目标',group.goal),field('运行条件',group.condition),field('公共规则',group.commonRule),
    group.original,...(life?.transitions||[]).map(x=>[state(x.from)+' → '+state(x.to),x.name,x.condition].filter(Boolean).join(' · ')),
    ...(life?.steps||[]).map(x=>[x.order,x.name,x.condition,x.effect,x.exception].filter(Boolean).join(' · ')),
    items.map(x=>mechanismText(x,lib)).join('\n\n'))
}
export function promptText(form){
  return lines(field('名称',form.title),field('用途',form.category),field('提示词',form.prompt),field('避免出现',form.negative),
    ...(form.refs||[]).map((r,i)=>field('参考图 '+(i+1)+' 用途',r.purpose)))
}
export function issueText(issue,result){
  return lines(field('问题',issue.title),field('版本',issue.version),field('步骤',issue.steps),
    field('期望和实际',issue.actual),field('频率',issue.frequency),field('相关内容',issue.related),
    result&&field('已有分析（待核实）',issue.analysis))
}

const privatePath=/\b[a-z]:[\\/]|\\\\[^\\/\s]+\\|(?:^|[\s"'=])\/(?:[^/\s]+\/)+|:\/\/[^\s/?#@"<>]+@/im
export function workBrief(category,title,text,area,path){
  if(!text.trim())throw Error('没有可分配的文字。')
  if(area){
    const part=selectionRange({id:category,content:text},area)
    text='仅选段 · L'+part.startLine+'–'+part.endLine+'\n'+part.text
  }
  if(path)text=path+'\n'+text
  if(text.length>limit)throw Error('材料超过 18000 字，请缩小范围或选取片段。')
  if(privatePath.test(text))throw Error('材料可能含本机绝对路径或登录信息，请仅选择安全片段。')
  if(sensitive.test(title+'\n'+text))throw Error('材料可能含凭据或二进制数据，请排除这些内容后再分配。')
  return {category,title,text}
}

// Freeze just the visible, explicitly chosen materials at the time the dialog opens.
export function WorkButton({ctx,label='分配任务…',category,title,text,choices,disabled=false,note,path}){
  const [work,set]=useState(null),[brief,send]=useState(null),[error,warn]=useState('')
  const area=useRef(null)
  const {root,project}=ctx.state
  const open=()=>{
    const list=choices?.()
    set({root,mod:project.modId,title,category,note,list,path,text:typeof text==='function'?text():text})
  }
  const close=()=>{set(null);send(null);warn('')}
  const active=work&&work.root===root&&work.mod===project.modId
  const chosen=active&&work.list?.filter(x=>x.selected)
  const body=active&&(chosen?chosen.map(x=>x.text).join('\n\n'):work.text)
  const length=active&&(body.length+(work.path?work.path.length+1:0))
  function next(part){
    if(!active||ctx.isCurrentProject?.()===false)return
    try{send(workBrief(work.category,work.title,body,part?area.current:null,work.path))}
    catch(e){warn(e.message)}
  }
  return h(Fragment,null,btn(label,open,'tiny',{disabled,title:note||title}),active&&(
    brief?h(DispatchDialog,{ctx,source:{brief},close}):
    portal(h(ctx.Modal,{title:'分配任务 · '+work.title,wide:true,onClose:close},
      h('div',{className:'collab'},
        work.note&&hint(work.note),
        chosen&&h(Fragment,null,hint('勾选 '+chosen.length+' 项，合并为一个任务。'),
          h('div',{style:{maxHeight:140,overflow:'auto'}},work.list.map((x,i)=>h('label',{key:i,style:{display:'block'}},
            h('input',{type:'checkbox',checked:x.selected,onChange:()=>{
              warn('');set({...work,list:work.list.map(y=>y===x?{...y,selected:!y.selected}:y)})
              area.current?.setSelectionRange(0,0)
            }}),x.name)))),
        hint('只读讨论与建议。请核对材料并排除敏感信息。可选中下方文字，仅分配选段。'),
        h('textarea',{ref:area,className:'ms2-input',style:{width:'100%'},readOnly:true,spellCheck:false,
          rows:12,'aria-label':'分配材料',value:body}),
        hint(length+' / '+limit+' 字'+(length>limit?' · 已超限，请缩小范围或选择片段。':'')),
        error&&h('p',{role:'alert'},error),
        row(btn('取消',close),btn('仅分配选段',()=>next(true),'',{disabled:disabled||!body}),
          btn('分配以上材料',()=>next(false),'accent',{disabled:disabled||!body||length>limit})))))))
}
