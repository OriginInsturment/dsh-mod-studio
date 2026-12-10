import {useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react'
import {box,row,space,hint,btn,stamp,request,compareSaved} from './design-ui.mjs'
import {ArchifyView} from './design-archify.mjs'
import {studioElement as h} from '../client-bridge.mjs'
import {currentDesign,designDigest,extractable} from './design-model.mjs'

const NODE_COLORS={event:'#7aa2ff',resource:'#9b8cff',state:'#5fd0c0',service:'#f2b84b',command:'#ff8a5c',ui:'#ff7aa8',data:'#6f8cff',class:'#7aa2ff',interface:'#5fd0c0',enum:'#b78ce8',record:'#9b8cff',component:'#8a93a8',external:'#c9a06a',other:'#8a93a8'}
const NODE_LABELS={event:'事件',resource:'资源',state:'状态',service:'服务',command:'命令',ui:'界面',data:'数据',class:'类',interface:'接口',enum:'枚举',record:'记录',component:'组件',external:'文中提及',other:'节点'}
export const colorOf=kind=>NODE_COLORS[String(kind||'').toLowerCase()]||NODE_COLORS.other
export const kindOf=kind=>String(kind||'').toLowerCase()||'other'
export const kindLabel=kind=>NODE_LABELS[kindOf(kind)]||kindOf(kind)

export function sanitizeGraph(graph,kind){
  if(!graph||typeof graph!=='object')return null
  const nodes=(Array.isArray(graph.nodes)?graph.nodes:[]).filter(node=>node&&typeof node.id==='string'&&typeof node.label==='string').slice(0,200)
  const ids=new Set(nodes.map(node=>node.id))
  const edges=(Array.isArray(graph.edges)?graph.edges:[]).filter(edge=>edge&&ids.has(edge.from)&&ids.has(edge.to)&&edge.from!==edge.to).slice(0,400)
  return {
    title:typeof graph.title==='string'?graph.title:'',
    summary:typeof graph.summary==='string'?graph.summary:'',
    lanes:Array.isArray(graph.lanes)?graph.lanes.filter(lane=>typeof lane==='string'&&lane.trim()).slice(0,12):[],
    layers:Array.isArray(graph.layers)?graph.layers.filter(layer=>layer&&typeof layer.id==='string'&&typeof layer.label==='string').slice(0,12):[],
    nodes,edges,kind,
  }
}

function graphLayout(graph,kind,options={}){
  if(kind==='hierarchy')return hierarchyLayout(graph,options)
  return dataflowLayout(graph)
}

function edgeLabelPoint(edge){
  return {x:(edge.x1+edge.x2)/2,y:(edge.y1+edge.y2)/2}
}

function dataflowLayout(graph){
  const nodes=graph.nodes.slice()
  const lanes=graph.lanes.length?graph.lanes.slice():[]
  let laneOf=new Map()
  if(!lanes.length){
    // Longest-path phases give a readable left-to-right flow when the AI did
    // not supply lanes.
    const depth=new Map(nodes.map(node=>[node.id,0]))
    for(let round=0;round<nodes.length;round+=1){
      let changed=false
      for(const edge of graph.edges){
        const next=Math.min(7,(depth.get(edge.from)||0)+1)
        if((depth.get(edge.to)||0)<next){depth.set(edge.to,next);changed=true}
      }
      if(!changed)break
    }
    const max=Math.max(0,...depth.values())
    for(let index=0;index<=max;index+=1)lanes.push(index===0?'输入 / 触发':index===max?'结果 / 反馈':`阶段 ${index+1}`)
    laneOf=new Map([...depth].map(([id,value])=>[id,lanes[Math.min(value,lanes.length-1)]]))
  }else{
    for(const node of nodes)laneOf.set(node.id,lanes.includes(node.lane)?node.lane:lanes[0])
  }
  const nodeWidth=204,nodeHeight=58,gapX=88,gapY=30,left=64,top=78
  const rows=lanes.map(lane=>nodes.filter(node=>laneOf.get(node.id)===lane))
  const height=top+Math.max(1,...rows.map(list=>list.length))*(nodeHeight+gapY)+90
  const width=left+lanes.length*(nodeWidth+gapX)+80
  const position=new Map()
  rows.forEach((list,column)=>{
    const x=left+column*(nodeWidth+gapX)
    const offset=(height-top-90-list.length*(nodeHeight+gapY))/2
    list.forEach((node,index)=>{
      position.set(node.id,{...node,x,y:top+Math.max(0,offset)+index*(nodeHeight+gapY),w:nodeWidth,h:nodeHeight})
    })
  })
  const edges=graph.edges.map(edge=>{
    const a=position.get(edge.from),b=position.get(edge.to)
    if(!a||!b)return null
    const forward=b.x>=a.x
    const x1=forward?a.x+a.w:a.x
    const y1=a.y+a.h/2
    const x2=forward?b.x:b.x+b.w
    const y2=b.y+b.h/2
    const bend=Math.max(54,Math.abs(x2-x1)*0.42)*(forward?1:-1)
    return {...edge,x1,y1,x2,y2,d:`M${x1},${y1} C${x1+bend},${y1} ${x2-bend},${y2} ${x2},${y2}`}
  }).filter(Boolean)
  return {width,height,nodes:[...position.values()],edges,lanes,top,left,nodeWidth,nodeHeight,kind:'dataflow'}
}

// Connects two boxes through the facing sides: horizontal neighbours use their
// left/right edges, everything else leaves from the bottom/top.
function boxPath(a,b){
  const ax=a.x+a.w/2,ay=a.y+a.h/2,bx=b.x+b.w/2,by=b.y+b.h/2
  if(Math.abs(by-ay)<a.h){
    const right=bx>=ax
    const x1=right?a.x+a.w:a.x,x2=right?b.x:b.x+b.w
    const bend=Math.max(24,Math.abs(x2-x1)*.4)*(right?1:-1)
    return {x1,y1:ay,x2,y2:by,d:`M${x1},${ay} C${x1+bend},${ay} ${x2-bend},${by} ${x2},${by}`}
  }
  const down=by>ay
  const y1=down?a.y+a.h:a.y,y2=down?b.y:b.y+b.h
  const bend=Math.max(26,Math.abs(y2-y1)*.45)*(down?1:-1)
  return {x1:ax,y1,x2:bx,y2,d:`M${ax},${y1} C${ax},${y1+bend} ${bx},${y2-bend} ${bx},${y2}`}
}

function hierarchyLayout(graph,{perRow:columns}={}){
  const layers=graph.layers.slice()
  const grouped=new Map(layers.map(layer=>[layer.id,[]]))
  for(const node of graph.nodes){
    const bucket=grouped.get(node.layer)||grouped.get(layers[0]?.id)
    if(bucket)bucket.push(node)
  }
  const perRow=Math.max(2,Math.min(6,columns||3)),nodeWidth=208,nodeHeight=56,gapX=34,gapY=26,left=56,right=56,top=44
  let y=top
  const bands=[],position=new Map()
  for(const layer of layers){
    const list=grouped.get(layer.id)||[]
    const rows=Math.max(1,Math.ceil(list.length/perRow))
    const bandHeight=38+rows*(nodeHeight+gapY)+14
    bands.push({...layer,y,height:bandHeight,count:list.length})
    list.forEach((node,index)=>{
      const column=index%perRow,row=Math.floor(index/perRow)
      position.set(node.id,{...node,layer:layer.id,x:left+column*(nodeWidth+gapX),y:y+34+row*(nodeHeight+gapY),w:nodeWidth,h:nodeHeight})
    })
    y+=bandHeight+18
  }
  const width=left+perRow*(nodeWidth+gapX)-gapX+right
  const height=y+40
  const edges=graph.edges.map(edge=>{
    const a=position.get(edge.from),b=position.get(edge.to)
    if(!a||!b)return null
    return {...edge,...boxPath(a,b)}
  }).filter(Boolean)
  return {width,height,nodes:[...position.values()],edges,layers,bands,nodeWidth,nodeHeight,kind:'hierarchy'}
}

function GraphSvg({layout,selected,onSelect}){
  const {width,height,nodes,edges,kind}=layout
  const related=new Set(selected?[selected,...edges.filter(edge=>edge.from===selected||edge.to===selected).flatMap(edge=>[edge.from,edge.to])]:[])
  return h('svg',{className:'dd-net-svg'+(selected?' focus':''),width,height,viewBox:`0 0 ${width} ${height}`,role:'img','aria-label':layout.label||(kind==='hierarchy'?'代码结构分层网络':'数据流网络')},
    h('defs',null,
      h('pattern',{id:'dd-net-grid',width:28,height:28,patternUnits:'userSpaceOnUse'},h('path',{d:'M28 0H0V28',fill:'none',stroke:'currentColor',strokeOpacity:.06})),
      h('marker',{id:'dd-net-arrow',markerWidth:8,markerHeight:8,refX:6.4,refY:3,orient:'auto'},h('path',{d:'M0,0 L7,3 L0,6 Z',fill:'currentColor'})),
      h('filter',{id:'dd-net-glow',x:'-40%',y:'-40%',width:'180%',height:'180%'},h('feGaussianBlur',{stdDeviation:6,result:'blur'}),h('feMerge',null,h('feMergeNode',{in:'blur'}),h('feMergeNode',{in:'SourceGraphic'})))),
    h('rect',{width,height,className:'dd-net-bg',fill:'url(#dd-net-grid)'}),
    kind==='hierarchy'?layout.bands.map(band=>h('g',{key:band.id,className:'dd-net-band'},
      h('rect',{x:22,y:band.y,width:width-44,height:band.height,rx:16,className:'dd-net-bandRect'}),
      h('text',{x:40,y:band.y+24,className:'dd-net-bandLabel'},band.label),
      h('text',{x:width-40,y:band.y+24,textAnchor:'end',className:'dd-net-bandCount'},band.count+' 个'+(band.unit||'组件')))):
      layout.lanes.map((lane,index)=>h('g',{key:lane,className:'dd-net-lane'},
        h('rect',{x:layout.left+index*(layout.nodeWidth+88)-24,y:28,width:layout.nodeWidth+48,height:height-70,rx:18,className:'dd-net-laneRect'}),
        h('text',{x:layout.left+index*(layout.nodeWidth+88)-8,y:56,className:'dd-net-laneLabel'},lane))),
    ...edges.map((edge,index)=>h('path',{key:'e'+index,className:'dd-net-edge'+(edge.variant==='dashed'?' dashed':'')+(selected&&(edge.from===selected||edge.to===selected)?' hot':''),d:edge.d,markerEnd:'url(#dd-net-arrow)'})),
    ...edges.map((edge,index)=>{
      if(!edge.label||(selected&&edge.from!==selected&&edge.to!==selected))return null
      const point=edgeLabelPoint(edge)
      const label=String(edge.label)
      const width=Math.min(180,label.length*11+16)
      return h('g',{key:'l'+index,className:'dd-net-edgeLabel',transform:`translate(${point.x},${point.y})`},
        h('rect',{x:-width/2,y:-10,width,height:20,rx:10}),
        h('text',{textAnchor:'middle',dy:4},label.length>16?label.slice(0,16)+'…':label))
    }),
    ...nodes.map(node=>h('g',{key:node.id,transform:`translate(${node.x},${node.y})`,className:'dd-net-node'+(selected===node.id?' on':'')+(selected&&!related.has(node.id)?' dim':''),'data-kind':kindOf(node.kind),
      onClick:event=>{event.stopPropagation();onSelect(node.id)},role:'button',tabIndex:0,'aria-label':node.label,
      onKeyDown:event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();onSelect(node.id)}}},
      h('rect',{width:node.w,height:node.h,rx:13,className:'dd-net-nodeRect'}),
      h('rect',{width:4,height:node.h-18,x:10,y:9,rx:2,fill:colorOf(node.kind),className:'dd-net-accent'}),
      h('text',{x:24,y:24,className:'dd-net-nodeTitle'},String(node.label).length>22?String(node.label).slice(0,22)+'…':node.label),
      h('text',{x:24,y:43,className:'dd-net-nodeKind'},NODE_LABELS[kindOf(node.kind)]||kindOf(node.kind)),
      (node.layer||node.lane)&&h('text',{x:node.w-14,y:43,textAnchor:'end',className:'dd-net-nodeTag'},String(node.lane||'')||'')))
  )
}

