import {useState,Fragment} from 'react'
import {studioElement as h} from '../client-bridge.mjs'
import {unknownCost,cardEvidence,effectRows,patchEffect,actions,appearances,editKeyword,attachLevel,titles,targetFile,termRows} from './content-model.mjs'
import {ProtoPage} from './prototype.mjs'
import {EventSummary,invalidTargets} from './content-event.mjs'
import {potionSummary,ContentFields,capabilities,section} from './content-fields.mjs'
import {preparePreset,described,upgradeValue} from './content-form.mjs'
import {Badge} from './content-detail.mjs'
import {meta,kindOf} from './content-catalog.mjs'
import {TermEditor,termRef,referenceTips} from './content-terms.mjs'
import {upgradeSwitch,btn,hint,bar,input,check,select,field,area,valid} from './content-ui.mjs'

const number=(label,value,set,min=0)=>field(label,input(value,v=>set(Number(v)),{type:'number',min}))
const unique=xs=>[...new Set(xs.filter(Boolean))]
const options=entries=>Object.fromEntries(entries)
function Effects({ctx,draft,setDraft,inline}){
  const rows=effectRows(draft),tools=ctx.contentTools
  const powers=unique([...tools.COMMON_POWERS,...(ctx.state.project.powers||[]).map(x=>x.className),...(ctx.drafts.powers||[]).map(x=>x.className)])
  function add(k){
    if(k==='power')setDraft({...draft,powers:[...draft.powers,{name:powers[0],amount:1,upgrade:0,target:'card'}]})
    else if(k)setDraft(patchEffect(draft,{field:k,value:1,after:1},{value:1}))
  }
  return section('效果',!rows.length&&draft.descriptionManual&&draft.description?.trim()&&hint('当前没有可编辑的基础效果。卡面描述是本地化文本，不会自动生成效果。'),
    h('div',{className:'fx ct-effects'},rows.map(r=>{
    const change=patch=>setDraft(patchEffect(draft,r,patch))
    const power=draft.powers[r.index]
    return h('div',{className:'fxr ct-effect',key:r.field+(r.index??'')},
      power?field('施加状态',select('施加状态',power.name,unique([power.name,...powers]),name=>change({power:{name}}))):h('strong',null,r.label),
      number('基础值',r.value,value=>change({value}),['draw','energy'].includes(r.field)?1:0),
      number('升级后',r.after,after=>change({after})),
      btn('移除',()=>change({remove:true}),'tiny',{'aria-label':'移除'+r.label}),
      r.field==='damage'&&number('次数',draft.hits,v=>setDraft({...draft,hits:v}),1),
      power&&field('状态目标',select('状态目标',power.target||'card',unique(['card',power.target,'Self','AllEnemies','RandomEnemy','AllAllies',...(['AnyEnemy','RandomEnemy'].includes(draft.target)?['AnyEnemy']:['AnyAlly','AnyPlayer','Osty'].includes(draft.target)?[draft.target]:[])]),target=>change({power:{target}}),{card:'跟随卡牌',Self:'自身'})))
  })),bar(select('添加效果','',['',...Object.keys(actions).filter(k=>!rows.some(x=>x.field===k)),'power'],add,
      {'':'＋ 添加效果',...options(Object.entries(actions).map(([k,v])=>[k,v[0]])),power:'施加状态'}),
    btn('新建状态',()=>inline('powers'),'tiny'),btn('交给 AI 扩展',()=>ctx.openAI('请为卡牌 '+draft.className+' 设计额外效果。当前效果 '+JSON.stringify(rows)),'tiny')),
    hint('支持伤害、格挡、抽牌、能量和状态。更多动作可在完整表单编辑。'))
}
function TermsPanel({ctx,draft,setDraft,inline}){
  const {drafts,state:{project}}=ctx
  const keywords=termRows('keywords',drafts,project)
  const tips=[...referenceTips(ctx),...(drafts.tips||[]).map(x=>({...x,ref:'custom:'+x.key}))]
  const vars=termRows('variables',drafts,project).filter(x=>x.className)
  const update=(key,items)=>setDraft({...draft,[key]:items})
  const row=(key,label,entries,kind)=>{
    const values=draft[key]||[]
    const optionsMap=new Map(entries.filter(x=>x.ref).map(x=>[x.ref,x]))
    return h('div',{className:'ct-stack'},bar(h('strong',null,label),
      select('添加'+label,'',['',...[...optionsMap.keys()].filter(v=>!values.includes(v))],v=>{if(v)kind==='keywords'?setDraft(editKeyword(draft,key,v)):update(key,[...values,v])},{'':'＋ 添加',...options([...optionsMap].map(([k,v])=>[k,v.label||k]))}),
      btn('新建'+titles[kind],()=>inline(kind,key),'tiny')),
      values.map(ref=>{
        const entry=optionsMap.get(ref)
        const variable=entry?.levelVariableUid&&drafts.variables?.find(v=>v.uid===entry.levelVariableUid)
        const level=variable&&draft.dynamicVars.find(x=>x.className===variable.className)?.value
        const category=ref.startsWith('custom:')?entry?.mechanism?'机制提示':'概念提示':ref.startsWith('power:')?'引用状态':key==='hoverTips'?'引用提示':'关键词'
        return h('div',{className:'ct-bar',key:ref},h('span',null,(entry?.label||ref)+' · '+category),
          variable&&key==='keywords'&&field('等级（选填）',input(level??'',v=>setDraft(attachLevel(draft,variable,v)),{type:'number',min:1})),
          btn('移除',()=>{const next=variable&&key==='keywords'?attachLevel(draft,variable,''):draft;setDraft(kind==='keywords'?editKeyword(next,key,ref,false):{...next,[key]:values.filter(x=>x!==ref)})},'tiny'))
      }))
  }
  const keys=keywords.map(x=>({...x,ref:termRef(x)}))
  const dynamic=draft.dynamicVars
  return section('词条',row('keywords','关键词',keys,'keywords'),row('hoverTips','悬浮提示',tips,'tips'),
    bar(h('strong',null,'动态数值'),select('添加动态数值','',['',...vars.filter(v=>!dynamic.some(x=>x.className===v.className)).map(x=>x.className)],name=>{
      const v=vars.find(x=>x.className===name)
      if(v)update('dynamicVars',[...dynamic,{className:name,key:v.key,value:v.value||0,upgrade:0}])
    },{'':'＋ 添加',...options(vars.map(x=>[x.className,x.label||x.className]))}),btn('新建动态数值',()=>inline('variables'),'tiny')),
    dynamic.map((v,i)=>h('div',{key:i,className:'ct-bar'},h('span',null,v.key),
      ...['value','upgrade'].map(k=>number(k==='value'?'数值':'升级后',k==='value'?v.value:Number(v.value||0)+Number(v.upgrade||0),n=>update('dynamicVars',dynamic.map((x,j)=>i===j?{...x,[k]:k==='value'?n:upgradeValue(x.value,n)}:x)),undefined)),
      btn('移除',()=>update('dynamicVars',dynamic.filter((_,j)=>i!==j)),'tiny'))),
    row('upgradeKeywordsAdded','升级新增',keys,'keywords'),row('upgradeKeywordsRemoved','升级移除',keys,'keywords'))
}
function CardEditor({ctx,draft,setDraft,inline,keywordIndex}){
  const {contentTools:tools,t,drafts,state:{project}}=ctx
  const [up,toggle]=useState(false)
  const set=patch=>setDraft({...draft,...patch})
  const poolOptions=unique([draft.pool,drafts.character?.cardPool,...(project.cardPools||[]).map(x=>x.className)])
  const generated=tools.generateCardDescription(draft),card={...draft,description:draft.descriptionManual?draft.description:generated}
  const appearance=Object.hasOwn(appearances,draft.appearance)?draft.appearance:draft.starter?'starter':kindOf(ctx,draft)==='derived'?'generated':'pool'
  return h('div',{className:'ed2 ct-editGrid'},h('div',null,
    section('基本',h('div',{className:'fm2'},
      field('名称',input(draft.title,title=>set({title}))),field('类名',input(draft.className,className=>set({className}))),
      field('类型',select('类型',draft.type,tools.CARD_TYPES,type=>set({type,target:type==='Power'?'Self':['Status','Curse','Quest'].includes(type)?'None':draft.target}),tools.TYPE_LABEL)),
      field('稀有度',select('稀有度',draft.rarity,tools.CARD_RARITIES,rarity=>set({rarity}),tools.RARITY_LABEL)),
      field('费用',input(draft.cost,v=>set({cost:v===''?null:Number(v)}),{type:'number',min:0,placeholder:'未识别',disabled:!!draft.costX})),field('目标',select('目标',draft.target,tools.CARD_TARGETS,target=>set({target}),options(tools.CARD_TARGETS.map(k=>[k,t(tools.TARGET_LABEL_KEY[k]||k)])))),
      field('卡池',select('卡池',draft.pool,['',...poolOptions],pool=>set({pool}),{'':'默认卡池'})),
      field('出现方式',select('出现方式',appearance,Object.keys(appearances),appearance=>set({appearance}),appearances)),
      check('X 费',draft.costX,costX=>set({costX})),check('起始牌',draft.starter,starter=>set({starter,starterFor:starter?drafts.character?.className||'':''})),
      draft.starter&&field('起始角色',select('起始角色',draft.starterFor||'',['',...unique([draft.starterFor,drafts.character?.className,...(drafts.characters||[]).map(x=>x.className),...(project.characters||[]).map(x=>x.className)])],starterFor=>set({starterFor}),{'':'默认角色'})),
      draft.starter&&number('起始数量',draft.starterCount,v=>set({starterCount:Math.max(1,v)}),1),check('启用',draft.enabled!==false,enabled=>set({enabled}))),
      hint('出现方式仅作记录，不改变卡池或起始牌设置。')),
    h(Effects,{ctx,draft,setDraft,inline}),h(TermsPanel,{ctx,draft,setDraft,inline}),
    section('升级',draft.costX?hint('X 费'):unknownCost(draft)?hint('请先填写基础费用。'):number('升级后费用',Number(draft.cost)+Number(draft.costUpgrade||0),v=>set({costUpgrade:upgradeValue(draft.cost,v)})),hint('效果的升级数值在对应动作右侧填写。')),
    section('文本',field('附加文字',area(draft.customText,customText=>set({customText}))),
      check('手动编辑描述',draft.descriptionManual,descriptionManual=>set({descriptionManual,description:card.description})),
      draft.descriptionManual?field('描述',area(draft.description,description=>set({description}))):hint(generated||'添加效果后生成描述。'))),
    h('aside',{className:'sticky'},h('div',{className:'ct-cardPreview'},h(tools.GameCard,{t,card,size:'large',upgraded:up,keywordIndex,showStatus:false}),
      hint(cardEvidence(card,project)),upgradeSwitch(up,toggle)),
      h(OutputFiles,{ctx,draft}),!valid(draft.className)&&hint('请输入有效的类名。')))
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
function OutputFiles({ctx,draft}){
  const {tab,state:{project}}=ctx
  const manual=project.library==='none'||(project.library==='base'&&['potions','enchantments'].includes(tab))
  return h('div',{className:'panel ct-files'},h('b',null,'预计生成文件'),
    draft.enabled===false?hint('预设已停用。'):h(Fragment,null,manual?hint('当前基础库需要手写此类代码。'):h('code',null,targetFile(tab,draft)),
      h('code',null,project.modId+'/localization/zhs/'+tab+'.json'),hint('文件和冲突以写入预览为准。')))
}

export function Editor({ctx,props,draft,setDraft,save,keywordIndex,editing,form={},error,conflict,cancel,back,copy,status,retry,dialog}){
  const {tab,drafts,state:{project},contentTools:tools}=ctx
  const [advanced,toggle]=useState(false),[inline,setInline]=useState(null)
  const [pendingPage,setPendingPage]=useState(null)
  const broken=tab==='events'&&invalidTargets(draft.stages).length>0
  function updateFullEvent(next){
    // The upstream full form normalizes missing destinations to END on its next edit.
    // Keep the original graph until the segmented editor confirms a page deletion.
    if(next.stages.length<draft.stages.length){
      const missing=draft.stages.find(s=>!next.stages.some(t=>t.id===s.id))
      if(missing){setPendingPage(missing.id);toggle(false);return}
    }
    if(invalidTargets(next.stages).length)toggle(false)
    setDraft(next)
  }
  const start=(kind,key)=>setInline({kind,key})
  const [discard,confirmDiscard]=useState(false)
  const onCancel=()=>confirmDiscard(true)
  const issue=conflict?'正式预设已变更、已删除或缺少原始记录。草稿已保留，可复制为新预设或放弃草稿。':preparePreset(ctx,draft).issue
  const onSave=()=>{if(!issue)return save(draft)}
  function attach(x){
    const {kind,key}=inline
    const field=key||({tips:'hoverTips',variables:'dynamicVars',powers:'powers',keywords:'keywords'})[kind]
    const ref=kind==='keywords'?termRef(x):kind==='tips'?'custom:'+x.key:kind==='variables'?{className:x.className,key:x.key,value:x.value||0,upgrade:0}:{name:x.className,amount:1,upgrade:0,target:'card'}
    setDraft(kind==='keywords'?editKeyword(draft,field,ref):{...draft,[field]:[...new Set([...(draft[field]||[]),ref])]});setInline(null)
  }
  const Form=tools[({cards:'Card',powers:'Power',relics:'Relic',potions:'Potion',events:'Event',enchantments:'Enchantment'})[tab]+'PresetForm']
  const manual=capabilities(tab,draft,project).manual
  const preview=described(ctx,draft)
  const note={idle:'已保存预设',saving:'正在暂存…',saved:'草稿已暂存',error:'暂存失败'}[status]
  return h(ProtoPage,{page:tab==='cards'?'cards':'content',className:'ct-page ct-editor ct-edit-'+tab+(advanced?' ct-full':'')},
    h('section',{className:'hero'},h('h2',null,titles[tab]),h('p',null,project.modId)),
    h('div',{className:'bar3 ct-editActions'},btn('← 返回库',back||(()=>setDraft(null)),'',{title:'返回内容库并保留草稿'}),h('b',{className:'ct-editTitle',title:draft.title||draft.className},(editing?'编辑':'新建')+'预设 · '+(draft.title||draft.className)),
      h('span',{role:'status',className:'pill2 loc ct-saveStatus','data-status':status},note),
      status==='error'&&btn('重试暂存',retry,'tiny'),h('span',{className:'ct-spacer'}),
      btn('保存预设',onSave,'accent ct-save',{disabled:!!issue}),
      btn(advanced?'分区编辑':'完整表单',()=>{setPendingPage(null);toggle(!advanced)},'',{disabled:!advanced&&broken,title:broken?'请先修复失效目标页':''}),btn('复制',copy),
      btn('放弃草稿',onCancel,'danger')),
    discard&&h('div',{className:'ct-shade'},h('div',{role:'dialog','aria-modal':true,'aria-label':'放弃草稿',className:'cs-box ct-box'},
      h('h3',null,'放弃这份草稿？'),hint('将清除当前草稿，已保存的预设和原代码不变。'),
      bar(btn('继续编辑',()=>confirmDiscard(false)),btn('确认放弃',()=>{confirmDiscard(false);cancel?.()},'danger')))),
    (issue||error)&&h('div',{role:'alert',className:'ct-warning'},issue||error),
    form.mode==='import'&&hint('只读导入 · 已识别 '+(form.recognized.join('、')||'类名')+'。原文件保留，自定义代码需手写。'),
    manual.length>0&&bar(hint(manual.join('')),btn('交给 AI',()=>ctx.openAI('请完善 '+draft.className+' 的逻辑。'+manual.join('')),'tiny')),
    advanced?h(Fragment,null,h(Form,{...props,project,draft,setDraft:tab==='events'?updateFullEvent:setDraft,editing,keywordIndex,keywords:drafts.keywords,variables:drafts.variables,tips:drafts.tips,powers:drafts.powers,
        onSave,onCancel,onNewKeyword:target=>start('keywords',({base:'keywords',added:'upgradeKeywordsAdded',removed:'upgradeKeywordsRemoved'})[target]),
        onNewTip:()=>start('tips'),onNewVariable:()=>start('variables'),onNewPower:()=>start('powers')}),h(OutputFiles,{ctx,draft})):
    tab==='cards'?h(CardEditor,{ctx,draft,setDraft,inline:start,keywordIndex}):
      h('div',{className:'ed2 ct-editGrid'},h(ContentFields,{ctx,draft,setDraft,inline:start,pendingPage}),
        h('aside',{className:'sticky'},
          h('div',{className:'panel ct-previewHead'},tab!=='events'&&h(Badge,{ctx,item:draft}),
            h('div',{className:'dname'},draft.title||draft.className),h('div',{className:'dsub'},meta(ctx,draft)),
            h('div',{className:'dtx'},preview.description||draft.smartDescription||draft.stages?.[0]?.description||'暂无说明'),
            tab==='potions'&&hint(potionSummary(draft)),
            tab==='enchantments'&&h(EnchantSample,{ctx,draft,keywordIndex}),draft.flavor&&h('i',null,draft.flavor),
            tab==='events'&&h(EventSummary,{stages:draft.stages})),
          h(OutputFiles,{ctx,draft}))),
    inline&&h(TermEditor,{ctx,kind:inline.kind,close:()=>setInline(null),onDone:attach}),dialog)
}
