import {ResourcePage} from './resource-page.mjs'
import {useState,Fragment} from 'react'
import {studioElement as h} from '../client-bridge.mjs'
import {effectRows,appearances,editKeyword,attachLevel,titles,targetFile} from './content-model.mjs'
import {ProtoPage} from './prototype.mjs'
import {EventSummary,StageRemoval} from './content-event.mjs'
import {keepEventEffects} from './copy-guard.mjs'
import {potionSummary,capabilities,timingChange} from './content-fields.mjs'
import {preparePreset} from './content-form.mjs'
import {Badge} from './content-detail.mjs'
import {FullFormTips,reconcileLevels} from './full-form-tips.mjs'
import {meta,kindOf} from './content-catalog.mjs'
import {TermEditor,termRef} from './content-terms.mjs'
import {FormatArea,FormatField} from './vanilla-format.mjs'
import {btn,hint,bar,input,check,select,field} from './content-ui.mjs'
import {powerDurationIssue} from '../power-duration.mjs'

const unique=xs=>[...new Set(xs.filter(Boolean))]
const durations={none:'不自动递减',enemy:'敌方回合结束',owner:'持有者一侧回合结束'}
function powerDuration(draft,setDraft,library){
  const blocked=powerDurationIssue({...draft,durationTick:'enemy'},library)
  const active=draft.durationTick!==undefined&&draft.durationTick!=='none'
  const options=blocked?['none']:Object.keys(durations)
  const value=draft.durationTick===undefined?'none':draft.durationTick
  return h('div',null,field('持续时间',h('select',{'aria-label':'持续时间',className:'ms2-input',
    value:options.includes(value)?value:'',disabled:!!blocked&&!active,
    onChange:e=>setDraft({...draft,durationTick:e.target.value})},
    !options.includes(value)&&h('option',{value:'',disabled:true},'当前设置不可用'),
    options.map(k=>h('option',{key:k,value:k},durations[k])))),
    hint(blocked||'自动递减时，施加的层数就是剩余时长。指定一方回合结束时减 1 层。'),
    !blocked&&value==='owner'&&hint('按阵营判断，联机同侧额外回合也会计入。'),
    !blocked&&active&&hint('游戏设置 SkipNextDurationTick 时会跳过一次递减，例如玩家受到减益时。'))
}
// Native selects otherwise display their first option even when the value
// is missing or the project defines a type the default list doesn't know.
export function CompleteSelect({value,options=[],labels={},...attrs}){
  const current=value??''
  const choices=options.includes(current)?options:[current,...options]
  return h('select',{...attrs,value:current,className:'ms2-input'},[...new Set(choices)].map(k=>
    h('option',{key:k,value:k},Object.hasOwn(labels,k)&&labels[k]||k||'请选择')))
}
function cardExtras(ctx,draft,setDraft){
  const {drafts,state:{project}}=ctx
  const appearance=Object.hasOwn(appearances,draft.appearance)?draft.appearance:draft.starter?'starter':kindOf(ctx,draft)==='derived'?'generated':'pool'
  const heroes=unique([draft.starterFor,drafts.character?.className,...[...(drafts.characters||[]),...(project.characters||[])].map(x=>x.className)])
  const effects=effectRows(draft)
  const levels=(drafts.keywords||[]).filter(k=>k.levelVariableUid&&draft.keywords?.includes(termRef(k))).map(k=>{
    const variable=drafts.variables?.find(v=>v.uid===k.levelVariableUid)
    if(!variable)return null
    const level=draft.dynamicVars?.find(x=>x.className===variable.className)?.value
    return field((k.label||termRef(k))+'等级（选填）',input(level??'',v=>setDraft(attachLevel(draft,variable,v)),{type:'number',min:1}))
  })
  return h('div',{className:'ms2-section'},
    h('div',{className:'ms2-fields'},
      field('出现方式',select('出现方式',appearance,Object.keys(appearances),appearance=>setDraft({...draft,appearance}),appearances)),
      draft.starter&&field('起始角色',select('起始角色',draft.starterFor||'',['',...heroes],starterFor=>setDraft({...draft,starterFor}),{'':'默认角色'})),
      ...levels),
    hint('出现方式仅作记录，不改变卡池或起始牌设置。'),
    effects.length>0&&hint('升级前 → 升级后：'+effects.map(e=>e.label+' '+e.value+' → '+e.after).join('，')),
    !effects.length&&!draft.semanticEffects?.length&&draft.descriptionManual&&draft.description?.trim()&&hint('卡面描述是本地化文本，不会自动生成效果。'))
}
function EnchantSample({ctx,draft,keywordIndex}){
  const [after,show]=useState(true)
  const {contentTools:tools,t,drafts,state:{project}}=ctx
  const card=drafts.cards?.[0]||project.cards?.[0]||tools.newCard?.()||{title:'示例牌'}
  const base=card.descriptionPlain||card.description||tools.generateCardDescription(card)||''
  const text=[base,after&&draft.extraText].filter(Boolean).join('\n')
  return h('div',{className:'ct-cardPreview'},h('b',null,'卡面示意 · 不修改卡牌'),
    bar(...['附魔前','附魔后'].map((label,i)=>btn(label,()=>show(!!i),'tiny'+(after===!!i?' accent':''),{key:i,'aria-pressed':after===!!i}))),
    h('div',{className:'ct-sampleCard'},h(tools.GameCard,{t,card,size:'small',rich:text,keywordIndex,showStatus:false}),
      after&&draft.showAmount===true&&h('span',{className:'ct-sampleAmount','aria-label':'示意数值'},'×2')))
}
export function ContentPreview({ctx,draft,keywordIndex,description=draft.description,children}){
  const {tab}=ctx
  return h('div',{className:'panel ct-previewHead'},tab!=='events'&&h(Badge,{ctx,item:draft}),
    h('div',{className:'dname'},draft.title||draft.className),h('div',{className:'dsub'},meta(ctx,draft)),
    h('div',{className:'dtx'},description||draft.smartDescription||draft.stages?.[0]?.description||'暂无说明'),
    tab==='potions'&&hint(potionSummary(draft)),
    tab==='enchantments'&&h(EnchantSample,{ctx,draft,keywordIndex}),draft.flavor&&h('i',null,draft.flavor),
    tab==='events'&&h(EventSummary,{stages:draft.stages}),children)
}
function OutputFiles({ctx,draft}){
  const {tab,state:{project}}=ctx
  const manual=project.library==='none'||(project.library==='base'&&['potions','enchantments'].includes(tab))
  return h('div',{className:'panel ct-files'},h('b',null,'预计生成文件'),
    draft.enabled===false?hint('预设已停用。'):h(Fragment,null,manual?hint('当前基础库需要手写此类代码。'):h('code',null,targetFile(tab,draft)),
      h('code',null,project.modId+'/localization/zhs/'+tab+'.json'),hint('文件和冲突以写入预览为准。')))
}

