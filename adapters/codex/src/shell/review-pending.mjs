import {Fragment,useEffect,useRef,useState} from 'react'
import {studioElement as h} from '../client-bridge.mjs'
import {btn,input,select} from './content-ui.mjs'
import {labels} from './content-catalog.mjs'
import {preparePreset} from './content-form.mjs'
import {pendingFields,resolvePending} from './review-model.mjs'
import {InsightReview} from './insight-review.mjs'
import {suggestPendingClassNames,fillClassSuggestions,rememberPendingClass} from './class-suggestions.mjs'

// The edit buffer and the library both hold real presets. Never put a partial
// entry there, not even while validating what the author has typed.
function check(ctx,entry,patch){
  const {missing,preset}=resolvePending(entry,patch)
  if(missing.length)return '还缺：'+missing.join('、')
  return entry.kind==='character'?'':preparePreset(ctx,preset).issue
}

export async function savePending(ctx,entry,patch,complete){
  const current=()=>ctx.isCurrentProject?.()!==false
  if(!current()||ctx.tab!==entry.kind)throw Error('工程或内容页已切换。')
  if(!Number.isSafeInteger(entry.revision))throw Error('无法核对待补全记录，请重新读取。')
  const issue=check(ctx,entry,patch)
  if(complete&&issue)throw Error(issue)
  const payload={pendingId:entry.id,revision:entry.revision,patch}
  const result=complete
    ?await ctx.commitReview('review-complete',{...payload,confirm:true})
    :await ctx.api('review-progress',{...payload,projectRoot:ctx.state.root})
  if(!current())throw Error('工程已切换，请重新读取保存结果。')
  if(!result?.ok||(complete?result.uid:result.entry?.id)!==entry.id)
    throw Error(result?.error?.message||'未核对到保存结果，请重新读取。')
  return result
}

const optionNames={...labels,'':'请选择',Attack:'攻击',Skill:'技能',Power:'能力',Masculine:'男',Feminine:'女',Neutral:'中性',
  draw:'抽牌',energy:'能量',block:'格挡',heal:'回复生命',maxhp:'增加生命上限',gold:'获得金币',power:'施加状态',none:'无效果'}
function control(ctx,field,value,change){
  const {label,type,options=[]}=field
  if(type==='select')return select(label,value,['',...options],change,{...optionNames,...ctx.contentTools?.TYPE_LABEL,...ctx.contentTools?.RARITY_LABEL})
  if(type==='json'||/描述|文本|说明/.test(label)){
    const text=type==='json'&&value!=null&&typeof value!=='string'?JSON.stringify(value,null,2):value
    return h('textarea',{'aria-label':label,rows:type==='json'?5:3,value:text??'',onChange:e=>change(e.target.value)})
  }
  // Text rather than <input type=number>: invalid or incomplete numeric
  // input must not be silently normalized to the empty string.
  return input(value,change,{'aria-label':label,inputMode:type==='number'?'numeric':undefined,
    placeholder:type==='cost'?'填写数字或 X':undefined})
}

// The author, not the recognizer, supplies the links. A narrative phase
// without lettered choices can be given an explicit continue/exit action.
export function routeEvent(stages,index,optionIndex,target){
  const next=structuredClone(stages)
  const stage=next[index]
  if(stage.terminal||target===stage.id||target&&target!=='END'&&!next.some(s=>s.id===target))throw Error('无效的阶段去向。')
  if(!stage.options.length)stage.options.push({id:'CONTINUE',title:'继续',description:'',target:''})
  const option=stage.options[optionIndex]
  option.target=target
  if(option.id==='CONTINUE'){
    if(!target)stage.options=[]
    else option.title=target==='END'?'结束':'继续'
  }
  const finish=next.some(s=>s.options.some(o=>o.target==='END'))
  if(finish&&!next.some(s=>s.id==='END'))next.push({id:'END',title:'结束',description:'',options:[],terminal:true})
  return finish?next:next.filter(s=>s.id!=='END')
}

