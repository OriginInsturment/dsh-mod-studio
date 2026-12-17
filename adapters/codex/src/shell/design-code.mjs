import {jsonSlots} from './mapped-json.mjs'
import {WorkButton,contentText} from './work-button.mjs'
import {SourceBatch} from './source-batch.mjs'
import {ResourcePage} from './resource-page.mjs'
import {Members,matchingLine,SourceActions,RefactorHistory,RuleLinks} from './code-browser.mjs'
import {canCreateMechanism,implementationPaths,normalizeProjectPath as normalize,projectPathKey as canonical,implementationPathIndex,resolveImplementationPath} from '../../../../design.js'
import {TargetFields,proposedTarget} from './design-mechanism.mjs'
import {ImplementationAction} from './implementation.mjs'
import {EntryReport} from './entry-report.mjs'
import {Fragment,useState,useEffect,useRef,useLayoutEffect,useMemo} from 'react'
import {AncientsPage} from './ancients.mjs'
import {MonstersPage} from './monsters.mjs'
import {OrbsPage} from './orbs.mjs'
import {readEvidence} from './entity-evidence.mjs'
import {EntryActions,entryRef} from './entry-actions.mjs'
import {EntityEntry,entityEdits} from './entity-entry.mjs'
import {NetworkPage} from './design-network.mjs'
import {RuleWorkbench} from './rule-workbench.mjs'
import {currentDesign,entityRows,names,kinds} from './design-model.mjs'
import {renderCodeHtml} from './code-highlight.mjs'
import {h,el,box,space,tab,clickable,row,hint,btn,input,select,source,sourceWarnings,designRequest,compareSaved,filesOf,uid} from './design-ui.mjs'

function Links({ctx,w,save,entry}){
  const [path,set]=useState(''),[error,warn]=useState(''),[busy,lock]=useState(false)
  const [pending,ask]=useState(null),[expanded,expand]=useState(false)
  // Patch the newest workspace after the awaited read, not the click-time snapshot.
  const live=useRef(w)
  live.current=w
  const files=entry.files||[],paths=implementationPathIndex(ctx.state.designFiles)
  const change=files=>save({...live.current,items:live.current.items.map(i=>i.id===entry.id?{...i,files}:i)})
  async function link({file,remove}){
    lock(true)
    try{
      if(!remove){
        file=resolveImplementationPath(paths,file)
        if(!file)throw Error('此路径不在当前工程可读目录中。')
        await ctx.api('project-file-read',{projectRoot:ctx.state.root,path:file})
      }
      if(ctx.isCurrentProject?.()===false)return
      const current=live.current.items.find(i=>i.id===entry.id&&i.docId===entry.docId&&i.kind===entry.kind)
      if(!current)throw Error('条目已变化，请重新核对。')
      const existing=current.files||[]
      if(!remove&&existing.some(f=>canonical(f)===canonical(file)))throw Error('此文件已关联。')
      await change(remove?existing.filter(f=>f!==file):[...new Set([...existing,file])])
      warn('');set('');ask(null)
    }catch(e){warn(e.message)}finally{lock(false)}
  }
  return h('details',{className:'dd-links',onToggle:e=>expand(e.currentTarget.open)},h('summary',null,'管理关联'),
    ...files.map(f=>h('div',{key:f},hint(f+(Array.isArray(ctx.state.designFiles)&&!resolveImplementationPath(paths,f)?' · 文件已失效':'')),btn('取消关联',()=>ask({file:f,remove:true}),false,busy))),
    row(input('工程内相对路径',path,set,{list:'dd-files'}),btn('关联',()=>ask({file:path.trim()}),false,busy||!path.trim())),
    pending&&h('div',{role:'alertdialog'},hint(entry.name+' · '+pending.file+'。仅改关联记录，不修改或删除文件。'),
      row(btn('取消',()=>ask(null),false,busy),btn(pending.remove?'确认解除关联':'确认关联',()=>link(pending),false,busy))),
    expanded&&h('datalist',{id:'dd-files'},...filesOf(ctx,w).map(f=>h('option',{key:f,value:f}))),error&&hint(error))
}

