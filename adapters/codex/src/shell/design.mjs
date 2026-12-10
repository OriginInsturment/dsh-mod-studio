import {useState,useEffect,useRef,useLayoutEffect} from 'react'
import {ProtoPage,PI} from './prototype.mjs'
import {Fragment} from 'react'
import {currentDesign,sourceRange,sourceStatus,batchLabel,workspace,serialize,extractable,groups,reviewable,changedRange,mergeItems,fromRules,canImport,batches,designDigest,names,categories} from './design-model.mjs'
import {h,el,box,space,tab,clickable,row,hint,btn,input,select,stamp,record,designRequest,compareSaved,source,sourceWarnings,uid} from './design-ui.mjs'
import {insertTemplate,ruleTemplates,aiTemplates} from './design-templates.mjs'
import {Code,Entities} from './design-code.mjs'
import {Analysis} from './design-analysis.mjs'
import {MechanismDialog} from './design-mechanism.mjs'
import {ArchifyView} from './design-archify.mjs'

function differences(list){
  if(list.length<2)return null
  const rows=list.map(i=>({'原文':i.excerpt,'状态':i.status,'生成牌':i.generated?'是':'否','分类':i.subtype,'关联文件':i.files,'细节':i.details,...i.candidate?.fields,'预设':i.candidate?.preset}))
  const fields=[...new Set(rows.flatMap(Object.keys))].filter(key=>new Set(rows.map(r=>JSON.stringify(r[key]))).size>1)
  return fields.length?box('dd-diff',...rows.map((r,n)=>h('section',{key:n},h('strong',null,'候选 '+(n+1)+' · 差异'),
    ...fields.map(k=>h('div',{key:k},k+'：'+(r[k]==null?'未提供':typeof r[k]==='object'?JSON.stringify(r[k]):String(r[k]))))))):hint('候选内容相同，请核对来源。')
}

export function Review({ctx,w,save,batch,close,notify}) {
  const [selection,set]=useState([]),[busy,lock]=useState(false)
  const [resolve,replace]=useState({})
  const candidatesFor=i=>w.items.filter(old=>old.kind===i.kind&&old.name===i.name&&old.docId!==i.docId)
  const eligible=reviewable(w,batch.items||[])
  const buckets=groups(eligible)
  const selected=eligible.filter(i=>selection.includes(i.id))
  const undecided=selected.some(i=>candidatesFor(i).length&&!resolve[i.id])
  async function apply(){
    if(busy||ctx.busy)return
    lock(true);ctx.setBusy?.(true)
    try{
      await compareSaved(ctx,w,batch)
      const items=mergeItems(w.items,selected,Object.fromEntries(Object.entries(resolve).filter(([,v])=>v!=='new')))
      const candidates=selected.filter(canImport).map(i=>i.candidate)
      const result=candidates.length?await ctx.importDesignPresets(candidates):null
      await save({...w,items,lastBatch:batch.id,extractedAt:new Date().toISOString(),
        docs:w.docs.map(d=>selected.some(i=>i.docId===d.id)?{...d,extracted:d.content}:d)})
      notify('已保存 '+selected.length+' 项识别结果，导入 '+(result?.imported?.length||0)+' 项预设，跳过 '+(result?.skipped?.length||0)+' 项。')
      close()
    }catch(e){notify(e.message)}finally{lock(false);ctx.setBusy?.(false)}
  }
  return box('rv',
    box('pvh',h('b',null,'提取结果 · 待你复核'),h('span',null,'来自 '+new Set(eligible.map(i=>i.docId)).size+' 个文档'),space(),btn('返回写作',close,false,busy)),
    box('rg','同名条目只能选一项。仅导入勾选项，缺少字段的条目只保存识别结果。'),
    eligible.length!==batch.items.length&&sourceWarnings(w,batch.items,i=>{if(!busy){close();ctx.navigate('design',{id:i.docId})}},busy),
    !buckets.length&&hint('未识别到可用条目，可继续写作或交给 AI 提取。'),
    ...buckets.map(list=>h(Fragment,{key:list[0].id},
      list.length>1&&box('rg',list[0].name+' · 同名待选择'),
      differences(list),
      ...list.map((i,n)=>h('div',{key:i.id,className:'rr dd-check'},
        h('input',{type:'checkbox','aria-label':i.name+' · '+source(w,i),disabled:busy,checked:selection.includes(i.id),
          onChange:e=>set([...selection.filter(id=>!list.some(x=>x.id===id)),...(e.target.checked?[i.id]:[])])}),
        h('div',null,h('b',null,list.length>1?'候选 '+(n+1)+' · ':'',i.name,h('span',{className:'sub2'},i.subtype||names[i.kind])),
          h('small',null,i.excerpt||i.candidate?.effectSummary?.join('；')),i.generated&&hint('生成牌，仅保存设计，不进卡池'),
          i.files?.length>0&&hint(i.files.join('、')),
          i.candidate&&h('details',null,h('summary',null,'预设详情'),h('pre',null,JSON.stringify(i.candidate,null,2)))),
        h('span',{className:'src'},source(w,i)),
        h('span',{className:'sp2 '+(list.length>1?'bad':canImport(i)?'gen':'man')},i.status||'待确认'),
        candidatesFor(i).length>0&&box('cf',h('select',{'aria-label':'同名处理 · '+i.name,value:resolve[i.id]||'',disabled:busy,onChange:e=>replace({...resolve,[i.id]:e.target.value})},
          h('option',{value:''},'请选择同名条目的处理方式'),h('option',{value:'new'},'保留原条目，另存为新设计'),
          ...candidatesFor(i).map(old=>h('option',{key:old.id,value:old.id},'替换 '+source(w,old)+' · '+old.id)))))))),
    box('bar2',btn('勾选无冲突项',()=>set(buckets.filter(a=>a.length===1).map(a=>a[0].id)),false,busy),
      btn('保存 '+selected.length+' 条设计 · 其中 '+selected.filter(canImport).length+' 条可导入预设',apply,true,busy||undecided||!selection.length)))
}

