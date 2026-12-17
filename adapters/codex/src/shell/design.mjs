import {useState,useEffect,useRef,useLayoutEffect,useMemo,useReducer} from 'react'
import {ProtoPage,PI} from './prototype.mjs'
import {Fragment} from 'react'
import {currentDesign,assertCurrent,sourceRange,sourceStatus,batchLabel,workspace,serialize,extractable,reviewable,changedRange,batches,names,categories,templates} from './design-model.mjs'
import {h,el,box,space,tab,row,hint,btn,input,select,stamp,record,compareSaved,source,sourceWarnings,uid} from './design-ui.mjs'
import {DispatchDialog,portal,selectionRange} from './collaboration.mjs'
import {CompactTitle} from './compact-controls.mjs'
import {Recognition,useRecognition,useDocSelection,liveStatus} from './recognition.mjs'
import {recognitionProgress} from './auto-recognition.mjs'
import {ExtractionReview,reviewSession,acceptInspection,acceptReport} from './extraction-review.mjs'
import {insertTemplate} from './design-templates.mjs'
import {Code,Entities} from './design-code.mjs'
import {Analysis} from './design-analysis.mjs'
import {GraphExplorer} from './design-network.mjs'
import {logicGraph} from './design-logic-graph.mjs'


// Unbound legacy results are read-only. AI associations can only add verified
// paths to an existing, source-matched design; they never import a preset.
export function AssociationReview({ctx,w,save,batch,close,notify}){
  const [selection,set]=useState([]),[busy,lock]=useState(false)
  const files=new Set((ctx.state.designFiles||[]).map(f=>f.path))
  const valid=reviewable(w,batch.items||[])
  const sources=currentDesign(w).items
  const links=new Map()
  if(batch.purpose==='association'&&!batch.requestId){
    for(const item of valid){
      const existing=sources.find(x=>x.id===item.id&&x.kind===item.kind&&x.docId===item.docId&&x.name===item.name)
      const paths=item.files?.filter(path=>files.has(path)&&!existing?.files?.includes(path))
      if(existing&&paths?.length)links.set(item.id,paths)
    }
  }
  async function apply(){
    if(busy||ctx.busy)return
    lock(true);ctx.setBusy?.(true)
    try{
      await compareSaved(ctx,w,batch)
      const items=w.items.map(i=>selection.includes(i.id)&&links.has(i.id)?{...i,files:[...new Set([...(i.files||[]),...links.get(i.id)])]}:i)
      await save({...w,items,lastBatch:batch.id})
      if(ctx.isCurrentProject?.()!==false){notify('已保存文件关联。');close()}
    }catch(e){notify(e.message)}finally{lock(false);ctx.setBusy?.(false)}
  }
  return box('rv',box('pvh',h('b',null,links.size?'文件关联建议':'历史识别结果 · 只读'),space(),btn('返回',close,false,busy)),
    !links.size&&box('rg','没有可核对的新增文件关联。需要导入内容时，请从设计文档重新提取。'),
    sourceWarnings(w,batch.items),
    ...valid.map(i=>h('div',{key:i.id,className:'rr dd-check'},
      links.has(i.id)&&h('input',{type:'checkbox','aria-label':i.name,checked:selection.includes(i.id),disabled:busy,
        onChange:e=>set(e.target.checked?[...selection,i.id]:selection.filter(id=>id!==i.id))}),
      h('div',null,h('b',null,i.name),hint(i.excerpt),hint((links.get(i.id)||i.files||[]).join('、'))),hint(source(w,i)))),
    links.size>0&&box('bar2',btn('保存所选关联',apply,true,busy||!selection.some(id=>links.has(id)))))
}

function briefMeta(concept){
  return [concept?.sourceFormat?String(concept.sourceFormat).toUpperCase():'',concept?.revision?'第 '+concept.revision+' 版':'',concept?.textLength!=null?concept.textLength+' 字':'',concept?.updatedAt?'更新 '+stamp(concept.updatedAt):''].filter(Boolean)
}
function card(title,{wide=false,count,className=''}={},...children){
  return h('section',{className:'dd-cb-card'+(wide?' wide':'')+(className?' '+className:''),key:title},
    h('header',null,h('h5',null,title),count!=null&&count!==''&&h('span',{className:'dd-cb-count'},count)),...children)
}
function BriefHead({concept,eyebrow,title,stats,extra}){
  return h('header',{className:'dd-cb-hero'},
    h('div',{className:'dd-cb-heroText'},
      h('span',{className:'dd-cb-eyebrow'},eyebrow),
      h('h3',null,title),
      h('div',{className:'dd-cb-meta'},...briefMeta(concept).map(entry=>h('span',{key:entry},entry))),
      concept?.sourcePath&&h('small',{className:'dd-cb-source',title:concept.sourcePath},'来源：'+concept.sourcePath),
      extra),
    h('div',{className:'dd-cb-stats'},...stats.map(([value,label])=>h('div',{key:label,className:'dd-cb-stat'+(value?'':' zero')},h('b',null,value),h('span',null,label)))))
}
function BriefAlerts({concept}){
  return h(Fragment,null,
    concept?.sourceMissing&&h('div',{className:'dd-cb-alert'},'来源文件已移动或删除；下面是上次解析的结果。'),
    concept?.stale&&h('div',{className:'dd-cb-alert'},'来源文档已修改；点「刷新参考」重新解析。'))
}
function BriefFooter({brief,textOpen,textState,onText,note}){
  return h('footer',{className:'dd-cb-foot'},
    h('div',{className:'dd-cb-footBar'},btn(textOpen?'收起原文':'查看解析原文',onText),hint(note)),
    textOpen&&box('dd-concept-text',textState?.error?h('p',{className:'cs-alert'},textState.error):textState?.text==null?hint('正在读取原文…'):h('pre',null,textState.text)),
    h('details',{className:'dd-concept-json'},h('summary',null,'查看解析数据（JSON）'),h('pre',null,JSON.stringify(brief,null,2))))
}
const derived=basis=>basis==='derived'&&h('em',{className:'dd-cb-derived'},'由结构推断')