function DirectoryStatus({ctx}){
  if(ctx.state.designFiles===null)return row(hint('文件列表读取失败'),btn('重试',ctx.retryDesignFiles))
  if(!Array.isArray(ctx.state.designFiles))return hint('正在读取文件列表…')
  return null
}
// A changed design is excluded from the verified-only list, but must retain an undo entry.
function ChangedDesigns({ctx,w,open}){
  const active=new Set(currentDesign(w).items.map(x=>x.id))
  const list=w.items.filter(i=>!active.has(i.id)&&(kinds[ctx.tab]||['mechanism']).includes(i.kind)&&w.docs.some(d=>d.id===i.docId&&d.category==='设计'))
  return list.map(i=>btn('待重新识别 · '+i.name+' · 查看或撤销',
    ()=>open({mode:'design',entry:entryRef(i.kind,i,null,i),design:i}),false,false,{key:i.id}))
}
const components={ancients:AncientsPage,monsters:MonstersPage,orbs:OrbsPage}
export function Entities({ctx,w,save}){
  const [editing,open]=useState(null)
  const [filter,setFilter]=useState(ctx.focus?.id?'全部':ctx.view?.filter||'全部'),[id,pick]=useState(ctx.focus?.id||ctx.view?.id||'')
  useEffect(()=>{if(ctx.view)Object.assign(ctx.view,{filter,id})},[filter,id])
  const [loaded,setLoaded]=useState(null)
  const allRows=entityRows(ctx.state,w,ctx.tab)
  const filters={'全部':allRows,'有代码':allRows.filter(i=>i.files.length),'只有设计':allRows.filter(i=>!i.files.length)}
  const known=Array.isArray(ctx.state.designFiles),rows=known?filters[filter]:allRows
  const chosen=rows.find(i=>i.id===id)||rows.find(i=>i.kind!=='monsterRule')||rows[0]||null
  const select=id=>{
    if(!rows.some(i=>i.id===id))setFilter('全部')
    pick(id)
  }
  useEffect(()=>{if(ctx.focus?.id)select(ctx.focus.id)},[ctx.focus?.id])
  const token=JSON.stringify([ctx.state.root,ctx.tab,chosen?.id,chosen?.files,chosen?.missing])
  useEffect(()=>{
    let live=true
    if(chosen&&known)readEvidence(ctx,{...chosen,files:[...chosen.files,...chosen.missing]}).then(value=>{
      if(live&&value)setLoaded({token,value,w,files:ctx.state.designFiles})
    })
    return ()=>{live=false}
  },[token,w,ctx.state.designFiles])
  const evidence=loaded?.token===token&&loaded.w===w&&loaded.files===ctx.state.designFiles?loaded.value:null
  const renderActions=()=>chosen&&h('section',{className:'ds dd-actions'},
    h(WorkButton,{ctx,category:'contents',title:'内容设计核对',note:'默认仅选当前条目。可勾选其他条目，不附带文件正文。',
      choices:()=>rows.map(x=>({name:x.name+' · '+(names[x.kind]||x.kind),selected:x===chosen,
        text:contentText(names[x.kind]||x.kind,x,x.design?'设计':'代码索引')}))}),
    chosen.support?.length>0&&hint('关联资料（未计为实现） · '+chosen.support.join('、')),
    h('h5',null,'已有代码'),
    ...chosen.files.map(file=>h('section',{key:file},hint(file),evidence?.missing.includes(file)?hint('文件已失效'):row(
      btn(ctx.editor?.label||'打开文件',()=>ctx.openFile(file)),btn('在代码结构中查看',()=>ctx.navigate('code',{file}))))),
    !chosen.files.length&&known&&hint('尚未关联代码文件。'),
    chosen.design&&h(Links,{key:chosen.id,ctx,w,save,entry:chosen.design}),
    chosen.design&&chosen.mechanisms?.length>0&&h('section',null,h('strong',null,'相关机制'),...chosen.mechanisms.map(id=>{
      const mechanism=currentDesign(w).items.find(i=>i.kind==='mechanism'&&i.id===id)
      return mechanism?btn(mechanism.name,()=>ctx.navigate('design',{id:mechanism.docId,section:mechanism.id}),false,false,{key:id}):h('small',{key:id},id+' · 未定位')
    })))
  if(editing)return h(EntityEntry,{ctx,...editing,close:()=>open(null)})
  const actions={chosen,evidence,allRows,open,renderSource:()=>chosen.design&&h('section',{className:'ds entity-section entity-source'},h('h5',null,'设计',space(),btn('在设计文档中打开',()=>ctx.navigate('design',{id:chosen.docId,section:chosen.id}))),
      box('quote',chosen.excerpt||'暂无原文摘录'),hint(source(w,chosen))),loading:!!chosen&&known&&!evidence,renderActions}
  return h(Fragment,null,h(DirectoryStatus,{ctx}),
    h(ChangedDesigns,{ctx,w,open}),
    sourceWarnings(w,w.items.filter(i=>kinds[ctx.tab].includes(i.kind)&&w.docs.some(d=>d.id===i.docId&&d.category==='设计'))),
    box('fl2',...Object.entries(filters).map(([label,entries])=>tab(label+' '+(known?entries.length:'—'),()=>setFilter(label),filter===label,!known&&label!=='全部'))),
    !rows.length&&known&&el('empty',hint('暂无符合条件的'+kinds[ctx.tab].map(k=>names[k]).join('或')+'。'),btn('前往设计文档',()=>ctx.navigate('design')),btn('浏览工程文件',()=>ctx.navigate('code'))),
    rows.length>0&&box('ml dd-entities',h(components[ctx.tab],{ctx,rows,select,actions})))
}