function conceptSection(title,...children){
  return h('section',{className:'dd-concept-section',key:title},h('h5',null,title),...children)
}
export function ConceptBrief({concept,textOpen,textState,onText}){
  const brief=concept?.brief||{}
  const philosophy=brief.philosophy||{}
  const meta=[concept?.sourceFormat?String(concept.sourceFormat).toUpperCase():'',concept?.revision?'第 '+concept.revision+' 版':'',concept?.textLength!=null?concept.textLength+' 字':'',concept?.updatedAt?'更新 '+stamp(concept.updatedAt):''].filter(Boolean)
  return box('dd-concept',
    h('div',{className:'dd-concept-head'},h('b',null,concept?.title||brief.title||'概念参考'),h('span',{className:'dd-concept-meta'},meta.join(' · '))),
    concept?.sourcePath&&hint('来源：'+concept.sourcePath),
    concept?.sourceMissing&&hint('来源文件已移动或删除；下面是上次解析的结果。'),
    concept?.stale&&hint('来源文档已修改；点「刷新参考」重新解析。'),
    philosophy.summary&&conceptSection('设计理念 · '+(philosophy.mode==='stated'?'原文陈述':'由结构推断'),h('p',null,philosophy.summary)),
    (philosophy.pillars||[]).length>0&&conceptSection('体系支柱',...(philosophy.pillars||[]).map((pillar,index)=>h('div',{key:index,className:'dd-concept-item'},
      h('b',null,pillar.name||('支柱 '+(index+1))),h('span',null,pillar.statement),pillar.basis==='derived'&&hint('由文档结构推断')))),
    (brief.coreLoop||[]).length>0&&conceptSection('核心循环',h('ol',null,...brief.coreLoop.map((step,index)=>h('li',{key:index},step)))),
    (brief.resources||[]).length>0&&conceptSection('资源层',h('div',{className:'dd-concept-tags'},...brief.resources.map(resource=>h('code',{key:resource.name},resource.name)))),
    (brief.systems||[]).length>0&&conceptSection('体系与词条',...brief.systems.map(system=>h('div',{key:system.name,className:'dd-concept-item'},
      h('b',null,system.name),(system.mechanics||[]).length>0&&h('small',null,system.mechanics.map(entry=>entry.term).join('、'))))),
    (philosophy.principles||[]).length>0&&conceptSection('设计原则',...philosophy.principles.map((principle,index)=>h('div',{key:index,className:'dd-concept-line'},
      h('span',null,principle.statement),principle.basis==='derived'&&hint('由文档结构推断')))),
    (philosophy.nonGoals||[]).length>0&&conceptSection('非目标',...philosophy.nonGoals.map((goal,index)=>h('div',{key:index,className:'dd-concept-line'},goal))),
    brief.vocabulary?.samples?.length>0&&conceptSection('机制词条（'+(brief.vocabulary.total||brief.vocabulary.samples.length)+' 条）',
      ...brief.vocabulary.samples.map(entry=>h('div',{key:entry.term,className:'dd-concept-item'},h('b',null,entry.term),h('small',null,entry.definition)))),
    (brief.phases||[]).length>0&&conceptSection('实施阶段',...brief.phases.map((phase,index)=>h('div',{key:index,className:'dd-concept-line'},phase))),
    (brief.openQuestions||[]).length>0&&conceptSection('待定方向',...brief.openQuestions.map((question,index)=>h('div',{key:index,className:'dd-concept-line'},question))),
    (brief.warnings||[]).length>0&&conceptSection('解析提示',...brief.warnings.map((warning,index)=>hint(warning))),
    h('div',{className:'dd-concept-actions'},btn(textOpen?'收起原文':'查看解析原文',onText),hint('原文按纯文本显示，是上面归纳的依据。')),
    textOpen&&box('dd-concept-text',textState?.error?h('p',{className:'cs-alert'},textState.error):textState?.text==null?hint('正在读取原文…'):h('pre',null,textState.text)),
    h('details',{className:'dd-concept-json'},h('summary',null,'查看解析数据（JSON）'),h('pre',null,JSON.stringify(brief,null,2))))
}
export function LogicBrief({ctx,concept,textOpen,textState,onText}){
  const brief=concept?.brief||{}
  const layers=brief.layers||[]
  const components=brief.components||[]
  const byLayer=new Map(layers.map(layer=>[layer.name,[]]))
  for(const component of components){
    const bucket=byLayer.has(component.layer)?byLayer.get(component.layer):byLayer.get(layers[0]?.name)
    if(bucket)bucket.push(component)
  }
  const meta=[concept?.sourceFormat?String(concept.sourceFormat).toUpperCase():'',concept?.revision?'第 '+concept.revision+' 版':'',concept?.textLength!=null?concept.textLength+' 字':'',concept?.updatedAt?'更新 '+stamp(concept.updatedAt):''].filter(Boolean)
  const [view,setView]=useState('archify')
  const sections=[
    brief.summary&&conceptSection('结构摘要',h('p',null,brief.summary)),
    layers.length>0&&conceptSection('分层与组件',h('div',{className:'dd-logic-layers'},...layers.map(layer=>h('div',{key:layer.id,className:'dd-logic-layer'},
      h('div',{className:'dd-logic-layerHead'},h('b',null,layer.name),h('small',null,(byLayer.get(layer.name)||[]).length+' 个组件')),
      layer.purpose&&h('p',null,layer.purpose),
      h('div',{className:'dd-logic-components'},...(byLayer.get(layer.name)||[]).slice(0,16).map(component=>
        h('span',{key:component.name,className:'dd-logic-chip',title:[component.kind,component.role].filter(Boolean).join(' · ')||component.name},component.name))))))),
    components.length>0&&conceptSection('组件与依赖',...components.slice(0,48).map(component=>h('div',{key:component.name,className:'dd-concept-item'},
      h('b',null,component.name,h('span',{className:'dd-logic-kind'},component.kind||'component')),
      h('small',null,[component.layer,component.role].filter(Boolean).join(' · ')),
      (component.dependencies||[]).length>0&&h('small',{className:'dd-logic-deps'},'依赖：'+component.dependencies.join('、'))))),
    (brief.interfaces||[]).length>0&&conceptSection('接口',h('div',{className:'dd-concept-tags'},...brief.interfaces.map(name=>h('code',{key:name},name)))),
    (brief.stores||[]).length>0&&conceptSection('数据与存储',...brief.stores.map(entry=>h('div',{key:entry.name,className:'dd-concept-line'},entry.name))),
    (brief.flows||[]).length>0&&conceptSection('调用与数据流',...brief.flows.slice(0,48).map((flow,index)=>h('div',{key:index,className:'dd-logic-flow'},
      h('code',null,flow.from),h('span',null,'→'),h('code',null,flow.to),flow.label&&h('small',null,flow.label)))),
    (brief.warnings||[]).length>0&&conceptSection('解析提示',...brief.warnings.map((warning,index)=>hint(warning))),
  ]
  return box('dd-concept dd-logic',
    h('div',{className:'dd-concept-head'},h('b',null,concept?.title||brief.title||'逻辑结构设计'),h('span',{className:'dd-concept-meta'},meta.join(' · '))),
    box('dd-logic-stats',
      ...[
        [layers.length,'分层'],
        [components.length,'组件'],
        [(brief.interfaces||[]).length,'接口'],
        [(brief.flows||[]).length,'调用'],
      ].map(([value,label])=>h('div',{key:label,className:'dd-statChip'},h('b',null,value),h('span',null,label)))),
    concept?.sourcePath&&hint('来源：'+concept.sourcePath),
    concept?.sourceMissing&&hint('来源文件已移动或删除；下面是上次解析的结果。'),
    concept?.stale&&hint('来源文档已修改；点「刷新参考」重新解析。'),
    h('div',{className:'dd-logic-viewbar'},
      btn('解析视图',()=>setView('brief'),view==='brief'),
      btn('Archify 视图',()=>setView('archify'),view==='archify'),
      space(),hint('Archify 是正式视图；未安装 @tt-a1i/archify-dsh 时会给出安装提示，解析视图始终可用。')),
    view==='archify'
      ?h(ArchifyView,{ctx,kind:'logic',source:brief,title:concept?.title||brief.title||'逻辑结构图'})
      :h(Fragment,null,...sections),
    h('div',{className:'dd-concept-actions'},btn(textOpen?'收起原文':'查看解析原文',onText),hint('原文按纯文本显示，是上面分层与依赖的依据。')),
    textOpen&&box('dd-concept-text',textState?.error?h('p',{className:'cs-alert'},textState.error):textState?.text==null?hint('正在读取原文…'):h('pre',null,textState.text)),
    h('details',{className:'dd-concept-json'},h('summary',null,'查看解析数据（JSON）'),h('pre',null,JSON.stringify(brief,null,2))))
}const CONCEPT_KINDS=[
  {id:'concept',label:'概念设计文档',short:'概念',hint:'回答“这个角色/机制是什么”：设计理念、体系支柱、核心循环与词条。'},
  {id:'logic',label:'逻辑结构设计文档',short:'逻辑结构',hint:'回答“它在代码里分几层、有哪些组件与调用”：分层、组件、接口与数据流。'},
]
export function Concept({ctx,doc,notify}) {
  const [kind,setKind]=useState('concept')
  const [records,setRecords]=useState({concept:null,logic:null})
  const [path,setPath]=useState(''),[title,setTitle]=useState(''),[busy,lock]=useState(false),[picking,setPicking]=useState(false)
  const [textOpen,setTextOpen]=useState(false),[textState,setTextState]=useState(null)
  const current=CONCEPT_KINDS.find(entry=>entry.id===kind)||CONCEPT_KINDS[0]
  async function reload(target=kind){
    try{
      const payload=await ctx.api('concept',{projectRoot:ctx.state.root,kind:target})
      setRecords(previous=>({...previous,[target]:payload?.concept||null}))
    }catch(e){notify(e.message)}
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
    if(textState?.text!=null){setTextOpen(!textOpen);return}
    setTextOpen(true);setTextState({loading:true})
    try{
      const payload=await ctx.api('concept-text',{projectRoot:ctx.state.root,kind})
      setTextState({text:payload?.conceptText?.text||'',sourceFormat:payload?.conceptText?.sourceFormat})
    }catch(e){setTextState({error:e.message})}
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
  return el('panel',
    box('dd-concept-tabs',...CONCEPT_KINDS.map(entry=>btn(entry.label,()=>switchKind(entry.id),entry.id===kind,false,{key:entry.id,'aria-pressed':entry.id===kind}))),
    hint(current.hint),
    concept?(kind==='logic'?h(LogicBrief,{ctx,concept,textOpen,textState,onText:loadText}):h(ConceptBrief,{concept,textOpen,textState,onText:loadText})):
      hint('还没有'+current.label+'：可以从下面的外部文档引用，或在左侧设计文档点「设为'+current.short+'参考」。'),
    row(
      doc?.sourcePath&&btn('设为'+current.short+'参考',()=>call('save-concept',doc.sourcePath,doc.title,!!doc.external)),
      concept?.sourcePath&&btn('刷新参考',()=>call('save-concept',concept.sourcePath,concept.title,concept.external===true)),
      concept&&btn('清除参考',()=>call('clear-concept'))),
    h('h3',null,'引用外部'+current.label),
    hint('可以引用本机任意位置的 Markdown、纯文本、DOCX，或含代码/伪代码的文本文件（PDF 只登记为来源引用）。'+(kind==='logic'?'建议包含分层标题、组件列表、接口与箭头（A → B）或“A 调用 B”的写法。':'')),
    row(btn('选择文件或拖入',()=>setPicking(true),false,busy),
      h('input',{className:'ms2-input',value:title,placeholder:'标题（可选）',onChange:e=>setTitle(e.target.value)})),
    h('details',null,h('summary',null,'直接填写绝对路径'),
      row(h('input',{className:'ms2-input',value:path,placeholder:'例如 D:\\\\设计\\\\概要设计.docx',onChange:e=>setPath(e.target.value)}),
        btn(busy?'正在读取…':'引用',referenceExternal,busy||!path.trim(),true))),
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

function WritingBody({ctx,doc,preview,changed,update,area,positions}){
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
    input('自由书写设计，或从工具栏插入模板',doc.content,content=>update({content}),{rows:12,ref:area,className:'ed dd-text'+(changed?' changed':'')})
}

export function Editor({ctx,w,save,notify,setBatch,tools}){
  const [id,pick]=useState(ctx.focus?.id||ctx.view?.id||''),[preview,toggle]=useState(false),[wide,expand]=useState(false),[concept,show]=useState(false)
  const [busy,lock]=useState(false),[remove,confirm]=useState(false),[externalOpen,openExternal]=useState(false),[mechanismOpen,openMechanism]=useState(false)
  const ref=useRef(null)
  const positions=useRef(ctx.view?.positions||new Map()).current
  const doc=w.docs.find(d=>d.id===id)||w.docs[0]
  useEffect(()=>{if(ctx.view)Object.assign(ctx.view,{id,positions})},[id])
  const [excluded,exclude]=useState([])
  const docs=extractable(w).filter(d=>!excluded.includes(d.id))
  const active=currentDesign(w).items
  const entries=active.filter(i=>i.docId===doc?.id)
  const activeIds=new Set(extractable(w).map(d=>d.id))
  const inactive=w.items.filter(i=>!activeIds.has(i.docId))
  const pending=activeIds.has(doc?.id)?w.items.filter(i=>i.docId===doc.id&&!active.includes(i)):[]
  const [panel,view]=useState('正文')
  function locate(i){
    const range=i&&doc&&sourceRange(doc,i)
    if(!range){notify('原文已变更或摘录重复，无法唯一定位，请重新提取。');return}
    view('正文')
    jump(range.start,range.end)
  }
  useEffect(()=>{
    const target=ctx.focus?.id
    if(!target)return
    const wanted=w.docs.find(d=>d.id===target)
    if(!wanted){notify('原文已失效，无法定位。');return}
    pick(target)
    if(ctx.focus?.section){
      const range=sourceRange(wanted,active.find(i=>i.docId===target&&i.id===ctx.focus.section)||{})
      if(range){view('正文');jump(range.start,range.end)}
      else notify('原文已变更或摘录重复，无法唯一定位，请重新提取。')
    }
  },[ctx.focus?.id,ctx.focus?.section])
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
    lock(true)
    try{
      const result=await ctx.api('read-external-doc',{path:doc.sourcePath})
      if(result.unsupported)update({format:result.format,size:result.size,referenceOnly:true})
      else update({content:result.text,format:result.format,size:result.size,referenceOnly:false})
      notify(result.unsupported?'已刷新引用信息；该格式只登记为来源引用。':'已从源文件刷新正文。')
    }catch(e){notify(e.message)}finally{lock(false)}
  }
  function jump(start,end){
    toggle(false)
    requestAnimationFrame(()=>{
      const area=ref.current
      if(!area)return
      if(area.tagName==='TEXTAREA')reveal(area,start,end)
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
  async function parse(){
    lock(true)
    try{
      const items=[]
      for(const d of docs){
        const r=await ctx.api('parse-design',{projectRoot:ctx.state.root,text:d.content})
        items.push(...fromRules(d,r.candidates||[]))
      }
      setBatch({id:uid(),items,designDigest:await designDigest(w)})
    }catch(e){notify(e.message)}finally{lock(false)}
  }
  return h(Fragment,null,
    box('tabs3',tab('设计文档',()=>show(false),!concept),tab('概念与逻辑结构',()=>show(true),concept),space(),tools,!concept&&btn('新建文档',()=>add('设计'),true),!concept&&btn('引用外部文档',()=>openExternal(true))),
    !concept&&el('switch',...['目录','正文','识别'].map(t=>btn(t,()=>{view(t);expand(false)},panel===t,false,{key:t}))),
    concept?h(Concept,{ctx,doc,notify}):box('dl dd-docs mode-'+panel+(wide?' wide':''),
      box('lst dd-panel list',box('lh',h('b',null,'文档目录')),
        ...categories.map(c=>{const list=w.docs.filter(d=>d.category===c);return h(Fragment,{key:c},
          box('fold',c+' · '+(c==='设计'?list.length:'不提取')),
          ...list.map(d=>h('div',{key:d.id,className:'di'+(c==='设计'?'':' x')+(doc===d?' on':''),...clickable(()=>choose(d.id))},
            c==='设计'&&h('input',{type:'checkbox','aria-label':'提取 '+d.title,checked:!excluded.includes(d.id),onClick:e=>e.stopPropagation(),onChange:e=>exclude(e.target.checked?excluded.filter(x=>x!==d.id):[...excluded,d.id])}),
            d.title,c!=='设计'&&h('small',null,c))))}),
        inactive.length>0&&h('details',null,h('summary',null,'失效来源 · '+inactive.length),...inactive.map(i=>h('section',{key:i.id},h('strong',null,i.name),hint(sourceStatus(w,i)),...(i.files||[]).map(path=>btn(path,()=>ctx.navigate('code',{file:path}),false,!ctx.state.designFiles?.some(f=>f.path===path),{key:path}))))),
        box('bar2',!docs.length&&hint(extractable(w).length?'请勾选要提取的设计文档。':'请先在设计分类下写入正文，才能提取条目。'),btn('AI 提取',()=>designRequest(ctx,w,'提取设计，返回 items 数组，每项含 id、docId、line、name、kind、excerpt、status。名称须能在原文摘录中定位，简称须提供原文中的确切别名 aliases，禁止借用其他条目的摘录。机制注明 subtype，生成牌 generated=true，预设候选使用 candidate 字段，注明 files、mechanisms、rules。kind 可取 '+Object.keys(names).join('、'),docs.map(({id,title,content})=>({id,title,content}))),true,!docs.length||busy),btn('规则解析',parse,false,!docs.length||busy),btn('机制解析',()=>openMechanism(true),false,!docs.length||busy))),
      !doc?box('pv dd-panel paper dd-blank',h('h3',null,'在这里写设计'),hint('新建文档后可以自由书写，也可以在同一篇里插入多种模板。')):
      box('pv dd-panel paper',box('edh',input('文档标题',doc.title,title=>update({title}),{className:'ttl dd-title'}),
        select('分类',doc.category,categories,category=>update({category})),select('状态',doc.status,['草稿','定稿'],status=>update({status})),space(),doc.updatedAt&&hint(stamp(doc.updatedAt)+' 修改'),btn(preview?'编辑':'预览',()=>toggle(!preview))),
        preview&&wide&&btn('⇔ 展开识别栏',()=>expand(false)),
        !preview&&box('tbar',...[['标题','## '],['加粗','**','**'],['列表','- '],['// 注释','// ']].map(([label,a,b])=>tab(label,()=>insert(a,b))),space(),
          h('select',{'aria-label':'插入模板',value:'',onChange:e=>addBlock(e.target.value)},
            h('option',{value:'',disabled:true},'＋ 插入模板'),
            ...[['规则解析 / AI 提取',ruleTemplates],['仅 AI 提取',aiTemplates]].map(([label,kinds])=>h('optgroup',{key:label,label},kinds.map(k=>h('option',{key:k,value:k},k))))),tab(wide?'⇔ 展开识别栏':'⇔ 收起识别栏',()=>expand(!wide))),
        h(WritingBody,{key:doc.id+':'+preview,ctx,doc,preview,changed,update,area:ref,positions}),
        box('edf',hint(doc.content.length+' 字'),doc.sourcePath&&hint('外部引用：'+doc.sourcePath),doc.referenceOnly&&hint('仅来源引用，不参与提取'),doc.external&&btn('刷新引用',refreshReference,false,busy),space(),hint(doc.category==='设计'?'在 ### 后填写名称，空白字段可删':'此分类不参与提取'),btn('复制文档',()=>add(doc.category,true)),btn(remove?'确认删除':'删除',()=>{if(!remove)return confirm(true);save({...w,docs:w.docs.filter(d=>d!==doc)});choose('')}),remove&&btn('取消',()=>confirm(false)))),
      box('ol dd-panel outline',box('lh',h('b',null,'AI 识别'),space(),w.extractedAt&&hint('上次提取 '+stamp(w.extractedAt))),
        !wide&&h(Fragment,null,!entries.length&&!pending.length&&hint('尚无识别条目'),
          sourceWarnings(w,pending,()=>{view('正文');toggle(false);notify('已打开来源文档，摘录无法唯一定位，请核对原文。')}),
          changed&&box('stale','本文档在提取后改过，重新提取后才会更新。',btn('定位修改 · 第 '+changed.line+' 行',()=>jump(changed.start,changed.end))),
          ...entries.map(i=>h('div',{className:'oi',key:i.id,...clickable(()=>locate(i))},i.name,h('small',{className:'sp2 '+(canImport(i)?'gen':'man')},names[i.kind]))),
          entries.length>0&&hint('点击条目跳到正文对应段落。')))),externalOpen&&h(ExternalDocDialog,{ctx,onCreate:addExternal,onClose:()=>openExternal(false)}),mechanismOpen&&h(MechanismDialog,{ctx,docs,items:w.items,onSave:next=>save({...w,items:next.items}),onClose:()=>openMechanism(false),notify}))
}

export function DesignPage(ctx){
  return h(DesignSession,{key:ctx.state.root,ctx})
}
function DesignSession({ctx}){
  const root=ctx.state.root
  const [w,set]=useState(null),[message,notify]=useState(''),[status,mark]=useState(''),[batch,setBatch]=useState(null),[result,offer]=useState(null)
  const pending=useRef(null),alive=useRef(true),revision=useRef(0)
  const [history,setHistory]=useState([])
  const inFlight=useRef(null),generation=useRef(0)
  const props={ctx,w,save,notify,setBatch,result,offer,history,refreshAI:()=>refresh(true)}
  const current=()=>alive.current&&ctx.isCurrentProject?.()!==false
  function publish(state,label){
    if(!current())return
    mark(label)
    ctx.publishSave?.('design',state)
  }
  useEffect(()=>ctx.beforeProjectChange?.('design',async()=>{
    while(pending.current){
      const active=inFlight.current
      await active
      if(pending.current&&active===inFlight.current)throw Error('设计文档保存失败，请重试保存。')
    }
  }),[root])
  function save(value){
    if(!current())return Promise.resolve()
    if(status==='保存失败')notify('')
    set(value)
    publish('saving','正在保存…')
    const rev=++revision.current
    pending.current=value
    const promise=serialize(root,'workspace',()=>revision.current!==rev?undefined:ctx.api('project-design-save',{projectRoot:root,kind:'design',name:'workspace',value}))
    inFlight.current=promise
    promise.then(()=>{if(alive.current&&revision.current===rev){pending.current=null;publish('saved','已自动保存')}},e=>{
      if(alive.current&&revision.current===rev){publish('error','保存失败');notify(e.message)}

    })
    return promise
  }
  async function refresh(silent=false){
    const token=++generation.current
    try{
      const [value,archive]=await Promise.all(['ai-results','ai-history'].map(key=>record(ctx.api,root,key)))
      if(!current()||token!==generation.current)return
      const options=batches(value,archive)
      setHistory(options);offer(options[0]||null)
      if(!silent)notify(options.length?'':'还没有可用的 AI 结果。')
    }catch(e){if(current()&&token===generation.current)notify(e.message)}
  }
  useEffect(()=>{
    let live=true
    alive.current=true
    ctx.publishSave?.('design','idle')
    serialize(root,'workspace',()=>record(ctx.api,root,'workspace')).then(value=>{
      if(!live)return
      const initial=workspace(value,ctx.drafts.design)
      set(initial)
      if(!value&&initial.docs.length)save(initial)
    }).catch(e=>{if(live)notify(e.message)})
    refresh(true)
    return ()=>{live=false;alive.current=false}
  },[root])
  const editor=ctx.tab==='design',analysis=ctx.tab==='analysis',code=ctx.tab==='code'
  useEffect(()=>{setBatch(null);notify('')},[ctx.tab])
  const title={design:'设计文档',analysis:'AI 分析',code:'代码结构',ancients:'先古',monsters:'怪物',orbs:'充能球'}[ctx.tab]
  const subtitle=analysis?'在游戏里实测时遇到问题，在这里记下来，创作台把相关内容、代码和记录一起交给 AI 分析。':editor?'勾选设计文档后可提取条目。参考和废案不参与提取。':kindsText(ctx.tab)
  const tools=box('dd-tools',hint(status),status==='保存失败'&&btn('重试保存',()=>save(pending.current)),history.length>1&&select('AI 结果批次',result?.id||'',history.map(r=>r.id),id=>{offer(history.find(r=>r.id===id));setBatch(null)},(_,index)=>batchLabel(history[index],index)),btn('刷新 AI 结果',()=>refresh()))
  return h(ProtoPage,{page:editor||batch?'doc':code?'code':analysis?'ai':'list',wrap:!code||!!batch,className:'dd-page dd-work'},
    (!code||batch)&&(!editor||batch)&&h('section',{className:'hero studio-heading'},h('h2',null,batch?'设计文档':title),!batch&&h('p',null,subtitle),ctx.tab==='design'&&w&&box('studio-heroTags',h('span',null,w.docs.length+' 个文档'),h('span',null,'设计参考'))),
    (!code||batch)&&(!editor||batch)&&tools,
    message&&h('div',{role:'status',className:'dd-message'},message),
    !w?!message&&hint('正在读取工程记录…'):h(Fragment,null,
      !batch&&!analysis&&result?.items&&result.id!==w.lastBatch&&row(hint('收到 '+result.items.length+' 项 AI 识别或关联建议'),btn('复核结果',()=>setBatch(result),true)),
      batch?h(Review,{...props,batch,close:()=>setBatch(null)}):h(editor?Editor:analysis?Analysis:code?Code:Entities,{...props,tools,key:ctx.tab,w:analysis?currentDesign(w):w})))
}
function kindsText(tab){
  return {monsters:'分为两部分：适用于所有怪物的规则，和具体的怪物设计。',ancients:'游戏里的先古之民：出现条件、选项池、对话。',orbs:'被动、激发和数值。'}[tab]+'由手写代码实现，这里不提供预设表单。'
}