function NetworkCanvas({layout,onSelect,selected,fit:fitMode}){
  const viewport=useRef(null),drag=useRef(null)
  const [view,setView]=useState({x:0,y:0,scale:1})
  const fit=()=>{
    const element=viewport.current
    if(!element)return
    const rect=element.getBoundingClientRect()
    // Width fit keeps tall layered maps readable: the top band shows first and the rest is a drag away.
    const byWidth=fitMode==='width'&&layout.height*rect.width/(layout.width+40)>rect.height+40
    const scale=Math.max(.35,Math.min(1.15,byWidth?rect.width/(layout.width+40):Math.min(rect.width/(layout.width+40),rect.height/(layout.height+40))))
    setView({x:(rect.width-layout.width*scale)/2,y:byWidth?12:(rect.height-layout.height*scale)/2,scale})
  }
  useLayoutEffect(()=>{fit()},[layout.width,layout.height])
  useEffect(()=>{
    const element=viewport.current
    if(!element||typeof ResizeObserver!=='function')return
    const observer=new ResizeObserver(()=>fit())
    observer.observe(element)
    return()=>observer.disconnect()
  },[layout.width,layout.height])
  useEffect(()=>{
    const element=viewport.current
    if(!element)return
    const wheel=event=>{
      event.preventDefault()
      const rect=element.getBoundingClientRect()
      const px=event.clientX-rect.left,py=event.clientY-rect.top
      setView(value=>{
        const next=Math.max(.35,Math.min(2.6,value.scale*(event.deltaY<0?1.12:1/1.12)))
        return {scale:next,x:px-(px-value.x)*(next/value.scale),y:py-(py-value.y)*(next/value.scale)}
      })
    }
    element.addEventListener('wheel',wheel,{passive:false})
    return()=>element.removeEventListener('wheel',wheel)
  },[])
  const zoom=factor=>setView(value=>{
    const element=viewport.current
    const rect=element?.getBoundingClientRect()
    const px=(rect?.width||0)/2,py=(rect?.height||0)/2
    const next=Math.max(.35,Math.min(2.6,value.scale*factor))
    return {scale:next,x:px-(px-value.x)*(next/value.scale),y:py-(py-value.y)*(next/value.scale)}
  })
  return h('div',{className:'dd-net-canvas'},
    h('div',{ref:viewport,className:'dd-net-viewport',
      onPointerDown:event=>{if(event.button!==0)return;drag.current={x:event.clientX,y:event.clientY,ox:view.x,oy:view.y};event.currentTarget.setPointerCapture(event.pointerId)},
      onPointerMove:event=>{if(!drag.current)return;setView(value=>({...value,x:drag.current.ox+event.clientX-drag.current.x,y:drag.current.oy+event.clientY-drag.current.y}))},
      onPointerUp:()=>{drag.current=null},
      onPointerCancel:()=>{drag.current=null}},
      h('div',{className:'dd-net-stage',style:{transform:`translate(${view.x}px,${view.y}px) scale(${view.scale})`}},
        h(GraphSvg,{layout,selected,onSelect}))),
    h('div',{className:'dd-net-zoom'},btn('＋',()=>zoom(1.18),'tiny'),btn('－',()=>zoom(1/1.18),'tiny'),btn('适应',()=>fit(),'tiny'),
      h('span',{className:'dd-net-zoomLabel'},Math.round(view.scale*100)+'%')))
}