function Reader({ctx,path,children,line,file,wide,expand,actions,jump,strip}){
  const [search,find]=useState(''),[wrap,setWrap]=useState(()=>!file.large&&typeof window!=='undefined'&&window.innerWidth<1400),[progress,loading]=useState('')
  const [feedback,report]=useState(''),[seek,again]=useState(0)
  const query=useRef(null)

  function locate(){
    if(!search||error||text==='正在读取…')return
    const lines=text.split('\n'),target=search.toLowerCase()
    if(/^#\d+$/.test(search)){
      const n=Number(search.slice(1))
      if(n<1||n>lines.length)return report('行号超出范围 · 共 '+lines.length+' 行')
      report('第 '+n+' 行');again(x=>x+1);jump(n);return
    }
    for(let n=0;n<lines.length;n++){
      const i=(line+n)%lines.length
      if(lines[i].toLowerCase().includes(target)){again(x=>x+1);jump(i+1);report('第 '+(i+1)+' 行');return}
    }
    report('未找到匹配内容')
  }
  const [text,set]=useState('正在读取…'),[error,warn]=useState(''),[seq,retry]=useState(0)
  const pre=useRef(null)
  useEffect(()=>{
    const target=ctx.focus?.field
    if(!target||ctx.focus.file!==path||text==='正在读取…'||error)return
    let live=true
    const locateField=async()=>{
     const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))
     const actual=Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,'0')).join('')
     if(!live)return
     if(actual!==target.fingerprint)return report('代码内容已变化，请在字段映射中重新核对。')
     let at
     if(/\.json$/i.test(path)){
      const slot=jsonSlots(text).get(target.member)
      if(slot)at=text.slice(0,slot.start).split(/\r\n?|\n/).length
     }else{
      const members=file.declarations.filter(c=>c.className===target.className&&c.namespace===target.namespace).flatMap(c=>c.members||[])
       .filter(m=>['字段','属性'].includes(m.kind)&&m.name===target.member)
      if(members.length===1)at=members[0].line
     }
     if(!at)return report('未找到唯一字段，保留完整文件。')
     jump(at);report(target.member+' · 第 '+at+' 行')
    }
    locateField().catch(()=>{if(live)report('字段位置无法核对，请查看完整文件。')})
    return ()=>{live=false}
  },[text,path,error,ctx.focus?.field])
  useEffect(()=>{
    function keys(e){
      if(e.defaultPrevented||!pre.current?.getClientRects().length||!e.target.closest?.('.reader'))return
      if((e.ctrlKey||e.metaKey)&&!e.altKey&&e.key.toLowerCase()==='f'){
        e.preventDefault();query.current?.focus();query.current?.select()
      }
      if(e.key==='Escape'){
        if(e.target===query.current){find('');report('');pre.current.focus()}
        else if(wide)expand(false)
      }
    }
    document.addEventListener('keydown',keys)
    return ()=>document.removeEventListener('keydown',keys)
  },[wide])
  useLayoutEffect(()=>{
    const el=pre.current
    if(!ctx.view||!el||text==='正在读取…')return
    const offsets=ctx.view.fileOffsets??=new Map()
    const [top,left]=offsets.get(path)||[0,0]
    el.scrollTop=top;el.scrollLeft=left
    return ()=>offsets.set(path,[el.scrollTop,el.scrollLeft])
  },[text,path])
  useLayoutEffect(()=>{
    if(line&&pre.current&&text!=='正在读取…'){
      const target=pre.current.children[line-1]
      pre.current.querySelector('.studio-selected-line')?.classList.remove('studio-selected-line')
      target?.classList.add('studio-selected-line')
      if(target)pre.current.scrollTop+=target.getBoundingClientRect().top-pre.current.getBoundingClientRect().top-16
    }
  },[text,path,line,seek])
  useEffect(()=>{
    let live=true
    warn('');set('正在读取…')
    async function load(){
      const projectRoot=ctx.state.root
      loading('')
      if(!file.large)return (await ctx.api('project-file-read',{projectRoot,path})).text
      const chunks=[]
      let offset=0,token
      while(live){
        const part=await ctx.api('source-ops-part',{projectRoot,path,offset,token})
        if(!live||ctx.isCurrentProject?.()===false)return
        if(part.next===part.size){chunks.push(part.text);break}
        if(part.next<=offset)throw Error('分段读取未完成，请重试。')
        chunks.push(part.text);offset=part.next;token=part.token
        loading('正在分段读取 '+Math.floor(100*offset/part.size)+'% · 完成后可全文查找')
      }
      return chunks.join('')
    }
    load().then(result=>{if(live&&ctx.isCurrentProject?.()!==false){set(result);loading('')}},e=>{if(live)warn(e.message)})
    return ()=>{live=false}
  },[ctx.state.root,path,seq])
  // One pass over the whole file: ~1 MB markup is cheaper than tens of thousands
  // of React elements, and it keeps the scroll ref and line gutter unchanged.
  const html=useMemo(()=>text==='正在读取…'?null:renderCodeHtml(text,path),[text,path])
  return box('col viewer dd-panel reader',strip,box('vh',h('code',{title:path},path),h('span',{className:'reader-mode'},'只读'),space(),btn(ctx.editor?.label||'打开文件',()=>ctx.openFile(path),false,false)),
    row(btn(wide?'恢复分栏':'展开源码',()=>expand(!wide)),file.large?hint('超过 512 KiB · 分段只读'):btn('文件操作',()=>actions(file)),btn('换行',()=>setWrap(!wrap),wrap),
      input('查找或 #行号',search,v=>{find(v);report('')},{ref:query,type:'search',title:'Ctrl + F 查找，输入 # 和行号定位',disabled:!!error||text==='正在读取…',onKeyDown:e=>{if(e.key==='Enter')locate()}}),btn('定位',locate,false,!search||!!error||text==='正在读取…'),
      btn('复制全文',async()=>{try{await navigator.clipboard.writeText(text);report('已复制全文')}catch{report('剪贴板不可用，请选中源码复制')}},false,!!error||text==='正在读取…'),
      isCode(path)&&h(WorkButton,{ctx,category:'code',title:'源码审查',disabled:!!error||text==='正在读取…'||!text?.trim(),
        note:'使用已加载的源码并附上路径 '+path+'，不含暂存草稿。',path,text}),
      ctx.focus?.returnTo==='resourceTab'&&btn('返回素材资源',()=>ctx.navigate('code',{section:'resources'})),
      ctx.focus?.returnTo==='media'&&btn('返回素材资源',()=>ctx.back()),
      ctx.focus?.returnTo==='mechanisms'&&btn('返回机制管理',()=>ctx.navigate('mechanisms',{id:ctx.focus.returnId,restoreView:true,fieldId:ctx.focus.field?.fieldId}))),
    feedback&&h('div',{role:'status',className:'reader-feedback'},feedback),
    ctx.focus?.file===path&&ctx.focus.signature&&!matchingLine(file,ctx.focus.signature)&&hint('方法缺失或有多个匹配，请核对完整源码。'),
    !wide&&h(RuleLinks,{ctx,path}),
    !wide&&!error&&!file.large&&children,
    error?row(hint(error),btn('重试读取',()=>retry(seq+1))):
    h('pre',{tabIndex:0,'aria-label':'完整源码 '+path,className:wrap?'wrap-lines':'',ref:pre,dangerouslySetInnerHTML:{__html:html ?? (progress||'正在读取…')}}))
}