function EventRoutes({stages,change}){
  return h('section',{className:'ct-event-routes'},h('strong',null,'阶段去向'),
    h('small',null,'选择每个选项的下一阶段。没有后续时选择“结束事件”。'),
    stages.map((stage,i)=>stage.terminal?null:h('div',{key:stage.id},
      h('b',null,(i+1)+'. '+stage.title),
      (stage.options.length?stage.options:[{title:'本段之后',target:''}]).map((o,j)=>
        h('label',{key:j},h('span',null,o.title,o.description&&h('small',null,o.description)),
          h('select',{'aria-label':stage.title+' · '+o.title+' 的去向',value:o.target,
            onChange:e=>change(routeEvent(stages,i,j,e.target.value))},
            h('option',{value:''},'请选择去向'),
            stages.map((s,k)=>s.id===stage.id||s.id==='END'?null:h('option',{key:s.id,value:s.id},(k+1)+'. '+s.title)),
            h('option',{value:'END'},'结束事件')))))))
}

function PendingForm({ctx,entry,working,onChange,onSave,onReload,suggestion,accept,onSaving}){
  const [error,report]=useState(''),[busy,lock]=useState(false)
  const form=useRef(null),saving=useRef(false)
  const patch=working?.patch||{},stale=working&&working.revision!==entry.revision
  const disabled=!!(busy||ctx.busy||stale)
  let issue='',invalid=false
  try{issue=check(ctx,entry,patch)}catch(e){invalid=true;issue=e.message}
  useEffect(()=>{
    const el=form.current
    el?.focus({preventScroll:true})
    el?.scrollIntoView({block:'nearest'})
  },[entry.id])
  async function save(complete){
    if(saving.current||disabled||invalid||(issue&&complete))return
    saving.current=true
    lock(true);report('');onSaving(true)
    try{
      const result=await savePending(ctx,entry,patch,complete)
      onSave(result,complete,working)
    }catch(e){report(e.message)}
    finally{saving.current=false;lock(false);onSaving(false)}
  }
  function change(key,value){
    report('')
    onChange({name:entry.name,revision:entry.revision,patch:{...patch,[key]:value}})
  }
  return h('div',{className:'ct-pendingForm',ref:form,tabIndex:-1,role:'group','aria-label':'补全 '+entry.name},
    h('div',{className:'ct-pendingBar'},h('strong',null,entry.name),
      suggestion&&btn('采用建议 · '+suggestion,()=>{report('');accept()},'tiny',{disabled}),
      h('small',null,entry.kind==='character'?'保存到角色预设，不切换当前角色。':'保存前不进入预览与写入。')),
    entry.item?.insights?.length>0&&h('details',null,h('summary',null,'提取时的玩法说明'),h(InsightReview,{key:entry.id,item:entry.item})),
    (entry.recognitionRelations?.upgradeFrom||entry.recognitionRelations?.upgradeTo)&&h('small',null,'提取时 · ',
      entry.recognitionRelations.upgradeFrom?'升级自「'+entry.recognitionRelations.upgradeFrom.name+'」':'升级为「'+entry.recognitionRelations.upgradeTo.name+'」',
      entry.recognitionRelations.upgradeEvent?' · 第二幕先古事件':' · 升级途径需核对'),
    entry.recognitionRelations?.starterLine&&h('small',null,'提取时的数量来自初始卡组第 '+entry.recognitionRelations.starterLine+' 行 · 角色归属待确认'),
    entry.recognitionRelations?.energyCap!=null&&h('small',null,'能量上限 '+entry.recognitionRelations.energyCap+' · 设计值'),
    entry.item?.excerpt&&h('details',null,h('summary',null,'提取时的原文'),h('blockquote',null,entry.item.excerpt)),
    h('fieldset',{disabled,className:'ct-pendingFields'},pendingFields(entry).map(field=>{
      const {key,label,required}=field
      const value=Object.hasOwn(patch,key)?patch[key]:entry.values[key]
      if(key==='stages'&&entry.item?.eventParts&&Array.isArray(value))return h(EventRoutes,{key,stages:value,change:next=>change(key,next)})
      return h('label',{key},h('span',null,label,required&&h('small',null,' · 必填')),
        control(ctx,field,value,next=>change(key,next)))
    })),
    stale&&h('p',{role:'alert'},'记录已更新。请复制需要保留的输入，放弃本次输入后再编辑新版。'),
    working&&!stale&&h('small',null,'进度未保存。关闭或刷新前请保存进度。'),
    error&&h('p',{role:'alert'},error),
    h('div',{className:'ct-pendingBar'},
      h('span',{role:'status'},busy?'正在保存…':issue||'信息已齐，确认后即可保存为预设。'),
      working&&btn('放弃本次输入',()=>{report('');onChange(null)},'tiny',{disabled:busy}),
      error&&btn('重新读取',onReload,'tiny',{disabled:busy}),
      btn('保存进度',()=>save(false),'tiny',{disabled:disabled||invalid||!working}),
      btn('补全并保存',()=>save(true),'accent',{disabled:disabled||invalid||!!issue})))
}