/** Splits [texts, element] cards into columns of similar estimated height, keeping each column in source order. */
export function balanceColumns(cards,count){
  if(count<1)return []
  const weight=texts=>64+texts.reduce((sum,text)=>sum+12+Math.ceil(String(text||'').length/24)*20,0)
  const heights=new Array(count).fill(0),slots=new Array(count).fill(0).map(()=>[])
  cards.map((entry,index)=>({index,weight:weight(entry[0])}))
    .sort((a,b)=>b.weight-a.weight)
    .forEach(item=>{
      const target=heights.indexOf(Math.min(...heights))
      heights[target]+=item.weight
      slots[target].push(item.index)
    })
  return slots.filter(slot=>slot.length).map(slot=>slot.sort((a,b)=>a-b).map(index=>cards[index][1]))
}
export function ConceptBrief({concept,textOpen,textState,onText}){
  const brief=concept?.brief||{}
  const philosophy=brief.philosophy||{}
  const pillars=philosophy.pillars||[],loop=brief.coreLoop||[],resources=brief.resources||[],systems=brief.systems||[]
  const principles=philosophy.principles||[],nonGoals=philosophy.nonGoals||[],reuse=brief.frameworkReuse||[]
  const phases=[].concat(brief.phases||[]).filter(Boolean),questions=[].concat(brief.openQuestions||[]).filter(Boolean)
  const vocabulary=brief.vocabulary||{},samples=vocabulary.samples||[],total=vocabulary.total||samples.length
  const [allTerms,setAllTerms]=useState(false)
  const shownTerms=allTerms?samples:samples.slice(0,12)
  // Cards flow through CSS columns so short and tall cards pack without gaps.
  // A pillar and the system of the same name are one idea: show them as one tile.
  const pillarOf=new Map(pillars.map(pillar=>[pillar.name,pillar]))
  const tiles=[
    ...systems.map(system=>({name:system.name,pillar:pillarOf.get(system.name),mechanics:system.mechanics||[]})),
    ...pillars.filter(pillar=>!systems.some(system=>system.name===pillar.name)).map(pillar=>({name:pillar.name,pillar,mechanics:[]})),
  ]
  // Each entry carries its texts so the columns can be balanced by length.
  const cards=[
    principles.length>0&&[principles.map(principle=>principle.statement),card('设计原则',{count:principles.length},h('ol',{className:'dd-cb-list'},...principles.map((principle,index)=>h('li',{key:index},h('span',null,principle.statement),derived(principle.basis)))))],
    reuse.length>0&&[reuse.map(entry=>entry.text||String(entry)),card('框架复用',{count:reuse.length},h('ul',{className:'dd-cb-list'},...reuse.map((entry,index)=>h('li',{key:index},entry.text||String(entry)))))],
    nonGoals.length>0&&[nonGoals,card('非目标',{count:nonGoals.length},h('ul',{className:'dd-cb-list x'},...nonGoals.map((goal,index)=>h('li',{key:index},goal))))],
    questions.length>0&&[questions,card('待定方向',{count:questions.length},h('ul',{className:'dd-cb-list q'},...questions.map((question,index)=>h('li',{key:index},question))))],
    (brief.warnings||[]).length>0&&[brief.warnings,card('解析提示',{count:brief.warnings.length,className:'warn'},h('ul',{className:'dd-cb-list'},...brief.warnings.map((warning,index)=>h('li',{key:index},warning))))],
  ].filter(Boolean)
  const columns=balanceColumns(cards,Math.min(cards.length<=4?2:3,cards.length))
  return h('div',{className:'dd-cb'},
    h(BriefHead,{concept,eyebrow:'概念设计文档',title:concept?.title||brief.title||'概念参考',
      stats:[[pillars.length,'体系支柱'],[loop.length,'循环步骤'],[resources.length,'资源'],[systems.length,'体系'],[total,'机制词条']],
      extra:resources.length>0&&h('div',{className:'dd-cb-resources'},h('span',{className:'dd-cb-resLabel'},'资源层'),...resources.map((resource,index)=>h('span',{key:resource.name,'data-tone':index%5},h('i'),resource.name)))}),
    h(BriefAlerts,{concept}),
    (philosophy.summary||loop.length>0)&&h('div',{className:'dd-cb-lead'+(philosophy.summary&&loop.length?'':' single')},
      philosophy.summary&&h('blockquote',{className:'dd-cb-quote'},
        h('span',{className:'dd-cb-badge'},'设计理念 · '+(philosophy.mode==='stated'?'原文陈述':'由结构推断')),
        h('p',null,philosophy.summary),
        brief.guidance?.statement&&h('small',{className:'dd-cb-guidance'},brief.guidance.statement)),
      loop.length>0&&card('核心循环',{count:loop.length+' 步',className:'loop'},
        h('ol',{className:'dd-cb-loop'},...loop.map((step,index)=>{
          const at=String(step).search(/[：:]/)
          const head=at>0&&at<=12?String(step).slice(0,at):'',body=head?String(step).slice(at+1):String(step)
          return h('li',{key:index},h('i',null,index+1),h('div',null,head&&h('b',null,head),h('span',null,body)))
        })),
        h('div',{className:'dd-cb-loopFoot'},
          loop.length>1&&h('small',{className:'dd-cb-loopBack'},'↺ 第 '+loop.length+' 步结束后回到第 1 步'),
          phases.length>0&&h('div',{className:'dd-cb-phases'},h('span',null,'实施阶段'),...phases.map((phase,index)=>h('b',{key:index},(phases.length>1?(index+1)+'. ':'')+phase)))))),
    tiles.length>0&&card('体系支柱与词条',{wide:true,count:tiles.length+' 个体系'},
      h('div',{className:'dd-cb-systems'},...tiles.map((tile,index)=>h('article',{key:tile.name||index,className:'dd-cb-system','data-tone':index%5},
        h('header',null,h('b',null,tile.name||('支柱 '+(index+1))),tile.mechanics.length>0&&h('small',null,tile.mechanics.length+' 条词条'),tile.pillar&&derived(tile.pillar.basis)),
        tile.pillar?.statement&&h('p',null,tile.pillar.statement),
        tile.mechanics.length>0&&h('div',{className:'dd-cb-chips'},...tile.mechanics.map(entry=>h('span',{key:entry.term,title:entry.definition||entry.term},entry.term))))))),
    columns.length>0&&h('div',{className:'dd-cb-flow'},...columns.map((column,index)=>h('div',{key:index,className:'dd-cb-flowCol'},...column))),
    samples.length>0&&card('机制词条',{wide:true,count:total},
      h('div',{className:'dd-cb-terms'},...shownTerms.map(entry=>h('div',{key:entry.term},h('b',null,entry.term),h('small',null,entry.definition)))),
      h('div',{className:'dd-cb-termsBar'},
        samples.length>12&&btn(allTerms?'收起':'展开全部 '+samples.length+' 条',()=>setAllTerms(!allTerms)),
        total>samples.length&&hint('解析保存了前 '+samples.length+' 条，共 '+total+' 条；完整内容见解析原文。'))),
    h(BriefFooter,{brief,textOpen,textState,onText,note:'原文按纯文本显示，是上面归纳的依据。'}))
}