function Flow({ctx,w,save,result}){
  const flow=w.flow||{nodes:[],edges:[]}
  const [id,choose]=useState(null),[pos,move]=useState(null),[label,edit]=useState('')
  const [target,connect]=useState(''),[cancelled,cancel]=useState(null)
  // A newly offered batch is explicit intent to look at it again.
  useEffect(()=>{cancel(null)},[result])
  const chosen=flow.nodes.find(n=>n.id===id)
  const drag=useRef(null)
  const update=patch=>save({...w,flow:{...flow,...patch}})
  const nodes=flow.nodes.map(n=>pos?.id===n.id?{...n,...pos}:n)
  const index=new Map(nodes.map(n=>[n.id,n]))
  const width=Math.max(640,...nodes.map(n=>n.x+180)),height=Math.max(370,...nodes.map(n=>n.y+74))
  function location(e){
    const rect=e.currentTarget.ownerSVGElement.getBoundingClientRect()
    return {x:Math.max(0,e.clientX-rect.left-drag.current.x),y:Math.max(0,e.clientY-rect.top-drag.current.y)}
  }
  function add(){
    const node={id:uid(),label:'新节点',x:24+(nodes.length%3)*185,y:24+Math.floor(nodes.length/3)*85}
    update({nodes:[...flow.nodes,node]});choose(node.id);edit(node.label);connect('')
  }
  const linkable=flow.nodes.filter(n=>n.id!==id&&!flow.edges.some(e=>e.from===id&&e.to===n.id))
  const controls=row(btn('新建节点',add,true),hint('这是设计图，未从代码自动推导。拖动节点调整位置，点击节点查看代码。'),
    btn('交给 AI 重绘',()=>designRequest(ctx,w,'根据设计重绘 flow，包含 nodes 数组，每项 id、label、file、非负坐标 x 和 y，以及 edges 数组，每项 from 和 to 对应节点 id',{items:currentDesign(w).items,flow,files:filesOf(ctx,w)})))
  const preview=result?.flow&&result.id!==w.flowBatch&&result.id!==cancelled&&h('details',null,h('summary',null,'预览 AI 流程图 · '+result.flow.nodes.length+' 个节点'),h('pre',null,JSON.stringify(result.flow,null,2)),btn('取消预览',()=>cancel(result.id)),btn('用此图替换当前流程图',async()=>{try{await compareSaved(ctx,w,result);await save({...w,flow:result.flow,flowBatch:result.id})}catch(e){ctx.setError(e.message)}}))
  return h(Fragment,null,box('canvas',preview,
    !nodes.length?hint('还没有流程图。可以新建节点或请 AI 根据设计绘制。'):
    el('graph',h('svg',{width,height,role:'group','aria-label':'设计流程图'},
      h('defs',null,h('marker',{id:'dd-end',markerWidth:8,markerHeight:8,refX:7,refY:3,orient:'auto'},h('path',{d:'M0,0 L7,3 L0,6 Z',fill:'currentColor'}))),
      ...flow.edges.map((edge,i)=>{
        const a=index.get(edge.from),b=index.get(edge.to)
        const x=b.x-a.x,y=b.y-a.y,f=1/Math.max(Math.abs(x)/79,Math.abs(y)/27,1)
        return h('line',{key:i,x1:a.x+76,y1:a.y+24,x2:b.x+76-x*f,y2:b.y+24-y*f,stroke:'currentColor',markerEnd:'url(#dd-end)'})
      }),
      ...nodes.map(n=>h('g',{key:n.id,transform:'translate('+n.x+' '+n.y+')',className:n.id===id?'selected':'',
        onPointerDown:e=>{e.currentTarget.setPointerCapture(e.pointerId);const r=e.currentTarget.ownerSVGElement.getBoundingClientRect();drag.current={x:e.clientX-r.left-n.x,y:e.clientY-r.top-n.y};choose(n.id);edit(n.label);connect('')},
        onPointerMove:e=>{if(drag.current&&e.currentTarget.hasPointerCapture(e.pointerId))move({id:n.id,...location(e)})},
        onPointerCancel:()=>{drag.current=null;move(null)},
        onPointerUp:e=>{if(!drag.current)return;const p=location(e);drag.current=null;move(null);update({nodes:flow.nodes.map(a=>a.id===n.id?{...a,...p}:a)})}},
        h('title',null,n.label),h('rect',{width:152,height:48,rx:10}),h('text',{x:76,y:29,textAnchor:'middle'},n.label.slice(0,10))))))),
    box('side',h('h3',null,'逻辑与数据流'),box('kv',h('span',null,'节点'),h('span',null,nodes.length)),box('kv',h('span',null,'涉及文件'),h('span',null,new Set(nodes.map(n=>n.file).filter(Boolean)).size)),controls,
    chosen&&h('section',null,row(input('节点文字',label,edit),btn('保存文字',()=>update({nodes:flow.nodes.map(n=>n===chosen?{...n,label}:n)}),false,!label.trim()),
      select('关联节点文件',chosen.file||'',['',...filesOf(ctx)],file=>{update({nodes:flow.nodes.map(n=>n===chosen?{...n,file}:n)})}),
      h('select',{'aria-label':'连到节点',value:target,onChange:e=>connect(e.target.value)},h('option',{value:''},'选择目标'),...linkable.map(n=>h('option',{key:n.id,value:n.id},n.label))),
      btn('添加连线',()=>{update({edges:[...flow.edges,{from:id,to:target}]});connect('')},false,!linkable.some(n=>n.id===target)),
      btn('删除节点',()=>{choose(null);update({nodes:flow.nodes.filter(n=>n!==chosen),edges:flow.edges.filter(e=>e.from!==id&&e.to!==id)})})),
      ...flow.edges.filter(e=>e.from===id||e.to===id).map(edge=>row(hint(index.get(edge.from).label+' → '+index.get(edge.to).label),btn('删除连线',()=>update({edges:flow.edges.filter(e=>e!==edge)}))))),
    chosen?.file&&btn('在代码结构中查看',()=>ctx.navigate('code',{file:chosen.file}))))
}


const isCode=path=>/\.(?:cs|gd)$/i.test(path)
const subtype=item=>item.subtype||''
const titleOf=item=>names[item.kind]||item.kind
const uiName=/UI\b|交互|界面|面板|显示栏|(?:Panel|Window|Widget|View|Bar)\b/i
const codeKinds={card:'卡牌',character:'角色',relic:'遗物',power:'状态',event:'事件',enchantment:'附魔',potion:'药水',manager:'公共代码',keyword:'词条',dynamicVar:'变量'}
const tagsOf=item=>[titleOf(item),subtype(item),uiName.test(item.name+' '+subtype(item))?'UI':''].filter(Boolean)
const haystack=(...parts)=>parts.flat().filter(Boolean).join(' ').toLowerCase()
const spaceName=d=>d.namespace||'全局命名空间'
const unique=rows=>[...new Set(rows)]

