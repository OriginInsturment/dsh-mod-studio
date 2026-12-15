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
  const [pending,ask]=useState(null)
  // Patch the newest workspace after the awaited read, not the click-time snapshot.
  const live=useRef(w)
  live.current=w
  const files=entry.files||[]
  const change=files=>save({...live.current,items:live.current.items.map(i=>i.id===entry.id?{...i,files}:i)})
  async function link({file,remove}){
    lock(true)
    try{
      if(!remove){
        if(!filesOf(ctx).includes(file))throw Error('此路径不在当前工程可读目录中。')
        await ctx.api('project-file-read',{projectRoot:ctx.state.root,path:file})
      }
      if(ctx.isCurrentProject?.()===false)return
      const current=live.current.items.find(i=>i.id===entry.id&&i.docId===entry.docId&&i.kind===entry.kind)
      if(!current)throw Error('条目已变化，请重新核对。')
      const existing=current.files||[]
      await change(remove?existing.filter(f=>f!==file):[...new Set([...existing,file])])
      warn('');set('');ask(null)
    }catch(e){warn(e.message)}finally{lock(false)}
  }
  return h('details',{className:'dd-links'},h('summary',null,'管理关联'),
    ...files.map(f=>h('div',{key:f},hint(f+(Array.isArray(ctx.state.designFiles)&&!filesOf(ctx).includes(f)?' · 文件已失效':'')),btn('取消关联',()=>ask({file:f,remove:true}),false,busy))),
    row(input('工程内相对路径',path,set,{list:'dd-files'}),btn('关联',()=>ask({file:path.trim()}),false,busy||!path.trim())),
    pending&&h('div',{role:'alertdialog'},hint(entry.name+' · '+pending.file+'。仅改关联记录，不修改或删除文件。'),
      row(btn('取消',()=>ask(null),false,busy),btn(pending.remove?'确认解除关联':'确认关联',()=>link(pending),false,busy))),
    h('datalist',{id:'dd-files'},...filesOf(ctx,w).map(f=>h('option',{key:f,value:f}))),error&&hint(error))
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