function nodeDetail(layout,selected){
  if(!selected)return null
  const node=layout.nodes.find(entry=>entry.id===selected)
  if(!node)return null
  const incoming=layout.edges.filter(edge=>edge.to===selected)
  const outgoing=layout.edges.filter(edge=>edge.from===selected)
  return {node,incoming,outgoing}
}

/** Canvas, legend and node detail for one sanitized graph. */
export function GraphExplorer({graph,kind='hierarchy',perRow,label,hint:help,fit}){
  const [selected,setSelected]=useState(null)
  const layout=useMemo(()=>{
    const value=graph?graphLayout(graph,kind==='hierarchy'?'hierarchy':'dataflow',{perRow}):null
    return value&&label?{...value,label}:value
  },[graph,kind,perRow,label])
  useEffect(()=>{setSelected(null)},[graph])
  if(!layout)return null
  const detail=nodeDetail(layout,selected)
  const relation=(edge,id)=>{
    const target=layout.nodes.find(node=>node.id===id)
    return h('button',{key:edge.from+'>'+edge.to+(edge.label||''),type:'button',className:'dd-net-rel',onClick:()=>setSelected(id)},
      h('i',{style:{background:colorOf(target?.kind)}}),h('span',null,target?.label||id),edge.label&&h('small',null,edge.label))
  }
  return box('dd-net-body',
    box('dd-net-main',
      graph.title&&box('dd-net-title',h('b',null,graph.title),graph.summary&&h('small',null,graph.summary)),
      h(NetworkCanvas,{layout,selected,onSelect:setSelected,fit}),
      box('dd-net-legend',...[...new Set(graph.nodes.map(node=>kindOf(node.kind)))].map(kindName=>
        h('span',{key:kindName,className:'dd-net-legendItem'},h('i',{style:{background:colorOf(kindName)}}),kindLabel(kindName),
          h('small',null,graph.nodes.filter(node=>kindOf(node.kind)===kindName).length))))),
    detail
      ?h('aside',{className:'dd-net-side'},
        box('dd-net-sideHead',h('i',{style:{background:colorOf(detail.node.kind)}}),h('b',null,detail.node.label),h('small',null,kindLabel(detail.node.kind)),space(),
          h('button',{type:'button',className:'dd-net-close','aria-label':'取消选中',onClick:()=>setSelected(null)},'×')),
        detail.node.description?h('p',null,detail.node.description):h('p',{className:'dd-net-muted'},'文档没有写明职责。'),
        detail.node.layer&&hint('层级：'+((layout.layers||[]).find(layer=>layer.id===detail.node.layer)?.label||detail.node.layer)),
        detail.node.lane&&hint('通道/阶段：'+detail.node.lane),
        detail.node.line&&hint('原文第 '+detail.node.line+' 行'),
        detail.incoming.length>0&&h('section',null,h('h5',null,'上游（'+detail.incoming.length+'）'),...detail.incoming.slice(0,12).map(edge=>relation(edge,edge.from))),
        detail.outgoing.length>0&&h('section',null,h('h5',null,'下游（'+detail.outgoing.length+'）'),...detail.outgoing.slice(0,12).map(edge=>relation(edge,edge.to))),
        !detail.incoming.length&&!detail.outgoing.length&&hint('没有与其他节点相连的关系。'))
      :box('dd-net-hint',hint(help||'点节点看职责与上下游；滚轮缩放，拖动移动，右下角「适应」复位。')))
}