export function structureRows(state,items){
  const index=new Map(),classes=new Map(),pending=[],broken=[]
  const real=implementationPathIndex(state.designFiles)
  for(const file of state.designFiles||[]){
    const path=normalize(file.path),key=canonical(path)
    if(index.has(key)||!real.get(key))continue
    const folder=path.split('/').slice(0,-1).join('/')
    const declarations=file.declarations||[]
    const spaces=!/\.cs$/i.test(path)?[]:file.parseFailed||!file.declarations?['解析失败']:
      declarations.length?unique(declarations.map(spaceName)):['无类型声明']
    const row={...file,path,folder,key,declarations,spaces,entries:[],tags:new Set(),origin:file.origin||'手写'}
    index.set(key,row)
    for(const d of declarations){
      const type=d.className.toLowerCase()
      if(!classes.has(type))classes.set(type,new Set())
      classes.get(type).add(path)
    }
  }
  for(const item of items){
    const targets=implementationPaths(item).map(path=>index.get(canonical(path)))
    const paths=targets.filter(Boolean).map(f=>f.path)
    for(const f of new Set(targets.filter(Boolean)))f.entries.push(item)
    if(targets.length&&!targets.includes(undefined))continue
    const name=item.className||item.candidate?.preset?.className||proposedTarget(state,item).className
    const candidates=[...(classes.get(name.toLowerCase())||[])]
    const tags=new Set([...tagsOf(item),'待确认'])
    const search=haystack(item.name,item.excerpt,name,item.files,candidates)
    const row={key:'design:'+item.id,item,paths,candidates,search,tags}
    ;(targets.length?broken:pending).push(row)
  }
  for(const code of state.scan?.items||[]){
    const file=code.file&&index.get(canonical(code.file))
    if(!file)continue
    if(code.isGenerated&&file.origin==='手写'&&!file.declarations.length)file.origin='生成'
    if(codeKinds[code.kind])file.tags.add(codeKinds[code.kind])
  }
  for(const file of index.values()){
    const {path,spaces,declarations,entries,tags}=file
    for(const entry of entries)for(const tag of tagsOf(entry))tags.add(tag)
    if(names[file.kind])tags.add(names[file.kind])
    if(!isCode(path))tags.add('资源与配置')
    if(uiName.test([path,...spaces,...declarations.map(d=>d.className)].join(' ')))tags.add('UI')
    if(!entries.length&&/(?:^|[/.])Mechanisms?(?:[/.]|$)/i.test(path))tags.add('机制')
    if(!tags.size)tags.add('未归类')
    if(!entries.length||file.parseFailed)tags.add('待确认')
    tags.add(file.origin==='旧版生成'?'生成':file.origin)
    file.search=haystack(path,spaces,declarations.flatMap(d=>[d.className,...(d.members||[]).map(m=>m.signature)]),entries.map(i=>i.name))
  }
  return {files:[...index.values()],pending,broken}
}

function FileActions({ctx,file,jump,line,hasLinked=false}){
  const [report,open]=useState(false)
  const match=file.declarations.findIndex(d=>d.line===line)
  const position=match<0?'':String(match)
  const choose=value=>jump(file.declarations[value]?.line||0)
  const declarations=file.declarations
  const active=declarations.length===1?declarations[0]:declarations[position]
  const source={kind:'file',file:file.path,name:file.path.split('/').pop()}
  return h(Fragment,null,
    row(declarations.length>1&&select('定位类型',position,['',...declarations.map((d,i)=>String(i))],choose,
      i=>i===''?'选择类型':spaceName(declarations[i])+' · '+declarations[i].className+' · 第 '+declarations[i].line+' 行'),
      active&&hint(active.className+' · '+spaceName(active)+(active.partial?' · partial':'')),
      file.parseFailed&&hint('解析失败，无法定位类型。'),
      declarations.length>1&&hint('多类型文件可定位声明。AI 写入仅支持唯一顶层类。'),
      !hasLinked&&btn('AI 解析',()=>open(true),false,!isCode(file.path),{title:isCode(file.path)?'核对分析范围':'仅支持可读的源码文件'}),
      !hasLinked&&h(ImplementationAction,{ctx,target:{mode:'source',file:file.path},disabled:file.parseFailed||declarations.length!==1})),
    report&&h(EntryReport,{ctx,entry:source,close:()=>open(false)}))
}

function DesignDetails({ctx,w,save,item,invalid,candidates=[],open,rules,onFile}){
  const [changes,edit]=useState({}),[preview,setPreview]=useState(null)
  const target=proposedTarget(ctx.state,item,changes)
  const version=JSON.stringify([ctx.state.root,target,item.id,item.excerpt])
  const shown=preview?.version===version?preview:null
  async function previewSkeleton(){
    setPreview({version,busy:true})
    try{
      const plan=await ctx.api('mechanism-plan',{...target,projectRoot:ctx.state.root,mechanism:{id:item.id,docId:item.docId,name:item.name,excerpt:item.excerpt}})
      if(ctx.isCurrentProject?.()!==false)setPreview({version,plan})
    }catch(error){setPreview({version,error:error.message})}
  }
  const index=implementationPathIndex(ctx.state.designFiles)
  const paths=unique(implementationPaths(item).map(f=>resolveImplementationPath(index,f)).filter(Boolean))
  const entry=entryRef(item.kind,item,null,item,paths)
  const creation=canCreateMechanism(item)&&!invalid
  entry.missing=!!invalid
  entry.disableCreation=!creation
  if(creation)entry.mechanismTarget={className:target.className,...changes}
  return h('section',{className:'entry-mechanism structure-entry'},
    h('strong',null,item.name),hint(source(w,item)),
    invalid&&hint('关联失效，请先在管理关联中核对并修复。'),
    item.kind==='mechanism'&&h(EntryActions,{ctx,...entityEdits(open,entry,item),loading:!!invalid}),
    row(btn('查看设计',()=>ctx.navigate('design',{id:item.docId,section:item.id})),
      rules&&btn('核对规则',()=>rules(item.id))),
    h(Links,{ctx,w,save,entry:item}),
    creation&&h(Fragment,null,
      h(TargetFields,{state:ctx.state,item,changes,edit:delta=>{setPreview(null);edit({...changes,...delta})}}),
      btn('预览骨架',previewSkeleton,false,!!shown?.busy||!target.className||!target.namespace),
      shown?.error&&hint(shown.error),
      shown?.plan&&h('section',null,hint('本地预览，未写入。'),...(shown.plan.warnings||[]).map(text=>hint(text)),h('pre',null,shown.plan.content))),
    candidates.length>0&&hint('同名候选，请核实后手动关联。'),
    ...candidates.map(path=>btn(path,()=>onFile(path),false,false,{key:path})),
    !paths.length&&hint('没有可读的主实现，打开和 AI 解析不可用。'),
    h('p',null,item.excerpt))
}