function Reader({ctx,path}){
  const [text,set]=useState('正在读取…'),[error,warn]=useState(''),[seq,retry]=useState(0)
  const pre=useRef(null)
  useLayoutEffect(()=>{
    const el=pre.current
    if(!ctx.view||!el||text==='正在读取…')return
    const offsets=ctx.view.fileOffsets??=new Map()
    const [top,left]=offsets.get(path)||[0,0]
    el.scrollTop=top;el.scrollLeft=left
    return ()=>offsets.set(path,[el.scrollTop,el.scrollLeft])
  },[text,path])
  useEffect(()=>{
    let live=true
    warn('');set('正在读取…')
    ctx.api('project-file-read',{projectRoot:ctx.state.root,path}).then(r=>{if(live&&ctx.isCurrentProject?.()!==false)set(r.text)},e=>{if(live)warn(e.message)})
    return ()=>{live=false}
  },[ctx.state.root,path,seq])
  // One pass over the whole file: ~1 MB markup is cheaper than tens of thousands
  // of React elements, and it keeps the scroll ref and line gutter unchanged.
  const html=useMemo(()=>text==='正在读取…'?null:renderCodeHtml(text,path),[text,path])
  return box('col viewer dd-panel reader',box('vh',h('code',null,path),h('span',null,'· 只读'),space(),btn(ctx.editor?.label||'打开文件',()=>ctx.openFile(path),false,!!error)),
    error?row(hint(error),btn('重试读取',()=>retry(seq+1))):
    h('pre',{ref:pre,dangerouslySetInnerHTML:{__html:html ?? '正在读取…'}}))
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

export function Code({ctx,w,save,result,tools,history,refreshAI,notify,workspaceRevision}){
  const [editing,open]=useState(null)
  const active=currentDesign(w),mechanisms=active.items.filter(i=>i.kind==='mechanism')
  const [network,setNetwork]=useState(()=>ctx.focus?.file?'':ctx.desktopAI&&ctx.focus?.section==='rules'?'rules':ctx.view?.network||'')
  const [id,pick]=useState(ctx.view?.id||''),[flow,toggle]=useState(!ctx.focus?.file&&!!ctx.view?.flow),[legacy,scan]=useState(false),[query,search]=useState(ctx.focus?.file?'':ctx.view?.query||'')
  const [path,show]=useState(ctx.focus?.file||ctx.view?.path||''),[limit,more]=useState(ctx.view?.limit||80)
  const [panel,view]=useState(ctx.focus?.file?'正文':'文件')
  const selection=useRef(ctx.view?.fileSelections||new Map()).current
  const [collapsed,collapse]=useState(!!ctx.view?.collapsed)
  const [all,switchAll]=useState(!!ctx.focus?.file||(ctx.view?.all??!mechanisms.some(i=>i.files?.length)))
  useEffect(()=>{if(ctx.view)Object.assign(ctx.view,{id,query,path,limit,all,flow,collapsed,network})},[id,query,path,limit,all,flow,collapsed,network])
  useEffect(()=>{
    if(ctx.focus?.file){show(ctx.focus.file);switchAll(true);search('');view('正文');toggle(false);setNetwork('')}
  },[ctx.focus?.file])
  const entry=mechanisms.find(i=>i.id===id)||mechanisms[0]
  const allowed=filesOf(ctx),known=Array.isArray(ctx.state.designFiles)
  const files=allowed.filter(f=>(all||entry?.files?.includes(f))&&f.toLowerCase().includes(query.trim().toLowerCase()))
  const group=all?'all':'entry:'+entry?.id
  const chooseGroup=(target,isAll)=>{
    const next=isAll?'all':'entry:'+target
    pick(target);switchAll(isAll);show(selection.get(next)||'')
  }
  useEffect(()=>{
    if(ctx.view)ctx.view.fileSelections=selection
    if(path)selection.set(group,path)
  },[group,path])
  const invalid=known&&path&&!allowed.includes(path)
  const current=invalid?'':files.includes(path)?path:files[0]
  const scroll=useRef(ctx.view?.listOffsets||new Map()).current
  const grid=useRef(null)
  useLayoutEffect(()=>{
    if(ctx.view)ctx.view.listOffsets=scroll
    const list=grid.current?.querySelector('.files'),left=grid.current?.querySelector('.mechanisms')
    if(!list||!left)return
    left.scrollTop=scroll.get('mechanisms')||0
    list.scrollTop=scroll.get(group)||0
    const target=list.querySelector('.file.on')
    if(target&&ctx.focus?.file===current){
      const delta=target.getBoundingClientRect().top-list.getBoundingClientRect().top
      if(delta<0||delta+target.offsetHeight>list.clientHeight)list.scrollTop+=delta-list.clientHeight/2
    }
    return ()=>{
      // A hidden column (narrow layout, mode-正文) reports scrollTop 0; don't clobber.
      if(list.offsetParent!==null)scroll.set(group,list.scrollTop)
      if(!collapsed&&left.offsetParent!==null)scroll.set('mechanisms',left.scrollTop)
    }
  },[group,flow,legacy,collapsed,known,panel,ctx.focus?.file,editing])
  const grouped=new Map(),visibleCount=Math.max(limit,files.indexOf(current)+1)
  for(const f of files.slice(0,visibleCount)){
    const folder=f.split(/[\\/]/).slice(0,-1).join('/')||'工程根目录'
    if(!grouped.has(folder))grouped.set(folder,[])
    grouped.get(folder).push(f)
  }
  const manifest=ctx.state.manifest?.files||[]
  const generated=new Set((Array.isArray(manifest)?manifest.map(f=>typeof f==='string'?f:f.path):Object.keys(manifest)).map(f=>f?.replaceAll('\\','/')))
  const TABS=[{id:'code',label:'机制与代码'},...(ctx.desktopAI?[{id:'rules',label:'机制复核'}]:[]),{id:'dataflow',label:'数据流网络'},{id:'hierarchy',label:'结构分层网络'},{id:'flow',label:'流程图'},...(ctx.legacy?[{id:'legacy',label:'扫描列表'}]:[])]
  const activeTab=network||(legacy?'legacy':flow?'flow':'code')
  const chooseTab=target=>{
    if(target==='code'){setNetwork('');toggle(false);scan(false);view('文件')}
    else if(target==='flow'){setNetwork('');toggle(true);scan(false)}
    else if(target==='legacy'){setNetwork('');toggle(false);scan(true)}
    else{setNetwork(target);toggle(false);scan(false)}
  }
  const tabBar=box('bar',h('h2',null,'代码结构'),box('tabs',...TABS.map(entry=>tab(entry.label,()=>chooseTab(entry.id),activeTab===entry.id))),space(),tools)
  if(editing)return h(EntityEntry,{ctx,...editing,close:()=>open(null)})
  if(ctx.desktopAI&&network==='rules')return h(Fragment,null,tabBar,h(RuleWorkbench,{key:workspaceRevision,ctx,w,workspaceRevision}))
  if(network)return h(Fragment,null,tabBar,h(DirectoryStatus,{ctx}),h(NetworkPage,{ctx,w,kind:network,history:history||[],refreshAI,notify}))
  return h(Fragment,null,
    tabBar,
    h(DirectoryStatus,{ctx}),
    !flow&&!legacy&&el('switch',...['机制','文件','正文'].map(t=>btn(t,()=>view(t),t===panel,false,{key:t}))),
    legacy?ctx.legacy():h('div',{ref:grid,id:flow?'flow':'code',className:'view on '+(flow?'dd-flow':'dd-code mode-'+panel+(collapsed?' collapsed':''))},
      flow?h(Flow,{ctx,w,save,result}):h('div',{className:'col dd-panel mechanisms',onScroll:e=>scroll.set('mechanisms',e.currentTarget.scrollTop)},box('ch','机制',space(),entry&&btn('收起机制',()=>collapse(true))),
        h(ChangedDesigns,{ctx,w,open}),
        ...mechanisms.map(i=>h(Fragment,{key:i.id},
          h('div',{className:'mech'+(i===entry?' on':''),...clickable(()=>{chooseGroup(i.id,false);view('文件')})},
            h('b',null,i.name,h('span',{className:'pill'},(i.files?.length||0)+' 个文件')),
            i!==entry&&h('small',null,i.excerpt?.slice(0,80),h('br'),'来自 '+source(w,i))),
          i===entry&&h('section',{className:'entry-mechanism'},
            h(EntryActions,{ctx,...entityEdits(open,entryRef('mechanism',i,null,i,(i.files||[]).filter(f=>allowed.includes(f)&&/\.(cs|gd)$/i.test(f))),i)}),
            btn('查看设计',()=>ctx.navigate('design',{id:i.docId,section:i.id})),
            ctx.desktopAI&&btn('核对规则',()=>{if(ctx.view)ctx.view.ruleItem=i.id;chooseTab('rules')}),
            h(Links,{ctx,w,save,entry:i}),
            hint(i.excerpt?.slice(0,80)),hint('来自 '+source(w,i))))),
        !entry&&hint('在「设计文档 → AI 识别」复核并写入机制条目后，可在此关联文件。'),
        !entry&&btn('去 AI 识别',()=>ctx.navigate('design'),true),
        !entry&&btn('直接浏览文件',()=>{collapse(true);view('文件');switchAll(true)})),
      !flow&&h('div',{className:'col dd-panel files',onScroll:e=>scroll.set(group,e.currentTarget.scrollTop)},box('ch','文件',space(),collapsed&&btn('展开机制',()=>collapse(false)),box('tabs',tab('机制相关',()=>chooseGroup(entry.id,false),!all,!entry),tab('全部',()=>chooseGroup(id,true),all))),
        input('搜索文件',query,q=>{search(q);more(80)}),
        ...Array.from(grouped,([folder,paths])=>h(Fragment,{key:folder},box('dir',folder),...paths.map(f=>h('div',{key:f,className:'file'+(f===current?' on':''),...clickable(()=>{show(f);view('正文')})},h('span',null,f.split(/[\\/]/).pop()),h('em',null,generated.has(f)?'生成':'手写'))))),
        files.length>visibleCount&&btn('显示更多文件',()=>more(visibleCount+80)),
        known&&!files.length&&hint(all?'暂无匹配文件。':'此机制没有可读的关联文件。')),
      !flow&&(known&&current?h(Reader,{key:ctx.state.root+current,ctx,path:current}):box('col viewer dd-panel reader',hint(invalid?'文件已失效或不在当前工程可读范围内。':'选择文件查看只读代码。')))))
}