const LOGIC_VIEWS=[['map','结构图'],['layers','分层清单'],['flows','调用列表']]
export function LogicBrief({concept,textOpen,textState,onText}){
  const brief=concept?.brief||{}
  const [view,setView]=useState('map')
  const model=useMemo(()=>logicGraph(brief),[brief])
  const layers=brief.layers||[],components=brief.components||[],flows=brief.flows||[]
  const byLayer=new Map(layers.map(layer=>[layer.name,[]]))
  for(const component of components){
    const bucket=byLayer.has(component.layer)?byLayer.get(component.layer):byLayer.get(layers[0]?.name)
    if(bucket)bucket.push(component)
  }
  const notes=[
    model.groupedByKind&&model.graph.layers.length>1&&'文档只写了一个分层，结构图按组件类型分栏。',
    model.mentioned>0&&model.mentioned+' 个节点只出现在调用描述里、不在组件表中，放在「文中提及」一栏。',
    model.unresolved.length>0&&model.unresolved.length+' 条调用未画线，原因见「调用列表」。',
  ].filter(Boolean)
  const content=view==='map'
    ?(model.graph.nodes.length
      ?h(Fragment,null,
        h(GraphExplorer,{graph:model.graph,kind:'hierarchy',perRow:model.perRow,fit:'width',label:'逻辑结构图',hint:'点组件看职责、原文行号与上下游；滚轮缩放，拖动上下浏览，「适应」复位。'}),
        notes.length>0&&h('ul',{className:'dd-cb-notes'},...notes.map(note=>h('li',{key:note},note))))
      :box('dd-cb-blank',hint('解析结果里没有组件，无法画结构图；请检查文档是否包含组件列表或类型声明。')))
    :view==='layers'
      ?h('div',{className:'dd-cb-layers'},...layers.map((layer,index)=>h('article',{key:layer.id||layer.name,className:'dd-cb-layer','data-tone':index%5},
        h('header',null,h('b',null,layer.name),h('small',null,(byLayer.get(layer.name)||[]).length+' 个组件')),
        layer.purpose&&h('p',null,layer.purpose),
        h('div',{className:'dd-cb-components'},...(byLayer.get(layer.name)||[]).map(component=>h('div',{key:component.name,className:'dd-cb-component'},
          h('b',null,component.name,h('span',{className:'dd-logic-kind'},component.kind||'component')),
          component.role&&h('small',null,component.role),
          (component.dependencies||[]).length>0&&h('small',{className:'dd-logic-deps'},'依赖：'+component.dependencies.join('、'))))))))
      :h('div',{className:'dd-cb-flows'},
        flows.length?h('table',null,
          h('thead',null,h('tr',null,h('th',null,'来源'),h('th',null,''),h('th',null,'目标'),h('th',null,'关系'),h('th',null,'结构图'))),
          h('tbody',null,...flows.map((flow,index)=>h('tr',{key:index,className:model.reasons.has(flow)?'off':''},
            h('td',null,h('code',null,flow.from)),h('td',{className:'arrow'},'→'),h('td',null,h('code',null,flow.to)),
            h('td',null,flow.label||flow.kind||'—'),h('td',null,model.reasons.get(flow)||'已连线')))))
          :hint('文档里没有识别到调用或数据流。'))
  return h('div',{className:'dd-cb dd-logic'},
    h(BriefHead,{concept,eyebrow:'逻辑结构设计文档',title:concept?.title||brief.title||'逻辑结构设计',
      stats:[[layers.length,'分层'],[components.length,'组件'],[(brief.interfaces||[]).length,'接口'],[flows.length,'调用'],[model.graph.edges.length,'图中连线']]}),
    h(BriefAlerts,{concept}),
    brief.summary&&h('blockquote',{className:'dd-cb-quote'},h('span',{className:'dd-cb-badge'},'结构摘要'),h('p',null,brief.summary)),
    h('div',{className:'dd-cb-viewbar'},
      h('div',{className:'dd-seg small',role:'tablist','aria-label':'逻辑结构视图'},...LOGIC_VIEWS.map(([id,label])=>h('button',{key:id,type:'button',role:'tab','aria-selected':view===id,className:'dd-seg-item'+(view===id?' on':''),onClick:()=>setView(id)},
        h('b',null,label),id==='flows'&&h('small',null,flows.length)))),
      space(),
      (brief.interfaces||[]).length>0&&h('div',{className:'dd-cb-inline'},h('span',null,'接口'),...brief.interfaces.slice(0,8).map(name=>h('code',{key:name},name)),brief.interfaces.length>8&&h('span',null,'+'+(brief.interfaces.length-8)))),
    content,
    (brief.stores||[]).length>0&&card('数据与存储',{wide:true,count:brief.stores.length},h('div',{className:'dd-cb-chips'},...brief.stores.map(entry=>h('span',{key:entry.name},entry.name)))),
    (brief.warnings||[]).length>0&&card('解析提示',{wide:true,className:'warn'},h('ul',{className:'dd-cb-list'},...brief.warnings.map((warning,index)=>h('li',{key:index},warning)))),
    h(BriefFooter,{brief,textOpen,textState,onText,note:'原文按纯文本显示，是上面分层与依赖的依据。'}))
}
const CONCEPT_KINDS=[
  {id:'concept',label:'概念设计文档',short:'概念',hint:'回答“这个角色/机制是什么”：设计理念、体系支柱、核心循环与词条。'},
  {id:'logic',label:'逻辑结构设计文档',short:'逻辑结构',hint:'回答“它在代码里分几层、有哪些组件与调用”：分层、组件、接口与数据流。'},
]
export function Concept({ctx,doc,notify}) {
  const [kind,setKind]=useState('concept')
  const [records,setRecords]=useState({})
  const [path,setPath]=useState(''),[title,setTitle]=useState(''),[busy,lock]=useState(false),[picking,setPicking]=useState(false)
  const [textOpen,setTextOpen]=useState(false),[textState,setTextState]=useState(null)
  const kindRef=useRef(kind)
  kindRef.current=kind
  const current=CONCEPT_KINDS.find(entry=>entry.id===kind)||CONCEPT_KINDS[0]
  async function reload(target=kind){
    try{
      const payload=await ctx.api('concept',{projectRoot:ctx.state.root,kind:target})
      setRecords(previous=>({...previous,[target]:payload?.concept||null}))
    }catch(e){setRecords(previous=>({...previous,[target]:null}));notify(e.message)}
  }
  useEffect(()=>{for(const entry of CONCEPT_KINDS)reload(entry.id)},[])
  async function call(action,targetPath,targetTitle,external){
    try{
      await ctx.api(action,{projectRoot:ctx.state.root,kind,path:targetPath,title:targetTitle,external})
      await reload(kind)
      setTextState(null);setTextOpen(false)
    }catch(e){notify(e.message)}
  }
  function switchKind(next){
    if(next===kind)return
    setKind(next);setTextState(null);setTextOpen(false);setPath('');setTitle('')
  }
  async function loadText(){
    const target=kind
    if(textState?.text!=null&&textState.kind===target){setTextOpen(!textOpen);return}
    setTextOpen(true);setTextState({loading:true,kind:target})
    try{
      const payload=await ctx.api('concept-text',{projectRoot:ctx.state.root,kind:target})
      // A late answer for another kind (or another project) must not replace this one.
      if(kindRef.current!==target||ctx.isCurrentProject?.()===false)return
      setTextState({kind:target,text:payload?.conceptText?.text||'',sourceFormat:payload?.conceptText?.sourceFormat})
    }catch(e){if(kindRef.current===target)setTextState({kind:target,error:e.message})}
  }
  async function saveExternal(fields){
    try{
      await ctx.api('save-concept',{projectRoot:ctx.state.root,kind,title:title.trim()||undefined,external:true,...fields})
      await reload(kind)
      setPicking(false)
      notify('已解析并引用外部'+current.label+'。')
    }catch(e){notify(e.message)}
  }
  async function referenceExternal(){
    if(!path.trim()||busy)return
    lock(true)
    try{await saveExternal({path:path.trim()})}finally{lock(false)}
  }
  function acceptExternal(item){
    if(!item)return
    if(item.result)saveExternal({text:item.result.text,title:title.trim()||item.result.name})
    else saveExternal({path:item.path})
  }
  const concept=records[kind]
  // Only show source text that belongs to the selected kind.
  const shownText=textState&&textState.kind===kind?textState:null
  const external=h('div',{className:'dd-cref-extBody'},
    hint('可以引用本机任意位置的 Markdown、纯文本、DOCX，或含代码/伪代码的文本文件（PDF 只登记为来源引用）。'+(kind==='logic'?'建议包含分层标题、组件列表、接口与箭头（A → B）或“A 调用 B”的写法。':'')),
    box('dd-cref-extRow',btn('选择文件或拖入',()=>setPicking(true),!concept,busy),
      h('input',{className:'ms2-input',value:title,placeholder:'标题（可选）','aria-label':'参考标题',onChange:e=>setTitle(e.target.value)}),
      h('input',{className:'ms2-input',value:path,placeholder:'或填写绝对路径，例如 D:\\设计\\概要设计.docx','aria-label':'绝对路径',onChange:e=>setPath(e.target.value),onKeyDown:e=>{if(e.key==='Enter')referenceExternal()}}),
      btn(busy?'正在读取…':'按路径引用',referenceExternal,false,busy||!path.trim())))
  return h('div',{className:'dd-cref'},
    box('dd-cref-bar',
      h('div',{className:'dd-seg',role:'tablist','aria-label':'参考类型'},...CONCEPT_KINDS.map(entry=>h('button',{key:entry.id,type:'button',role:'tab','aria-selected':entry.id===kind,'aria-pressed':entry.id===kind,className:'dd-seg-item'+(entry.id===kind?' on':''),onClick:()=>switchKind(entry.id),title:entry.hint},
        h('b',null,entry.label),h('small',{className:records[entry.id]?'set':''},records[entry.id]===undefined?'读取中':records[entry.id]?'已引用':'未引用')))),
      h('p',{className:'dd-cref-hint'},current.hint),
      box('dd-cref-actions',
        doc?.sourcePath&&btn('设为'+current.short+'参考',()=>call('save-concept',doc.sourcePath,doc.title,!!doc.external)),
        concept?.sourcePath&&btn('刷新参考',()=>call('save-concept',concept.sourcePath,concept.title,concept.external===true)),
        concept&&btn('清除参考',()=>call('clear-concept')))),
    concept===undefined?box('dd-cb-blank',hint('正在读取'+current.label+'…')):
    concept?h(Fragment,null,
      kind==='logic'?h(LogicBrief,{concept,textOpen,textState:shownText,onText:loadText}):h(ConceptBrief,{concept,textOpen,textState:shownText,onText:loadText}),
      h('details',{className:'dd-cref-ext'},h('summary',null,'改为引用其他外部'+current.label),external)):
      h('section',{className:'dd-cref-empty'},
        box('dd-cref-emptyArt',h('i'),h('i'),h('i')),
        h('h4',null,'还没有'+current.label),
        h('p',null,'引用一份外部文档，或在「文档」页选中设计文档后点「设为'+current.short+'参考」。'+(kind==='logic'?'解析后会画出分层结构图。':'解析后会归纳设计理念、核心循环与词条。')),
        external),
    picking&&h(ConceptPicker,{ctx,onPick:acceptExternal,onClose:()=>setPicking(false)}))
}