function source(ctx,entry){
  const {docId,line}=entry.item||{}
  const title=ctx.designDocs?.find(d=>d.id===docId)?.title||docId||'设计文档'
  return title+(line?' · 第 '+line+' 行':'')
}

export function PendingList({ctx,kind,entries,query,update,reload,compact=false}){
  const [expanded,expand]=useState(()=>!compact||!!ctx.focus?.pendingId||!!ctx.view?.pendingEdits?.size)
  const [id,choose]=useState(ctx.focus?.pendingId),[search,filter]=useState('')
  const [notice,notify]=useState('')
  const [saving,setSaving]=useState(0)
  // Navigation stores this object by project and page. Keep incomplete input
  // here on tab/search changes, never rebase it onto a newer revision.
  const [edits]=useState(()=>ctx.view?.pendingEdits||new Map())
  const [,redraw]=useState(0)
  const list=useRef(null)
  function cache(id,working){
    const warning=JSON.stringify(['pending',ctx.state.root,kind,id])
    if(working){edits.set(id,working);ctx.reviewWarnings?.add(warning)}
    else{edits.delete(id);ctx.reviewWarnings?.delete(warning)}
    rememberPendingClass(ctx,id,working)
    if(ctx.view)ctx.view.pendingEdits=edits
    ctx.publishSave?.('review-progress:'+id,working?'dirty':'idle')
    redraw(n=>n+1)
  }
  if(entries.some(e=>!e?.id||typeof e.name!=='string'||!Number.isSafeInteger(e.revision)||
    !e.values||typeof e.values!=='object'||!Array.isArray(e.missing)))
    return h('div',{role:'alert',className:'ct-reviewPending'},'待补全记录格式异常，未加载表单。',btn('重新读取',reload,'tiny'))
  const rows=entries.filter(e=>e.kind===kind)
  const q=(query??search).trim().toLowerCase()
  const visible=rows.filter(e=>!q||[e.name,e.values.className,e.values.description,e.item?.excerpt,source(ctx,e)].join(' ').toLowerCase().includes(q))
  const selected=visible.find(e=>e.id===id)
  const missing=id&&!rows.some(e=>e.id===id)
  const removed=[...edits].filter(([key])=>!rows.some(e=>e.id===key))
  if(!rows.length&&!missing&&!removed.length)return null
  const suggestions=suggestPendingClassNames(ctx,entries,edits)
  const candidates=visible.filter(entry=>suggestions.has(entry.id))
  function fill(targets){
    if(saving)return
    const count=fillClassSuggestions(ctx,entries,targets,edits,suggestions,cache)
    notify(count?'已填入 '+count+' 项类名，可修改。请逐项保存。':'建议已变化，请重新核对。')
  }
  function saved(result,complete,working){
    if(edits.get(id)===working)cache(id,null)
    if(complete){
      if(list.current)ctx.navigate(kind,{id:result.uid})
      return
    }
    update(result.entry)
    notify('已保存进度，仍为待补全。')
  }
  const count=visible.length+(q?' / '+rows.length:'')
  return h(Fragment,null,
    compact&&btn(h(Fragment,null,'待补全 ',count,edits.size>0&&' · 未保存 '+edits.size,
      h('svg',{'aria-hidden':true,width:14,height:14,viewBox:'0 0 16 16'},h('path',{d:expanded?'M3 10l5-5 5 5':'M3 6l5 5 5-5',fill:'none',stroke:'currentColor',strokeWidth:1.6}))),
      ()=>expand(!expanded),'tiny ct-pendingToggle',{'aria-expanded':expanded,'aria-controls':'ct-pending-body',disabled:!!saving}),
    h('section',{className:'ct-reviewPending',ref:list,'aria-label':'待补全',id:compact?'ct-pending-body':undefined,hidden:!expanded},
    h('div',{className:'ct-pendingBar'},h('strong',null,'待补全 · '+count),
      query==null&&input(search,filter,{type:'search','aria-label':'搜索待补全角色',placeholder:'搜索待补全角色'}),
      h('small',{role:'status'},notice||'不计入正式预设')),
    candidates.length>0&&h('div',{className:'ct-pendingBar'},
      h('small',null,'英文类名可修改。仅填入当前列表的空项或替换旧编码占位名，请逐项选择“保存进度”或“补全并保存”。'),
      candidates.length>1&&btn('批量填入类名 · '+candidates.length,()=>fill(candidates),'tiny',{disabled:!!saving||!!ctx.busy})),
    missing&&h('p',{role:'status'},'未找到这条待补全记录，请检查已保存的预设。'),
    removed.map(([key,{name,patch}])=>h('details',{key,open:true},
      h('summary',null,(name||'待补全记录')+'已移出列表，以下为未保存的输入，请复制需要保留的内容。'),
      pendingFields({kind}).filter(f=>Object.hasOwn(patch,f.key)).map(f=>
        h('p',{key:f.key},f.label+'：'+(patch[f.key]===''?'（空白）':Array.isArray(patch[f.key])?JSON.stringify(patch[f.key]):patch[f.key]))),
      btn('放弃本次输入',()=>cache(key,null),'tiny'))),
    !visible.length&&rows.length>0&&h('small',null,'没有符合搜索条件的待补全记录。'),
    h('div',{className:'ct-pendingList'},visible.map(entry=>
      h('button',{type:'button',key:entry.id,'data-pending-id':entry.id,'aria-expanded':selected===entry,
        onClick:()=>{choose(selected===entry?null:entry.id);notify('')}},
        h('strong',null,entry.name),h('small',null,source(ctx,entry)),
        suggestions.has(entry.id)&&h('small',{title:suggestions.get(entry.id)},'建议 · '+suggestions.get(entry.id)),
        h('span',null,edits.has(entry.id)?'进度未保存':entry.missing.length?'缺：'+entry.missing.join('、'):'信息已齐，待保存')))),
    selected&&h(PendingForm,{key:selected.id,ctx,entry:selected,working:edits.get(selected.id),
      suggestion:!saving&&suggestions.get(selected.id),accept:()=>fill([selected]),
      onSaving:active=>setSaving(n=>n+(active?1:-1)),
      onChange:working=>{cache(selected.id,working);notify('')},onSave:saved,onReload:reload})))
}

export function PendingEntries({ctx,kind,query,compact}){
  const root=ctx.state.root
  const [entries,set]=useState(null),[error,report]=useState(''),[attempt,retry]=useState(0)
  useEffect(()=>{
    if(!root||!ctx.api)return
    let active=true
    ctx.api('review-state',{projectRoot:root}).then(result=>{
      if(!active||ctx.isCurrentProject?.()===false)return
      if(!result?.ok||!Array.isArray(result.pending))throw Error('待补全记录无法读取。')
      if(result.recovery)throw Error('请先在「提取复核」中恢复未完成的导入。')
      set(result.pending);report('')
    }).catch(e=>{if(active)report(e.message)})
    return ()=>{active=false}
  },[root,kind,attempt])
  const reload=()=>retry(n=>n+1)
  if(error)return h('div',{role:'alert',className:'ct-reviewPending'},error,btn('重新读取',reload,'tiny'))
  if(!entries)return ctx.focus?.pendingId?h('p',{role:'status'},'正在读取待补全记录…'):null
  return h(PendingList,{ctx,kind,entries,query,compact,reload,update:entry=>set(list=>list.map(e=>e.id===entry.id?entry:e))})
}