export function NetworkPage({ctx,w,kind,history,refreshAI,notify}){
  const label=kind==='hierarchy'?'代码结构分层网络':'数据流网络'
  const cacheKey=kind==='hierarchy'?'hierarchy':'dataflow'
  const latest=(history||[]).find(batch=>batch&&batch[cacheKey])
  const [mode,setMode]=useState('archify')
  const [busy,lock]=useState(false)
  const graph=useMemo(()=>sanitizeGraph(latest?.[cacheKey],kind),[latest?.[cacheKey],kind])
  const empty=!graph||!graph.nodes.length
  async function generate(){
    if(busy)return
    lock(true)
    try{
      const digest=await designDigest(w)
      await compareSaved(ctx,w,{designDigest:digest})
      const logic=await ctx.api('concept',{projectRoot:ctx.state.root,kind:'logic'}).then(result=>result?.concept||null).catch(()=>null)
      const concept=await ctx.api('concept',{projectRoot:ctx.state.root,kind:'concept'}).then(result=>result?.concept||null).catch(()=>null)
      const mechanisms=currentDesign(w).items.filter(item=>item.kind==='mechanism').map(item=>({name:item.name,subtype:item.subtype,symbols:item.symbols,files:item.files}))
      const files=(ctx.state.designFiles||[]).map(file=>file.path)
      const project=ctx.state.project||{}
      const schema=kind==='hierarchy'
        ?`{ "id": "<唯一字符串>", "designDigest": "${digest}", "hierarchy": { "title": "...", "summary": "...", "layers": [{"id":"layer-1","label":"表现层","purpose":"..."}], "nodes": [{"id":"node-1","label":"类名或组件名","layer":"layer-1","kind":"class|interface|service|ui|data|enum","description":"职责与依据"}], "edges": [{"from":"node-1","to":"node-2","label":"依赖/调用"}] } }`
        :`{ "id": "<唯一字符串>", "designDigest": "${digest}", "dataflow": { "title": "...", "summary": "...", "lanes": ["回合开始","打出卡牌","结算","回合结束"], "nodes": [{"id":"node-1","label":"事件/资源/状态/命令","kind":"event|resource|state|service|command|ui","lane":"回合开始","description":"触发与消费方式"}], "edges": [{"from":"node-1","to":"node-2","label":"触发/消费/写入/读取","kind":"flow|event|data|call"}] } }`
      const task=[
        `请为当前 Mod 工程生成「${label}」，并根据工程代码与设计资料核对，不要编造不存在的类名。`,
        kind==='hierarchy'
          ?'分层网络从上到下表示调用/依赖层级：先读工程里的 .cs 文件，把真实类与接口放进对应层；无法确认归属的节点放最上层并在 description 注明「待确认」。节点 20–120 个，边只连确定的依赖。'
          :'数据流网络从左到右表示一回合内的触发与结算顺序：节点是事件、资源池、状态、服务或命令；边表示触发、消费、写入、读取。无法确认的节点在 description 注明「待确认」。',
        '可以读取工程目录中的源码；只读，不要修改工程。',
        '把结果作为 AI 结果写回：先用 mod_studio 的 action=ai-result 预览（batch 中只放 id、designDigest 和 '+cacheKey+'），再用 mod_studio_write 同一 batch 加 token 与 write:true 写回。',
        'batch 结构必须是：'+schema,
        'node id 必须唯一，edges 只能引用已存在的 node id；节点上限 120、边上限 260。',
      ].join('\n')
      request(ctx,task,{project:{root:ctx.state.root,modId:project.modId,namespace:project.namespace,library:project.library},files,mechanisms,concept:concept?.brief||null,logic:logic?.brief||null,documents:extractable(w).map(doc=>({title:doc.title,content:doc.content.slice(0,40000)}))})
      notify('已把「'+label+'」生成请求放入新对话草稿；发送后回来点「刷新结果」。')
    }catch(error){notify(error.message)}finally{lock(false)}
  }
  const header=box('dd-net-head',
    h('div',null,h('h2',null,label),h('p',null,kind==='hierarchy'?'按层展示真实类型与依赖：上层调用下层，边表示依赖或调用。':'按回合阶段展示事件、资源与结算：边表示触发、消费、写入或读取。'),
      graph&&box('dd-net-stats',h('span',null,graph.nodes.length+' 节点'),h('span',null,graph.edges.length+' 关系'),graph.layers?.length>0&&h('span',null,graph.layers.length+' 层'))),
    space(),
    box('dd-net-view',btn('自绘视图',()=>setMode('native'),mode==='native'),btn('Archify 视图',()=>setMode('archify'),mode==='archify')),
    graph&&h('span',{className:'dd-net-cache'},'AI 生成 · 缓存于 '+(latest.savedAt?stamp(latest.savedAt):'本次会话')),
    btn('刷新结果',()=>refreshAI?.(),false,busy),
    btn(graph?'重新生成':'生成'+label,generate,true,busy))
  if(empty)return box('dd-network',header,
    box('dd-net-empty',
      box('dd-net-emptyArt',h('i'),h('i'),h('i'),h('i')),
      h('h3',null,'还没有'+label+'缓存'),
      h('p',null,'点击「生成'+label+'」会把当前工程、设计文档、逻辑结构参考和已解析机制交给 AI；AI 写回后缓存在本工程，直到下一次重新生成。'),
      box('dd-net-emptyActions',btn('刷新结果',()=>refreshAI?.(),false,busy),btn('生成'+label,generate,true,busy)),
      hint('缓存保存在工程的 AI 结果记录里，刷新页面或重开工程仍会显示；设计或代码变化不会自动清除，需要手动重新生成。'),
      hint('Archify 视图只渲染已经生成的网络数据，不会直接扫描 C# 工程；先生成网络，Archify 会自动展示。')))
  if(mode==='archify')return box('dd-network',header,h(ArchifyView,{ctx,kind,source:graph,title:label}))
  return box('dd-network',header,h(GraphExplorer,{graph,kind:kind==='hierarchy'?'hierarchy':'dataflow',label}))
}