const EXTERNAL_FORMATS=/\.(md|markdown|txt|text|rst|adoc|docx|pdf|cs|gd|py|js|ts|lua|java|cpp|h|json|yaml|yml|toml|ini|cfg|sh|ps1|xml|csv)$/i
const FORMAT_HINT='支持 Markdown、纯文本、DOCX、PDF，以及含代码/伪代码的文本文件（.cs/.gd/.py/.json 等）'
function bytesToBase64(buffer){
  const bytes=new Uint8Array(buffer)
  let binary=''
  for(let offset=0;offset<bytes.length;offset+=0x8000)
    binary+=String.fromCharCode(...bytes.subarray(offset,offset+0x8000))
  return btoa(binary)
}
function externalDoc(result,fallback){
  const base=String(result?.name||fallback||'外部文档').replace(/\.[^.]+$/,'')
  const reference=!!result?.unsupported
  return {
    title:base,
    category:reference?'参考':'设计',
    content:reference
      ?`> ${String(result?.format||'文件').toUpperCase()} 只登记为来源引用；完整内容请在外部打开。\n\n来源：${result?.path||result?.name||''}`
      :result?.text||'',
    sourcePath:result?.path||'',external:true,snapshot:!result?.path,
    format:result?.format,size:result?.size,referenceOnly:reference,
  }
}
function ExternalDocDialog({ctx,onCreate,onClose}){
  const [dir,setDir]=useState(''),[entries,setEntries]=useState([]),[crumbs,setCrumbs]=useState([])
  const [selected,setSelected]=useState([]),[manual,setManual]=useState('')
  const [busy,lock]=useState(false),[error,fail]=useState(''),[dragging,setDragging]=useState(false)
  async function list(path){
    lock(true);fail('')
    try{
      const data=await ctx.api('external-list',{path})
      setDir(data.path||path);setEntries(data.entries||[]);setCrumbs(data.crumbs||[]);setSelected([])
    }catch(e){fail(e.message)}finally{lock(false)}
  }
  async function chooseFolder(){
    if(busy)return
    try{
      const picked=await ctx.pickDirectory()
      if(picked)await list(picked)
    }catch(e){fail(e.message)}
  }
  const files=entries.filter(entry=>entry.kind==='file')
  const toggle=pathname=>setSelected(list=>list.includes(pathname)?list.filter(x=>x!==pathname):[...list,pathname])
  async function referenceSelected(){
    if(!selected.length||busy)return
    lock(true);fail('')
    try{
      const docs=[]
      for(const file of selected){
        const result=await ctx.api('read-external-doc',{path:file})
        docs.push(externalDoc(result,file))
      }
      onCreate(docs)
    }catch(e){fail(e.message)}finally{lock(false)}
  }
  async function dropFiles(fileList){
    const list=[...(fileList||[])].filter(file=>EXTERNAL_FORMATS.test(file.name))
    if(!list.length){fail(FORMAT_HINT+'。');return}
    lock(true);fail('')
    try{
      const docs=[]
      for(const file of list){
        const filePath=typeof file.path==='string'?file.path:''
        if(filePath){
          docs.push(externalDoc(await ctx.api('read-external-doc',{path:filePath}),file.name))
          continue
        }
        const dataBase64=bytesToBase64(await file.arrayBuffer())
        docs.push(externalDoc(await ctx.api('import-external-buffer',{name:file.name,dataBase64}),file.name))
      }
      onCreate(docs)
    }catch(e){fail(e.message)}finally{lock(false)}
  }
  async function manualSubmit(){
    if(!manual.trim()||busy)return
    lock(true);fail('')
    try{
      onCreate([externalDoc(await ctx.api('read-external-doc',{path:manual.trim()}),manual.trim())])
    }catch(e){fail(e.message)}finally{lock(false)}
  }
  const fileSize=size=>size>=1024*1024?(size/1024/1024).toFixed(1)+' MiB':Math.max(1,Math.round(size/1024))+' KiB'
  return h(ctx.Modal,{title:'引用外部文档',onClose:()=>{if(!busy)onClose()}},
    h('div',{className:'dd-external',onDragOver:e=>{e.preventDefault();if(!busy)setDragging(true)},onDragLeave:e=>{if(e.currentTarget===e.target)setDragging(false)},onDrop:e=>{e.preventDefault();setDragging(false);if(!busy)dropFiles(e.dataTransfer?.files)}},
      h('div',{className:'dd-drop'+(dragging?' on':''),onClick:chooseFolder,role:'button',tabIndex:0,onKeyDown:e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();chooseFolder()}}},
        h('b',null,'拖入文件到这里'),h('small',null,'或点击在面板内浏览文件夹（可多选设计文档、DOCX 与代码/伪代码文本）')),
      dir&&h('div',{className:'dd-picker'},
        h('div',{className:'dd-crumbs'},...crumbs.map((crumb,index)=>h(Fragment,{key:crumb.path},
          index>0&&h('span',null,'/'),h('button',{type:'button',className:'btn tiny',disabled:busy,onClick:()=>list(crumb.path)},crumb.name)))),
        entries.length===0&&h('p',{className:'ms2-hint'},'这个文件夹里没有可引用的文档。'),
        h('div',{className:'dd-files'},...entries.map(entry=>entry.kind==='dir'
          ?h('button',{key:entry.path,type:'button',className:'dd-dir',disabled:busy,onClick:()=>list(entry.path)},h(PI,{name:'folder',size:14}),entry.name)
          :h('label',{key:entry.path,className:'dd-file'+(selected.includes(entry.path)?' on':'')},
            h('input',{type:'checkbox',checked:selected.includes(entry.path),onChange:()=>toggle(entry.path)}),
            h('span',null,entry.name),h('small',null,String(entry.format||'').toUpperCase()+' · '+fileSize(entry.size||0))))),
        h('div',{className:'cs-row'},h('span',{className:'ms2-hint'},files.length+' 个可引用文件'),h('span',{className:'sp'}),
          h('button',{type:'button',className:'btn',disabled:busy||!selected.length,onClick:()=>setSelected(files.map(entry=>entry.path))},'全选'),
          h('button',{type:'button',className:'btn ac',disabled:busy||!selected.length,onClick:referenceSelected},busy?'正在读取…':'引用所选（'+selected.length+'）'))),
      h('details',{className:'dd-manual'},h('summary',null,'直接填写绝对路径'),
        h('div',{className:'cs-row'},h('input',{className:'ms2-input',value:manual,placeholder:'例如 D:\\\\设计\\\\概要设计.docx',onChange:e=>setManual(e.target.value)}),
          h('button',{type:'button',className:'btn',disabled:busy||!manual.trim(),onClick:manualSubmit},'引用'))),
      h('p',{className:'ms2-hint'},'Markdown、纯文本、DOCX 与代码/伪代码文本会读取正文并参与提取；PDF 只登记为来源引用。拖入的文件按内容快照保存；通过面板内浏览选择的文件保留来源路径，可刷新。'),
      error&&h('p',{role:'alert',className:'cs-alert'},error),
      h('div',{className:'cs-row'},h('button',{type:'button',className:'btn',disabled:busy,onClick:()=>{if(!busy)onClose()}},'取消'))))
}