function FolderTree({files,group,pick,search,dirs=[],newFolder,tools}){
  const root={name:'工程根目录',path:'',children:new Map(),spaces:new Set(),count:0}
  for(const f of files){
    let node=root
    node.count++
    for(const name of f.folder.split('/').filter(Boolean)){
      if(!node.children.has(name))node.children.set(name,{name,path:[node.path,name].filter(Boolean).join('/'),children:new Map(),spaces:new Set(),count:0})
      node=node.children.get(name)
      node.count++
    }
    for(const ns of f.spaces)node.spaces.add(ns)
  }
  for(const dir of dirs){
    let node=root
    for(const name of dir.split('/')){
      if(!node.children.has(name))node.children.set(name,{name,path:[node.path,name].filter(Boolean).join('/'),children:new Map(),spaces:new Set(),count:0})
      node=node.children.get(name)
    }
  }
  const nodeView=node=>{
    const key='dir:'+node.path
    const caption=btn(node.name+' · '+node.count,()=>pick(key),group===key,false,{onContextMenu:e=>{if(dirs.includes(node.path)){e.preventDefault();tools(node.path)}}})
    return h('details',{key,open:!!search||node===root||node.path==='Scripts'||group.includes(node.path+'/')||group===key||group.startsWith(key+'|')},
      h('summary',null,caption),
      ...[...node.spaces].sort().map(ns=>btn(ns,()=>pick(key+'|'+ns),group===key+'|'+ns,false,{key:ns})),
      ...[...node.children.values()].map(nodeView))
  }
  return box('folder-tree',nodeView(root))
}