export function Editor({ctx,props,draft,setDraft,save,keywordIndex,editing,form={},error,conflict,cancel,back,copy,status,retry,dialog}){
  const {tab,drafts,state:{project},contentTools:tools}=ctx
  const [inline,setInline]=useState(null)
  const [artPicker,selectArt]=useState(false)
  const artRole=({cards:'cards',relics:'relics',powers:'powers',potions:'potions',enchantments:'icons'})[tab]
  const [pendingPage,setPendingPage]=useState(null)
  const [removal,askRemoval]=useState(null)
  const [eventWarning,warnEvent]=useState('')
  function updateFullEvent(next){
    setPendingPage(null)
    if(next.stages.length<draft.stages.length){
      const missing=draft.stages.find(s=>!next.stages.includes(s))
      if(missing){setPendingPage(missing);return}
    }
    const {preset,issue}=keepEventEffects(draft,next)
    if(issue){warnEvent(issue);return}
    warnEvent('')
    setDraft(preset)
  }
  const start=(kind,key)=>setInline({kind,key})
  const [discard,confirmDiscard]=useState(false)
  const onCancel=()=>confirmDiscard(true)
  const issue=conflict?'正式预设已变更、已删除或缺少原始记录。草稿已保留，可复制为新预设或放弃草稿。':
    preparePreset(ctx,draft).issue||(tab==='powers'&&powerDurationIssue(draft,project.library))
  const onSave=()=>{if(!issue)return save(draft)}
  function attach(x){
    const {kind,key}=inline
    const field=key||({tips:'hoverTips',variables:'dynamicVars',powers:'powers',keywords:'keywords'})[kind]
    const ref=kind==='keywords'?termRef(x):kind==='tips'?'custom:'+x.key:kind==='variables'?{className:x.className,key:x.key,value:x.value||0,upgrade:0}:{name:x.className,amount:1,upgrade:0,target:'card'}
    setDraft(kind==='keywords'?editKeyword(draft,field,ref):{...draft,[field]:[...new Set([...(draft[field]||[]),ref])]});setInline(null)
  }
  const Form=tools[({cards:'Card',powers:'Power',relics:'Relic',potions:'Potion',events:'Event',enchantments:'Enchantment'})[tab]+'PresetForm']
  const manual=capabilities(tab,draft,project).manual
  if(tab==='powers')manual[0]='其他触发时机和自定义行为需要手写。'
  const studio={
    formatArea:FormatArea,formatField:FormatField,
    select:CompleteSelect,powers:drafts.powers,
    duration:tab==='powers'&&powerDuration(draft,setDraft,project.library),
    removeOption:(stage,option)=>{
      const remove=()=>setDraft({...draft,stages:draft.stages.map(s=>s!==stage?s:
        {...s,options:s.options.filter(o=>o!==option)})})
      if(option.effects?.length)askRemoval({draft,option,remove})
      else remove()
    },
    tips:(tab==='cards'||tab==='relics')&&h(FullFormTips,{ctx,draft,setDraft}),
    extra:tab==='cards'?cardExtras(ctx,draft,setDraft):
      tab==='potions'?field('药水池',input(draft.pool||'',pool=>setDraft({...draft,pool}))):
      tab==='events'?check('生成代码',draft.enabled!==false,enabled=>setDraft({...draft,enabled})):
      tab==='relics'&&timingChange(draft)?hint(timingChange(draft).message):null,
    preview:tab==='events'?h(EventSummary,{stages:draft.stages}):
      tab==='enchantments'?h(EnchantSample,{ctx,draft,keywordIndex}):
      tab==='potions'?hint(potionSummary(draft)):
      tab==='powers'?hint('持续时间 · '+(powerDurationIssue(draft,project.library)||durations[draft.durationTick??'none'])+'。可设置叠层与独立实例，特殊行为需手写触发。'):null
  }
  function updatePreset(next){
    if(tab==='events')return updateFullEvent(next)
    if(tab==='cards'&&next.portrait!==draft.portrait){
      next={...next}
      delete next.image
      delete next.imageExists
      delete next.imageResPath
    }
    if(tab==='cards')next=reconcileLevels(ctx,draft,next)
    if(tab==='cards'&&draft.starter!==next.starter)next={...next,starterFor:next.starter?drafts.character?.className||'':''}
    setDraft(next)
  }
  const note={idle:'已保存预设',saving:'正在暂存…',saved:'草稿已暂存',error:'暂存失败'}[status]
  return h(ProtoPage,{page:tab==='cards'?'cards':'content',className:'ct-page ct-editor ct-edit-'+tab+' ct-full'},
    h('section',{className:'hero'},h('h2',null,titles[tab]),h('p',null,project.modId)),
    h('div',{className:'bar3 ct-editActions'},btn('← 返回库',back||(()=>setDraft(null)),'',{title:'返回内容库并保留草稿'}),h('b',{className:'ct-editTitle',title:draft.title||draft.className},(editing?'编辑':'新建')+'预设 · '+(draft.title||draft.className)),
      h('span',{role:'status',className:'pill2 loc ct-saveStatus','data-status':status},note),
      status==='error'&&btn('重试暂存',retry,'tiny'),h('span',{className:'ct-spacer'}),
      artRole&&btn(tab==='cards'?'选择卡面':'选择图标',()=>selectArt(artRole),'tiny'),
      tab==='cards'&&btn('选择卡框',()=>selectArt('frames'),'tiny'),
      btn('保存预设',onSave,'accent ct-save',{disabled:!!issue}),
      btn('以此新建',copy),
      btn('放弃草稿',onCancel,'danger')),
    artPicker&&h(ctx.Modal,{title:'从工程素材中选择 · 仅填入当前草稿',wide:true,onClose:()=>selectArt(false)},
      h('div',{className:'media-dialog'},h(ResourcePage,{ctx,initialCategory:artPicker,selectImage:file=>{
       const key=artPicker==='frames'?'frame':tab==='cards'?'portrait':'icon'
       updatePreset({...draft,[key]:file})
       selectArt(false)
      }}))),
    discard&&h('div',{className:'ct-shade'},h('div',{role:'dialog','aria-modal':true,'aria-label':'放弃草稿',className:'cs-box ct-box'},
      h('h3',null,'放弃这份草稿？'),hint('将清除当前草稿，已保存的预设和原代码不变。'),
      bar(btn('继续编辑',()=>confirmDiscard(false)),btn('确认放弃',()=>{confirmDiscard(false);cancel?.()},'danger')))),
    (issue||error)&&h('div',{role:'alert',className:'ct-warning'},issue||error),
    eventWarning&&bar(h('span',{role:'alert',className:'ct-warning'},'本次修改未采用。'+eventWarning),btn('知道了',()=>warnEvent(''),'tiny')),
    ['copy','import'].includes(form.mode)&&hint('独立预设草稿，不复制手写逻辑，不改原文件。'+(form.mode==='import'?'已识别 '+(form.recognized.join('、')||'类名')+'。':'')),
    form.copyNotes&&hint(form.copyNotes),
    manual.length>0&&bar(hint(manual.join(''))),
    pendingPage&&h(StageRemoval,{stages:draft.stages,pending:pendingPage,cancel:()=>setPendingPage(null),
      confirm:stages=>{setPendingPage(null);setDraft({...draft,stages})}}),
    removal&&removal.draft===draft&&h('div',{className:'ct-shade'},h('div',{role:'dialog','aria-modal':true,'aria-label':'删除事件选项',className:'cs-box ct-box'},
      h('h3',null,'删除「'+(removal.option.title||removal.option.id)+'」及其 '+removal.option.effects.length+' 项效果？'),
      bar(btn('取消',()=>askRemoval(null)),btn('确认删除选项',()=>{askRemoval(null);removal.remove()},'danger')))),
    h(Form,{...props,t:ctx.t,studio,project,draft,setDraft:updatePreset,editing,keywordIndex,keywords:drafts.keywords,variables:drafts.variables,tips:drafts.tips,powers:drafts.powers,
        onSave,onCancel,onNewKeyword:target=>start('keywords',({base:'keywords',added:'upgradeKeywordsAdded',removed:'upgradeKeywordsRemoved'})[target]),
        onNewTip:()=>start('tips'),onNewVariable:()=>start('variables'),onNewPower:()=>start('powers')}),h(OutputFiles,{ctx,draft}),
    inline&&h(TermEditor,{ctx,kind:inline.kind,close:()=>setInline(null),onDone:attach}),dialog)
}