function ConceptPicker({ctx,onPick,onClose}){
  const [dir,setDir]=useState(''),[entries,setEntries]=useState([]),[crumbs,setCrumbs]=useState([])
  const [busy,lock]=useState(false),[error,fail]=useState(''),[dragging,setDragging]=useState(false)
  async function list(path){
    lock(true);fail('')
    try{
      const data=await ctx.api('external-list',{path})
      setDir(data.path||path);setEntries(data.entries||[]);setCrumbs(data.crumbs||[])
    }catch(e){fail(e.message)}finally{lock(false)}
  }
  async function chooseFolder(){
    if(busy)return
    try{
      const picked=await ctx.pickDirectory()
      if(picked)await list(picked)
    }catch(e){fail(e.message)}
  }
  async function pickPath(pathname){
    if(busy)return
    lock(true);fail('')
    try{onPick({path:pathname})}catch(e){fail(e.message)}finally{lock(false)}
  }
  async function drop(fileList){
    const file=[...(fileList||[])][0]
    if(!file||busy)return
    if(!EXTERNAL_FORMATS.test(file.name)){fail(FORMAT_HINT+'。');return}
    lock(true);fail('')
    try{
      if(typeof file.path==='string'&&file.path){onPick({path:file.path});return}
      const result=await ctx.api('import-external-buffer',{name:file.name,dataBase64:bytesToBase64(await file.arrayBuffer())})
      if(result.unsupported)throw Error('PDF 概念文档请先转为 DOCX 或 Markdown。')
      onPick({result})
    }catch(e){fail(e.message)}finally{lock(false)}
  }
  return h(ctx.Modal,{title:'选择参考文档',onClose:()=>{if(!busy)onClose()}},
    h('div',{className:'dd-external',onDragOver:e=>{e.preventDefault();if(!busy)setDragging(true)},onDragLeave:e=>{if(e.currentTarget===e.target)setDragging(false)},onDrop:e=>{e.preventDefault();setDragging(false);if(!busy)drop(e.dataTransfer?.files)}},
      h('div',{className:'dd-drop'+(dragging?' on':''),onClick:chooseFolder,role:'button',tabIndex:0,onKeyDown:e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();chooseFolder()}}},
        h('b',null,'拖入文件到这里'),h('small',null,'或在面板内浏览文件夹，然后点选一个文档')),
      dir&&h('div',{className:'dd-picker'},
        h('div',{className:'dd-crumbs'},...crumbs.map((crumb,index)=>h(Fragment,{key:crumb.path},
          index>0&&h('span',null,'/'),h('button',{type:'button',className:'btn tiny',disabled:busy,onClick:()=>list(crumb.path)},crumb.name)))),
        entries.length===0&&h('p',{className:'ms2-hint'},'这个文件夹里没有可引用的文档。'),
        h('div',{className:'dd-files'},...entries.map(entry=>entry.kind==='dir'
          ?h('button',{key:entry.path,type:'button',className:'dd-dir',disabled:busy,onClick:()=>list(entry.path)},h(PI,{name:'folder',size:14}),entry.name)
          :h('button',{key:entry.path,type:'button',className:'dd-dir',disabled:busy,onClick:()=>pickPath(entry.path)},h(PI,{name:'file',size:14}),entry.name,h('small',null,String(entry.format||'').toUpperCase()))))),
      error&&h('p',{role:'alert',className:'cs-alert'},error),
      h('div',{className:'cs-row'},h('button',{type:'button',className:'btn',disabled:busy,onClick:()=>{if(!busy)onClose()}},'取消'))))
}

// Measure rendered text rather than counting hard breaks; never scroll the host.
function reveal(area,start,end){
  const style=getComputedStyle(area),mirror=document.createElement('div')
  for(const key of ['font','letterSpacing','lineHeight','wordSpacing','whiteSpace','overflowWrap','wordBreak','tabSize','padding','textIndent','textAlign'])
    mirror.style[key]=style[key]
  Object.assign(mirror.style,{position:'fixed',visibility:'hidden',top:'0',left:'0',boxSizing:'border-box',width:area.clientWidth+'px'})
  const marker=document.createElement('span')
  marker.textContent='\u200b'
  mirror.append(area.value.slice(0,start),marker,area.value.slice(start))
  area.ownerDocument.body.append(mirror)
  const top=marker.getBoundingClientRect().top-mirror.getBoundingClientRect().top
  mirror.remove()
  area.focus({preventScroll:true})
  area.setSelectionRange(start,end)
  area.scrollTop=Math.max(0,top-area.clientHeight/3)
}

function WritingBody({ctx,doc,preview,changed,update,area,positions,onContextMenu}){
  useLayoutEffect(()=>{
    const node=area.current
    const saved=positions.get(doc.id)||{}
    if(!preview&&saved.selection)node.setSelectionRange(...saved.selection)
    const max=()=>Math.max(0,node.scrollHeight-node.clientHeight)
    node.scrollTop=saved.preview===preview?saved.top:(saved.ratio||0)*max()
    if(!preview&&saved.preview&&saved.unchanged)node.scrollTop=saved.editTop??node.scrollTop
    const initial=node.scrollTop
    return ()=>{
      positions.set(doc.id,{preview,top:node.scrollTop,ratio:max()?node.scrollTop/max():0,
        selection:preview?saved.selection:[node.selectionStart,node.selectionEnd,node.selectionDirection],
        editTop:preview?saved.top:node.scrollTop,unchanged:preview&&node.scrollTop===initial})
    }
  },[])
  return preview?h('div',{ref:area,className:'ed dd-preview',tabIndex:0},h(ctx.Markdown,{text:doc.content})):
    input('自由书写设计，或从工具栏插入模板',doc.content,content=>update({content}),{rows:12,ref:area,onContextMenu,className:'ed dd-text'+(changed?' changed':'')})
}