export function Code({ctx,w,save,result,tools,history,refreshAI,notify,workspaceRevision}){
  const [folders,updateFolders]=useState(null),[parent,targetFolder]=useState(null),[sub,rename]=useState(''),[problem,issue]=useState(''),[adding,lock]=useState(false)
  const folderApi=(op,data={})=>ctx.api('b2-'+op,{projectRoot:ctx.state.root,...data})
  useEffect(()=>{let live=true;folderApi('folders').then(r=>{if(live)updateFolders(r)},()=>{});return()=>{live=false}},[ctx.state.root,ctx.state.scan?.scannedAt])
  const newFolder=path=>{targetFolder(path);rename(path?'':'Scripts');issue('')}
  const addFolder=async()=>{
    lock(true)
    try{
      const result=await folderApi('new-folder',{name:sub,parent,revision:folders.revision,confirm:true})
      updateFolders(result);targetFolder(null);chooseGroup('dir:'+[parent,sub].filter(Boolean).join('/'))
    }catch(e){issue(e.message)}finally{lock(false)}
  }
  const [editing,open]=useState(null)
  const review=ctx.ruleReview??ctx.desktopAI
  const [network,setNetwork]=useState(()=>ctx.focus?.file?'':review&&ctx.focus?.section==='rules'?'rules':ctx.view?.network||'')
  const [flow,toggle]=useState(!ctx.focus?.file&&!!ctx.view?.flow),[legacy,scan]=useState(false)
  const [group,pick]=useState(ctx.focus?.file?'all':ctx.view?.group||'all')
  const [query,search]=useState(ctx.focus?.file?'':ctx.view?.query||''),[filter,tag]=useState(ctx.focus?.file?'全部':ctx.view?.filter||'全部')
  const [needle,find]=useState(''),[limit,more]=useState(ctx.view?.limit||80)
  const [path,show]=useState(ctx.focus?.file||ctx.view?.path||''),[line,jump]=useState(0)
  const [panel,view]=useState(ctx.focus?.file?'正文':'文件')
  const [collapsed,collapse]=useState(ctx.view?.collapsed??(typeof window!=='undefined'&&window.innerWidth<1380))
  const selection=useRef(ctx.view?.fileSelections||new Map()).current
  const scroll=useRef(ctx.view?.listOffsets||new Map()).current
  const [wide,expand]=useState(false),[actions,operate]=useState(null),[namespace,byNamespace]=useState(false)
  const grid=useRef(null)
  const {files,pending,broken}=useMemo(()=>structureRows(ctx.state,currentDesign(w).items),[w,ctx.state.designFiles,ctx.state.scan])
  const known=Array.isArray(ctx.state.designFiles)
  const active=group==='pending'||group==='broken'||group.startsWith('doc:')
  const matches=row=>(filter==='全部'||row.tags.has(filter))&&row.search.includes(query.trim().toLowerCase())
  const filtered=files.filter(matches),todo=pending.filter(matches),lost=broken.filter(matches)
  const [base,ns]=group.slice(4).split('|')
  const inGroup=f=>group==='all'||(group.startsWith('ns:')&&f.spaces.includes(group.slice(3)))||group==='resources'&&!isCode(f.path)||group.startsWith('dir:')&&(
    ns?f.folder===base&&f.spaces.includes(ns):!base||f.folder===base||f.folder.startsWith(base+'/'))
  const designs=group==='broken'?lost:todo.filter(d=>group==='pending'||'doc:'+d.item.docId===group)
  const rows=(active?designs:filtered.filter(inGroup)).filter(f=>f.search.includes(needle.trim().toLowerCase()))
  if(active)rows.sort((a,b)=>w.docs.findIndex(d=>d.id===a.item.docId)-w.docs.findIndex(d=>d.id===b.item.docId)||
    titleOf(a.item).localeCompare(titleOf(b.item),'zh')||(a.item.line||0)-(b.item.line||0))
  const invalid=known&&path&&!active&&!files.some(f=>f.path===path)
  const current=invalid?null:rows.find(f=>(f.path||f.key)===path)||rows[0]
  const [dialog,manage]=useState(null),[tabs,tabset]=useState(ctx.view?.readerTabs||[])
  const visibleTabs=tabs.filter(p=>files.some(f=>f.path===p))
  useEffect(()=>{
    if(current?.path&&!tabs.includes(current.path))tabset(xs=>[...new Set([...xs,current.path])])
  },[current?.path])
  useEffect(()=>{if(ctx.view)ctx.view.readerTabs=tabs},[tabs])
  const visibleCount=Math.max(limit,rows.indexOf(current)+1)
  const chooseGroup=(key,nextPanel='文件')=>{pick(key);show(selection.get(key)||'');find('');jump(0);more(80);view(nextPanel)}
  const choose=(path,line=0)=>{show(path);selection.set(group,path);jump(line);view('正文')}
  const onFile=path=>{pick('all');show(path);tag('全部');search('');find('');jump(0);view('正文');toggle(false);scan(false);setNetwork('')}
  useEffect(()=>{
    if(ctx.focus?.section==='resources'){setNetwork('resources');return}
    if(ctx.focus?.file){
      onFile(ctx.focus.file)
      if(Number.isSafeInteger(ctx.focus.line)&&ctx.focus.line>0)jump(ctx.focus.line)
      if(ctx.focus.signature)jump(matchingLine(files.find(f=>f.path===ctx.focus.file),ctx.focus.signature))
    }
  },[ctx.focus?.file,ctx.focus?.signature,ctx.focus?.section,ctx.focus?.line,known])
  useEffect(()=>{if(ctx.view)Object.assign(ctx.view,{group,query,filter,path,limit,flow,collapsed,network,fileSelections:selection,listOffsets:scroll})},[group,query,filter,path,limit,flow,collapsed,network])
  useLayoutEffect(()=>{
    const list=grid.current?.querySelector('.files'),left=grid.current?.querySelector('.mechanisms')
    if(!list||!left)return
    left.scrollTop=scroll.get('mechanisms')||0
    list.scrollTop=scroll.get(group)||0
    const target=list.querySelector('.file.on')
    if(target&&ctx.focus?.file===current?.path){
      const delta=target.getBoundingClientRect().top-list.getBoundingClientRect().top
      if(delta<0||delta+target.offsetHeight>list.clientHeight)list.scrollTop+=delta-list.clientHeight/2
    }
    return ()=>{
      if(list.offsetParent!==null)scroll.set(group,list.scrollTop)
      if(!collapsed&&left.offsetParent!==null)scroll.set('mechanisms',left.scrollTop)
    }
  },[group,flow,legacy,collapsed,known,panel,ctx.focus?.file,editing,network])
  const TABS=[{id:'code',label:'工程结构'},{id:'resources',label:'资源'},...(review?[{id:'rules',label:'机制复核'}]:[]),{id:'dataflow',label:'数据流网络'},{id:'hierarchy',label:'结构分层网络'},{id:'flow',label:'流程图'},...(ctx.legacy?[{id:'legacy',label:'扫描列表'}]:[])]
  const activeTab=network||(legacy?'legacy':flow?'flow':'code')
  const chooseTab=target=>{
    expand(false)
    setNetwork(['rules','resources','dataflow','hierarchy'].includes(target)?target:'')
    toggle(target==='flow');scan(target==='legacy')
    if(target==='code'&&panel!=='正文')view('文件')
  }
  const tabBar=box('bar',h('h2',null,'代码结构'),box('tabs',...TABS.map(entry=>tab(entry.label,()=>chooseTab(entry.id),activeTab===entry.id))),space(),tools)
  if(editing)return h(EntityEntry,{ctx,...editing,close:()=>open(null)})
  if(network==='resources')return h(Fragment,null,tabBar,h(ResourcePage,{ctx}))
  if(review&&network==='rules')return h(Fragment,null,tabBar,h(RuleWorkbench,{key:workspaceRevision,ctx,w,workspaceRevision}))
  if(network)return h(Fragment,null,tabBar,h(DirectoryStatus,{ctx}),h(NetworkPage,{ctx,w,kind:network,history:history||[],refreshAI,notify}))
  const rules=review?id=>{if(ctx.view)ctx.view.ruleItem=id;chooseTab('rules')}:null
  const details=item=>h(DesignDetails,{key:item.id,ctx,w,save,item,open,rules,onFile,
    invalid:broken.some(d=>d.item.id===item.id),candidates:current.candidates})
  const common=['全部','UI','机制']
  const others=unique(['卡牌','词条','器具','公共代码','资源与配置','未归类','生成','手写','AI 确认','待确认',...files.flatMap(f=>[...f.tags]),...pending.flatMap(f=>[...f.tags])]).filter(t=>!common.includes(t))
  const changeFilter=t=>{tag(t);chooseGroup(active?group:'all','机制')}
  const side=h('div',{className:'col dd-panel mechanisms',onScroll:e=>scroll.set('mechanisms',e.currentTarget.scrollTop)},
    box('ch','工程目录与命名空间',space(),btn('收起',()=>{collapse(true);view('文件')})),
    input('搜索目录、命名空间、类名',query,q=>{search(q);chooseGroup('all','机制')}),
    row(...common.map(t=>btn(t,()=>changeFilter(t),filter===t,false,{key:t})),
      select('更多筛选',common.includes(filter)?'':filter,['',...others],t=>changeFilter(t||'全部'),t=>t||'更多')),
    btn('设计区 · 待实现 '+todo.length,()=>chooseGroup('pending'),group==='pending'),
    ...w.docs.filter(d=>todo.some(f=>f.item.docId===d.id)).map(d=>btn('↳ '+d.title,()=>chooseGroup('doc:'+d.id),group==='doc:'+d.id,false,{key:d.id})),
    btn('关联失效 '+lost.length,()=>chooseGroup('broken'),group==='broken'),
    btn('资源与配置',()=>chooseGroup('resources'),group==='resources'),
    row(btn('目录',()=>{byNamespace(false);chooseGroup('all','机制')},!namespace),btn('命名空间',()=>{byNamespace(true);chooseGroup('all','机制')},namespace)),
    h(RefactorHistory,{ctx,key:ctx.state.root}),
    row(btn('查找替换',()=>manage({mode:'查找替换'})),btn('目录操作',()=>manage({mode:'新建类型',folder:folders?.dirs.includes(base)?base:undefined}))),
    !namespace&&folders&&btn('＋ 新建目录',()=>newFolder(folders.dirs.includes(base)&&group.startsWith('dir:')?base:folders.dirs.includes('Scripts')?'Scripts':'')),
    namespace?unique(filtered.flatMap(f=>f.spaces)).map(n=>btn(n,()=>chooseGroup('ns:'+n),group==='ns:'+n,false,{key:n})):h(FolderTree,{files:filtered,group,pick:chooseGroup,search:query,dirs:query||filter!=='全部'?[]:folders?.dirs,newFolder,tools:folder=>manage({mode:'新建类型',folder})}),
    h(ChangedDesigns,{ctx,w,open}),
    !pending.length&&!broken.length&&btn('去 AI 识别',()=>ctx.navigate('design')),
    btn('直接浏览文件',()=>{collapse(true);chooseGroup('all')}))
  const renderRow=(f,index)=>f.item?h('div',{key:f.key,className:'file'+(f===current?' on':''),...clickable(()=>choose(f.key))},
    h('span',null,f.item.name,h('small',null,titleOf(f.item)+' · '+source(w,f.item))),h('em',null,subtype(f.item)||titleOf(f.item))):
    h(Fragment,{key:f.key},rows[index-1]?.folder!==f.folder&&box('dir',f.folder||'工程根目录'),
      h('div',{className:'file'+(f===current?' on':''),...clickable(()=>choose(f.path)),onContextMenu:e=>{e.preventDefault();if(!f.large)operate(f)}},h('span',null,f.path.split('/').pop()),h('em',null,f.origin)),
      f===current&&h(Members,{file:f,choose,line}),
      ...f.entries.map(i=>btn(i.name+' · 已关联',()=>choose(f.path),false,false,{key:i.id})),
      f.declarations.length>1&&h('details',null,h('summary',null,'定位类型 · '+f.declarations.length),
        ...f.declarations.map((d,i)=>btn(spaceName(d)+'.'+d.className+' · '+d.line,()=>choose(f.path,d.line),false,false,{key:i}))))
  const middle=h('div',{className:'col dd-panel files',onScroll:e=>scroll.set(group,e.currentTarget.scrollTop)},
    box('ch','文件与条目',space(),collapsed&&btn('展开目录',()=>{collapse(false);view('机制')})),
    box('tabs',tab('当前分组',()=>chooseGroup(group),group!=='all'),tab('全部文件',()=>chooseGroup('all'),group==='all')),
    input('搜索文件或设计名称',needle,q=>{find(q);more(80)}),
    ...rows.slice(0,visibleCount).map(renderRow),
    rows.length>visibleCount&&btn('显示更多文件',()=>more(visibleCount+80)),
    known&&!rows.length&&hint('暂无符合条件的文件或设计。'))
  const reader=known&&current?.path?h(Reader,{key:ctx.state.root+current.path+':'+(current.fingerprint||current.size||''),ctx,path:current.path,line,file:current,wide,expand,actions:operate,jump,
      strip:visibleTabs.length>1&&h('div',{style:{display:'flex',gap:4,overflowX:'auto',flexShrink:0}},...visibleTabs.map(p=>h('div',{key:p,style:{whiteSpace:'nowrap'}},btn(p.split('/').at(-1),()=>onFile(p),current.path===p,false,{title:p}),btn('×',()=>{tabset(tabs.filter(x=>x!==p));if(p===current.path)onFile(visibleTabs.find(x=>x!==p))},false,false,{'aria-label':'关闭 '+p}))))},
    h(FileActions,{key:current.path,ctx,file:current,line,jump,hasLinked:current.entries.some(i=>i.kind==='mechanism')}),
    current.entries.length?box('structure-actions',...current.entries.map(details)):null):
    box('col viewer dd-panel reader',current?.item&&known?details(current.item):hint(invalid?'文件已失效或不在当前工程可读范围内。':'选择文件查看只读代码。'))
  return h(Fragment,null,tabBar,h(DirectoryStatus,{ctx}),parent!==null&&h(ctx.Modal,{title:'新建工程目录',onClose:()=>!adding&&targetFolder(null)},
      h('div',{className:'ms2-form'},hint([parent,sub].filter(Boolean).join('/')),input('目录名称',sub,rename,{disabled:adding||!parent}),
       problem&&hint(problem),btn('确认新建',addFolder,true,adding||!sub.trim()))),dialog&&h(SourceBatch,{ctx,initial:dialog,files,current:current?.path,dirs:folders?.dirs||[],opened:visibleTabs,choose:(p,n)=>{if(p){onFile(p);jump(n||0)}},close:()=>manage(null),folder:newFolder}),actions&&h(SourceActions,{ctx,onFile,file:actions,close:()=>operate(null)}),
    !flow&&!legacy&&!(wide&&current?.path)&&el('switch',...['机制','文件','正文'].map(t=>btn(t==='机制'?'目录':t,()=>{expand(false);if(t==='机制')collapse(false);view(t)},t===panel,false,{key:t,'aria-pressed':t===panel}))),
    legacy?ctx.legacy():h('div',{ref:grid,id:flow?'flow':'code',className:'view on '+(wide&&current?.path?'source-wide ':'')+(flow?'dd-flow':'dd-code mode-'+panel+(collapsed?' collapsed':''))},
      flow?h(Flow,{ctx,w,save,result}):h(Fragment,null,side,middle,reader)))
}