export function Editor({ctx,w,save,notify,tools,session=reviewSession(ctx.view,ctx.state.root),onTab,api,prepare,refreshAI,onRefresh,onApply,needsWorkspaceSave}){
  const [id,pick]=useState(ctx.focus?.id||ctx.view?.id||''),[preview,toggle]=useState(false),[wide,expand]=useState(false)
  const [busy,lock]=useState(false),[remove,confirm]=useState(false),[externalOpen,openExternal]=useState(false)
  const ref=useRef(null),side=useRef(null)
  const positions=useRef(ctx.view?.positions||new Map()).current
  const doc=w.docs.find(d=>d.id===id)||w.docs[0]
  const [dispatch,offerDispatch]=useState(null),[menu,setMenu]=useState(null)
  const [target,setTarget]=useState(ctx.dshRecognition?'dsh':'codex')
  function openDispatch(source){
    if(recognitionDisabled||session.composing||ctx.isCurrentProject?.()===false)return
    offerDispatch({source,w,identity})
  }
  function collaborate(){
    setMenu(null)
    if(!eligible.has(doc?.id)||preview)return
    try{
      const range=selectionRange(doc,ref.current)
      openDispatch({...range,title:doc.title,to:ctx.dshRecognition?'codex':'dsh'})
    }catch(e){notify(e.message)}
  }
  function contextMenu(e){
    if(e.shiftKey||e.target.selectionStart===e.target.selectionEnd||recognitionDisabled||!eligible.has(doc.id))return
    e.preventDefault()
    setMenu({left:Math.max(0,Math.min(e.clientX,window.innerWidth-170)),top:Math.max(0,Math.min(e.clientY,window.innerHeight-94))})
  }
  // Async handlers must patch the latest workspace, not the snapshot they closed over.
  const latest=useRef({w,doc})
  latest.current={w,doc}
  useEffect(()=>{if(ctx.view)Object.assign(ctx.view,{id,positions})},[id])
  const {docs,selected,eligible,identity,toggle:checkDoc,shortcut}=useDocSelection({ctx,w,session,doc})
  // A draft or selection change invalidates the entire material preview.
  const stale=dispatch&&(dispatch.w!==w||session.tab!=='docs'||(dispatch.source.documents?
    dispatch.identity!==identity:dispatch.source.docId!==doc?.id))
  useEffect(()=>{if(stale){offerDispatch(null);notify('文档或范围已变化，请重新核对。')}},[stale])
  const activeIds=new Set(extractable(w).map(d=>d.id))
  const inactive=w.items.filter(i=>!activeIds.has(i.docId))
  const [panel,view]=useState('正文')
  const ai=useRecognition({ctx,w,session,docs,identity,currentDoc:doc?.id,prepare,api,onRefresh,refreshAI,
    editing:()=>!!dispatch||externalOpen||busy||remove||!!ref.current?.ownerDocument.activeElement?.closest('.dd-docs .paper :is(input,textarea,select)')})
  useLayoutEffect(()=>{
    if(['confirm','error','preparing'].includes(ai.task?.status)&&side.current){
      side.current.scrollTop=0
      side.current.querySelector('.dd-settings-pane')?.scrollTo({top:0})
    }
  },[ai.task?.status])
  const all=eligible.size>0&&selected.size===eligible.size
  const statuses={new:'○ 未识别',changed:'● 已改',ready:'✓ 已识别',running:'◷ '+(recognitionProgress(ai.task)?.badge||'处理中'),resumable:'◷ 待续',failed:'! 失败',empty:'○ 0 项',partial:'! 部分识别'}
  function documentRow(d){
    const status=liveStatus(eligible.get(d.id),ai.task)
    return h('div',{key:d.id,className:'di'+(d.category==='设计'?'':' x')+(doc===d?' on':'')},
      d.category==='设计'&&h('input',{type:'checkbox','aria-label':'提取 '+d.title,checked:selected.has(d.id),
        disabled:!status,onChange:e=>checkDoc(d.id,e)}),
      h('button',{type:'button',className:'dd-doc-name',title:d.title,onClick:()=>choose(d.id),'aria-current':doc===d?'page':undefined},
        h('span',null,d.title||'未命名文档'),
        h('small',{'data-status':status},d.category!=='设计'?d.category:status?statuses[status]:d.content.trim()?'不可选':'空稿')))
  }
  function docGroup(c){
    const list=w.docs.filter(d=>d.category===c)
    return h(Fragment,{key:c},c==='设计'?h(Fragment,null,
      box('fold dd-doc-select',h('input',{type:'checkbox','aria-label':'全选可识别设计文档',
        checked:all,disabled:!eligible.size,ref:node=>{if(node)node.indeterminate=!!selected.size&&!all},
        onChange:e=>shortcut(e.target.checked?'all':'clear')}),
        '设计 · '+eligible.size,space(),'已选 '+selected.size),
      box('dd-doc-actions',...[
        ['all','全选'],['clear','清空'],['invert','反选'],['current','仅当前'],['pending','待识别']
      ].map(([action,label])=>btn(label,()=>shortcut(action,ai.task),false,!eligible.size||action==='current'&&!eligible.has(doc?.id),{key:action}))))
      :box('fold',c+' · 不参与'),...list.map(documentRow))
  }
  function locate(i){
    const range=i&&doc&&i.docId===doc.id&&sourceRange(doc,i)
    if(!range){notify('原文已变更或摘录重复，无法唯一定位，请重新提取。');return}
    view('正文')
    jump(range.start,range.end,doc.id)
    return true
  }
  useEffect(()=>{
    const target=ctx.focus?.id
    if(!target)return
    const wanted=w.docs.find(d=>d.id===target)
    if(!wanted){notify('原文已失效，无法定位。');return}
    pick(target)
    if(Number.isSafeInteger(ctx.focus?.line)&&ctx.focus.line>0&&ctx.focus.quote){
      const lines=wanted.content.split(/\r?\n/),idx=ctx.focus.line-1,quote=ctx.focus.quote
      const offset=lines[idx]?.indexOf(quote)
      if(offset>=0&&lines[idx].lastIndexOf(quote)===offset){
        const start=lines.slice(0,idx).reduce((n,line)=>n+line.length+1,0)+offset
        view('正文');jump(start,start+quote.length,wanted.id)
      }else notify('原句已变化或位置不唯一，请重新核对。')
    }else if(ctx.focus?.section){
      const range=sourceRange(wanted,currentDesign(w).items.find(i=>i.docId===target&&i.id===ctx.focus.section)||{})
      if(range){view('正文');jump(range.start,range.end)}
      else notify('原文已变更或摘录重复，无法唯一定位，请重新提取。')
    }
  },[ctx.focus?.id,ctx.focus?.section,ctx.focus?.line,ctx.focus?.quote])
  const changed=changedRange(doc?.extracted,doc?.content)
  const choose=id=>{view('正文');pick(id);toggle(false);confirm(false)}
  function add(category,copy=false){
    const id=uid()
    const d={...(copy?doc:{}),id,uid:id,title:copy?doc.title+' 副本':'未命名'+category,category,status:'草稿',content:copy?doc.content:'',updatedAt:new Date().toISOString()}
    delete d.extracted
    save({...w,docs:[d,...w.docs]})
    choose(id)
  }
  const update=patch=>save({...w,docs:w.docs.map(d=>d===doc?{...d,...patch,updatedAt:new Date().toISOString()}:d)})
  function patchDoc(targetId,patch){
    const base=latest.current.w
    if(!base.docs.some(d=>d.id===targetId))return false
    save({...base,docs:base.docs.map(d=>d.id===targetId?{...d,...patch,updatedAt:new Date().toISOString()}:d)})
    return true
  }
  function addExternal(list){
    const incoming=Array.isArray(list)?list:[list]
    const docs=incoming.filter(Boolean).map(fields=>{const id=uid();return {...fields,id,uid:id,status:'草稿',updatedAt:new Date().toISOString()}})
    if(!docs.length)return
    save({...w,docs:[...docs,...w.docs]})
    openExternal(false)
    choose(docs[0].id)
    notify('已引用 '+docs.length+' 个外部文档。')
  }
  async function refreshReference(){
    if(!doc?.sourcePath||busy)return
    const targetId=doc.id
    lock(true)
    try{
      const result=await ctx.api('read-external-doc',{path:doc.sourcePath})
      if(ctx.isCurrentProject?.()===false)return
      const patch=result.unsupported?{format:result.format,size:result.size,referenceOnly:true}:{content:result.text,format:result.format,size:result.size,referenceOnly:false}
      if(!patchDoc(targetId,patch)){notify('该文档已被删除，未写入刷新结果。');return}
      notify(result.unsupported?'已刷新引用信息；该格式只登记为来源引用。':'已从源文件刷新正文。')
    }catch(e){notify(e.message)}finally{lock(false)}
  }
  function jump(start,end,targetId){
    toggle(false)
    requestAnimationFrame(()=>{
      const area=ref.current
      if(!area)return
      if(area.tagName==='TEXTAREA'&&(!targetId||latest.current.doc?.id===targetId))reveal(area,start,end)
    })
  }
  function insert(before,after=''){
    const area=ref.current
    if(!area)return
    const {selectionStart:a,selectionEnd:b,value}=area
    update({content:value.slice(0,a)+before+value.slice(a,b)+after+value.slice(b)})
    jump(a+before.length,b+before.length)
  }
  function addBlock(kind){
    const area=ref.current
    if(!area||!kind)return
    const {text,caret}=insertTemplate(area.value,area.selectionEnd,kind)
    update({content:text})
    jump(caret,caret)
  }
  function extract(){
    expand(false)
    view('识别')
    notify('')
    side.current?.scrollTo({top:0})
    requestAnimationFrame(()=>{
      side.current?.querySelector('.dd-settings-pane')?.scrollTo({top:0})
      side.current?.querySelector('[data-recognition-target][aria-pressed=true]')?.focus()
    })
  }
  function openSource(item){
    if(item&&w.docs.filter(d=>d.id===item.docId).length!==1){notify('原文已失效，无法定位。');return}
    onTab('docs')
    if(!item)return
    choose(item.docId)
    const range=sourceRange(w.docs.find(d=>d.id===item.docId),item)
    if(range)jump(range.start,range.end,item.docId)
    else notify('原文已变更或摘录重复，无法唯一定位，请重新提取。')
  }
  const {batches,tab:page,active:batchId}=session
  const latestBatch=batches[0]
  const allBatches=[...batches,...(session.pageBatches||[])]
  const outline=page==='docs'&&session.outlines?.find(o=>o.docIds.includes(doc?.id))
  const preferred=outline?.reviewId||outline?.id
  const perDoc=outline&&eligible.get(doc.id)?.status!=='changed'&&allBatches.find(b=>b.id===preferred&&!b.historyOnly)
  const batch=perDoc||allBatches.find(b=>b.id===batchId)||latestBatch
  const newBatch=latestBatch&&batchId&&latestBatch.id!==batchId&&latestBatch.remaining
  const disabled=session.saving||session.refreshingReport||ctx.busy||busy
  const recognitionDisabled=!!(disabled||session.loading||session.recovery)
  return h(Fragment,null,
    menu&&portal(h('div',{className:'collab-menu',style:menu,onBlur:e=>{if(!e.currentTarget.contains(e.relatedTarget))setMenu(null)},
      onKeyDown:e=>{if(e.key==='Escape')setMenu(null)}},
      btn('AI 协作',collaborate,false,recognitionDisabled,{autoFocus:true}),hint('Shift + 右键打开系统菜单'))),
    dispatch&&!stale&&h(DispatchDialog,{ctx:needsWorkspaceSave?{...ctx,dirty:true}:ctx,source:dispatch.source,docs:w.docs,close:()=>offerDispatch(null),save:async()=>{
      if(latest.current.w!==dispatch.w)throw Error('文档已变化，请重新核对。')
      if(needsWorkspaceSave)await save(dispatch.w)
      await prepare(true)
    }}),
    box('tabs3',tab('文档',()=>onTab('docs'),page==='docs',disabled),
      tab('提取复核'+(batch?' · '+batch.count+' 项 · 待处理 '+batch.remaining:''),()=>onTab('review',perDoc?.id),page==='review',disabled),
      tab('概念参考',()=>onTab('concept'),page==='concept',disabled),
      session.recovery&&page!=='review'&&btn('有待恢复的导入',()=>onTab('review'),false,disabled),
      !session.recovery&&newBatch>0&&btn('查看新批次 · '+latestBatch.remaining+' 项',()=>onTab('review',latestBatch.id),false,disabled),
      space(),tools),
    page==='docs'&&box('dd-switch',...['目录','正文','识别'].map(t=>btn(t==='识别'?'识别栏':t,()=>{if(t==='识别')expand(false);view(t)},t===panel,false,{key:t}))),
    page==='review'?h(ExtractionReview,{ctx,session,onSource:openSource,onRefresh,onApply}):
    page==='concept'?h(Concept,{ctx,doc,notify}):h('div',{className:'dl dd-docs mode-'+panel+(wide?' wide':''),
      onCompositionStartCapture:()=>{session.composing=true},
      onCompositionEndCapture:()=>{session.composing=false}},
      box('lst dd-panel list',box('lh',h('b',null,'文档'),space(),btn('＋ 新建',()=>add('设计'),true,false,{'aria-label':'新建文档'}),btn('引用',()=>openExternal(true),true)),
        ...categories.map(docGroup),
        inactive.length>0&&h('details',null,h('summary',null,'失效来源 · '+inactive.length),...inactive.map(i=>h('section',{key:i.id},h('strong',null,i.name),hint(sourceStatus(w,i)),...(i.files||[]).map(path=>btn(path,()=>ctx.navigate('code',{file:path}),false,!ctx.state.designFiles?.some(f=>f.path===path),{key:path}))))),
        box('bar2',hint(!docs.length?(eligible.size?'请勾选有正文的设计文档。':'请先写入设计正文。'):'已选 '+docs.length+' 份 · 先核对发送范围'),
          btn('AI 识别',extract,false,!docs.length||disabled||session.loading||session.recovery,{className:'btn sm dd-compact-jump'}))),
      !doc?box('pv dd-panel paper dd-blank',h('h3',null,'在这里写设计'),hint('新建文档后可以自由书写，也可以在同一篇里插入多种模板。')):
      box('pv dd-panel paper',box('edh',input('文档标题',doc.title,title=>update({title}),{className:'ttl dd-title'}),
        select('分类',doc.category,categories,category=>update({category})),select('状态',doc.status,['草稿','定稿'],status=>update({status})),space(),doc.updatedAt&&hint(stamp(doc.updatedAt)+' 修改'),btn(preview?'编辑':'预览',()=>toggle(!preview))),
        preview&&wide&&btn('⇔ 展开识别栏',()=>expand(false)),
        !preview&&box('tbar',...[['标题','## '],['加粗','**','**'],['列表','- '],['// 注释','// ']].map(([label,a,b])=>tab(label,()=>insert(a,b))),space(),
          btn('选区 AI 协作',collaborate,false,recognitionDisabled||!eligible.has(doc.id),{
            className:'btn sm dd-collab-selection','aria-haspopup':'dialog',
            title:'在设计正文中选中完整条目，点击这里或右键选择 AI 协作'}),
          h('select',{'aria-label':'插入模板',value:'',onChange:e=>addBlock(e.target.value)},
            h('option',{value:'',disabled:true},'＋ 插入模板'),
            ...templates.map(k=>h('option',{key:k,value:k},k))),tab(wide?'⇔ 展开识别栏':'⇔ 收起识别栏',()=>expand(!wide))),
        h(WritingBody,{key:doc.id+':'+preview,ctx,doc,preview,changed,update,area:ref,positions,onContextMenu:contextMenu}),
        box('edf',hint(doc.content.length+' 字'),doc.sourcePath&&hint('外部引用：'+doc.sourcePath),doc.referenceOnly&&hint('仅来源引用，不参与提取'),doc.external&&btn('刷新引用',refreshReference,false,busy),space(),hint(doc.category==='设计'?'可自由书写，也可插入模板':'此分类不参与提取'),btn('复制文档',()=>add(doc.category,true)),btn(remove?'确认删除':'删除',()=>{if(!remove)return confirm(true);save({...w,docs:w.docs.filter(d=>d!==doc)});choose('')}),remove&&btn('取消',()=>confirm(false)))),
      h('div',{className:'ol dd-panel outline',ref:side},wide&&h(CompactTitle),
        !wide&&h(Recognition,{doc,w,session,onLocate:locate,ai,docs,target,onTarget:setTarget,onDispatch:openDispatch,
          disabled:recognitionDisabled,
          review:id=>onTab('review',id)}))),
    externalOpen&&h(ExternalDocDialog,{ctx,onCreate:addExternal,onClose:()=>openExternal(false)}))
}

export function DesignPage(ctx){
  return h(DesignSession,{key:JSON.stringify([ctx.state.root,ctx.state.project?.modId]),ctx})
}
function DesignSession({ctx}){
  const root=ctx.state.root
  const editor=ctx.tab==='design',analysis=ctx.tab==='analysis',code=ctx.tab==='code'
  const [session]=useState(()=>{
    const session=reviewSession(ctx.view,root)
    session.loading=false
    session.saving=false
    session.refreshingReport=false
    session.stale=true
    if(editor&&ctx.focus?.reviewId&&ctx.focus!==session.opened){
      session.active=ctx.focus.reviewId
      session.tab='review'
      session.opened=ctx.focus
    }
    if(ctx.focus?.id&&ctx.focus!==session.opened){
      if(editor)session.tab='docs'
      if(code&&ctx.view)Object.assign(ctx.view,{id:ctx.focus.id,network:'',flow:false,collapsed:false,all:false,query:''})
      session.opened=ctx.focus
    }
    return session
  })
  const [w,set]=useState(null),[message,notify]=useState(''),[status,mark]=useState('')
  const [history,setHistory]=useState([]),[result,offer]=useState(null),[association,showLinks]=useState(null)
  const [,draw]=useReducer(n=>n+1,0)
  const pending=useRef(null),alive=useRef(true),version=useRef(0),revision=useRef(null),legacy=useRef(false)
  const inFlight=useRef(null),generation=useRef(0),inspection=useRef(0)
  const current=()=>alive.current&&ctx.isCurrentProject?.()!==false
  const api=(action,payload={})=>ctx.api(action,{projectRoot:root,modId:ctx.state.project?.modId,...payload})
  function publish(state,label){
    if(!current())return
    mark(label)
    ctx.publishSave?.('design',state)
  }
  async function flushDesign(){
    while(pending.current){
      const active=inFlight.current
      await active
      if(pending.current&&active===inFlight.current)throw Error('设计文档保存失败，请重试保存。')
    }
  }
  useEffect(()=>ctx.beforeProjectChange?.('design',flushDesign),[root])
  function save(value){
    if(!current()||session.saving)return Promise.resolve()
    if(status==='保存失败')notify('')
    set(value)
    session.w=value
    session.stale=true
    publish('saving','正在保存…')
    const rev=++version.current
    pending.current=value
    const promise=serialize(root,'workspace',async()=>{
      if(version.current!==rev)return
      if(ctx.isCurrentProject?.()===false)throw Error('工程已切换。')
      const updated=await api('project-design-save',{kind:'design',name:'workspace',value,revision:revision.current})
      revision.current=updated.revision
      legacy.current=false
    })
    inFlight.current=promise
    promise.then(()=>{if(current()&&version.current===rev){pending.current=null;publish('saved','已自动保存')}},e=>{
      if(current()&&version.current===rev){publish('error','保存失败');notify(e.message)}
    })
    return promise
  }
  async function prepare(firstSave=false){
    await flushDesign()
    if(!current())throw Error('工程已切换。')
    if(firstSave&&legacy.current)await save(session.w)
    await ctx.beforeChange?.()
    if(!current())throw Error('工程已切换。')
  }
  async function inspect({batchId,targets,sources,sourceFocus,enter,job,canEnter}){
    if(!batchId||!current()||session.saving)return
    const ticket=++inspection.current
    const sourceWorkspace=session.w
    session.loading=true
    session.stale=true
    draw()
    try{
      await prepare()
      if(!current()||ticket!==inspection.current||canEnter&&!canEnter())return
      if(sourceWorkspace!==session.w)throw Error('文档已修改，请重新核对。')
      const slot=session.slots.get(batchId)
      const chosen=targets||slot?.targets||{}
      const before=version.current
      const payload={batchId,targets:chosen,sources:sources??slot?.sources??[],...(job?{autoRequestId:job.jobId}:{})}
      const result=await api('review-inspect',payload)
      await assertCurrent(session.w,result.batch)
      if(!current()||ticket!==inspection.current||canEnter&&!canEnter())return
      if(job&&(result.batch.source!=='model'||job.designDigest!==result.batch.designDigest||
        JSON.stringify(job.docIds)!==JSON.stringify(result.batch.docIds)))throw Error('AI 识别批次与发送范围不符，请刷新。')
      if(before!==version.current||batchId!==result.batch.id)throw Error('复核内容已变更，请刷新。')
      acceptInspection(session,result,chosen,sourceFocus)
      session.stale=false
      if(enter){
        session.tab='review'
        session.report=null
        session.log=false
      }
      return true
    }catch(e){
      if(current()&&ticket===inspection.current){
        notify(e.message)
        return false
      }
    }
    finally{if(current()&&ticket===inspection.current){session.loading=false;draw()}}
  }
  async function refresh(silent=false,reinspect=false){
    const token=++generation.current
    try{
      const inputs=session.w?.docs
      const [value,archive,state]=await Promise.all([record(ctx.api,root,'ai-results'),record(ctx.api,root,'ai-history'),editor?api('review-state'):null])
      if(!current()||token!==generation.current)return
      // Flow, analysis and link suggestions stay in their own tools. Only the
      // host's verified extraction index may provide entries for the review tab.
      const options=batches(value,archive).filter(x=>!x.requestId)
      setHistory(options)
      offer(options[0]||null)
      if(state){
        const known=[...state.batches,...(state.pageBatches||[])]
        if(session.active&&!known.some(b=>b.id===session.active)){
          session.stale=true
          session.active=null
        }
        Object.assign(session,{batches:state.batches,pageBatches:state.pageBatches||[],outlines:state.outlines||[],
          recognitionStates:state.recognitionStates||[],recognitionInputs:new Map(inputs?.map(d=>[d.id,d])),pending:state.pending,history:state.history,recovery:state.recovery})
        draw()
        const selected=known.find(b=>b.id===session.active)||state.batches[0]
        if(!silent)notify(state.batches.length||options.length?'':'还没有可用的结果。')
        if(reinspect&&session.tab==='review'&&selected&&!state.recovery&&!session.saving)await inspect({batchId:selected.id})
      }else if(!silent)notify(options.length?'':'还没有可用的结果。')
    }catch(e){if(current()&&token===generation.current)notify(e.message)}
  }
  async function manualRefresh(){
    if(!current()||session.loading||session.saving||session.refreshingReport||ctx.busy)return
    session.refreshingReport=true
    draw()
    try{await refresh(false,true)}
    finally{if(current()){session.refreshingReport=false;draw()}}
  }
  function changeTab(page,id){
    if(session.saving||session.refreshingReport||ctx.busy)return
    if(page==='review'&&id&&!session.recovery){
      notify('')
      inspect({batchId:id,enter:true})
      return
    }
    inspection.current++
    session.loading=false
    session.tab=page
    notify('')
    if(id){session.report=null;session.log=false}
    draw()
    const batchId=id||session.active||session.batches[0]?.id
    if(page==='review'&&batchId&&!session.recovery)inspect({batchId})
  }
  async function apply(action,payload){
    if(!current()||session.loading||session.saving||session.refreshingReport||ctx.busy||action==='review-apply'&&(session.stale||session.recovery))return
    if(action==='review-apply'){
      const slot=session.slots.get(session.active)
      if(!slot||payload.token!==slot.token)return
      const selected=new Set(payload.decisions.map(x=>x.id))
      const dirty=slot.rows.find(r=>selected.has(r.id)&&r.targetUid&&ctx.reviewWarnings?.has(JSON.stringify(['pending',root,r.kind,r.targetUid])))
      if(dirty){notify('「'+dirty.name+'」有未保存的补填内容，请先在'+names[dirty.kind]+'页保存进度，再返回复核。');return}
    }
    session.saving=true
    session.stale=true
    generation.current++
    notify('')
    draw()
    try{
      await flushDesign()
      if(!current())return
      const result=await ctx.commitReview(action,payload)
      if(!current())return
      acceptReport(session,result)
      if(result.report?.results.some(r=>['undo','reopen'].includes(r.action))){
        const id=result.report.batchId
        const slot=session.slots.get(id)
        if(slot)Object.assign(slot,{filter:'all',query:'',kind:'',targets:{},sources:[],focus:result.report.results[0].id,folded:new Set()})
        session.active=id
      }
      if(result.workspace){
        session.w=workspace(result.workspace)
        set(session.w)
        revision.current=result.revision
        legacy.current=false
        publish('saved','已保存')
      }
    }catch(e){if(current())notify(e.message)}
    finally{
      if(current()){
        session.refreshingReport=true
        session.saving=false
        try{await refresh(true,true)}
        finally{
          session.refreshingReport=false
          if(current())draw()
        }
      }
    }
  }
  useEffect(()=>{
    let live=true
    alive.current=true
    ctx.publishSave?.('design','idle')
    serialize(root,'workspace',()=>api('project-record-read',{kind:'design',name:'workspace'})).then(data=>{
      if(!live||!current())return
      revision.current=data.revision
      legacy.current=data.value==null
      session.w=workspace(data.value,ctx.drafts.design)
      set(session.w)
      refresh(true,true)
    }).catch(e=>{if(live&&current())notify(e.message)})
    const check=()=>{if(current()&&!session.saving&&!session.loading&&!session.refreshingReport)refresh(true)}
    if(editor)window.addEventListener('focus',check)
    return ()=>{live=false;alive.current=false;session.composing=false;generation.current++;inspection.current++;window.removeEventListener('focus',check)}
  },[root])
  const title={design:'设计文档',analysis:'AI 分析',code:'代码结构',ancients:'先古',monsters:'怪物',orbs:'充能球'}[ctx.tab]
  const subtitle=analysis?'记录实测问题，选择交给 AI 的资料；在控制台排查当前工程的操作和编译错误。':editor?'AI 识别设计文档，复核后写入内容页。':kindsText(ctx.tab)
  const tools=h('fieldset',{className:'dd-tools',disabled:!!(session.saving||ctx.busy)},hint(status),status==='保存失败'&&btn('重试保存',()=>save(pending.current)),
    history.length>1&&select('AI 结果批次',result?.id||'',history.map(r=>r.id),id=>{offer(history.find(r=>r.id===id));showLinks(null)},(_,index)=>batchLabel(history[index],index)),
    btn(editor?'刷新批次':'刷新 AI 结果',manualRefresh,false,session.loading||session.saving||session.refreshingReport))
  async function reloadEntryDesign(){
    await flushDesign()
    const d=await api('project-record-read',{kind:'design',name:'workspace'})
    if(!current())return
    revision.current=d.revision
    session.w=workspace(d.value)
    set(session.w)
  }
  const props={ctx:{...ctx,reloadEntryDesign},w,workspaceRevision:revision.current,needsWorkspaceSave:legacy.current||status==='保存失败',save,notify,session,result,history,tools,refreshAI:()=>refresh(true),onApply:apply,onTab:changeTab,api,prepare,
    onRefresh:payload=>session.refreshingReport?undefined:payload?inspect(payload):manualRefresh()}
  return h(ProtoPage,{page:editor||association?'doc':code?'code':analysis?'ai':'list',wrap:!code||!!association,className:'dd-page dd-work'},
    !code&&!editor&&h('section',{className:'hero studio-heading'},h('h2',null,title),h('p',null,subtitle)),
    !analysis&&!code&&!editor&&tools,
    message&&h('div',{role:'status',className:'dd-message'},message),
    analysis?h(Analysis,{...props,w:w?currentDesign(w):null,loading:!message}):!w?!message&&hint('正在读取工程记录…'):h(Fragment,null,
      !association&&(!editor||session.tab==='docs')&&result?.items&&result.id!==w.lastBatch&&row(hint(result.purpose==='association'?'收到文件关联建议':'历史 AI 识别结果 · 只读'),btn('查看建议',()=>showLinks(result),true)),
      association?h(AssociationReview,{...props,batch:association,close:()=>showLinks(null)}):h(editor?Editor:code?Code:Entities,{...props,key:ctx.tab})))
}
function kindsText(tab){
  return {monsters:'分为两部分：适用于所有怪物的规则，和具体的怪物设计。',ancients:'游戏里的先古之民：出现条件、选项池、对话。',orbs:'被动、激发和数值。'}[tab]+'由手写代码实现，这里不提供预设表单。'
}
