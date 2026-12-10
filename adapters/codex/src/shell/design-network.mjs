import {useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react'
import {box,row,space,hint,btn,stamp,request,compareSaved} from './design-ui.mjs'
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
  const edges=routeEdges(graph.edges,position,horizontalRoute,gapX,gapY)
  return {width,height,nodes:[...position.values()],edges,lanes,top,left,nodeWidth,nodeHeight,kind:'dataflow'}
}

// Orthogonal routing: edges leave a box through the side
// facing the target, travel along the gaps between rows/columns and turn with
// rounded corners, so lines never cut through another card.
function roundedPath(points,radius=9){
  const list=[]
  for(const point of points){
    const last=list[list.length-1]
    if(last&&Math.abs(last.x-point.x)<.5&&Math.abs(last.y-point.y)<.5)continue
    const before=list[list.length-2]
    if(before&&last&&((Math.abs(before.x-last.x)<.5&&Math.abs(last.x-point.x)<.5)||(Math.abs(before.y-last.y)<.5&&Math.abs(last.y-point.y)<.5)))list.pop()
    list.push(point)
  }
  let d=`M${list[0].x},${list[0].y}`
  for(let index=1;index<list.length-1;index+=1){
    const a=list[index-1],p=list[index],b=list[index+1]
    const inLength=Math.hypot(p.x-a.x,p.y-a.y),outLength=Math.hypot(b.x-p.x,b.y-p.y)
    const r=Math.min(radius,inLength/2,outLength/2)
    const sx=p.x-(p.x-a.x)/(inLength||1)*r,sy=p.y-(p.y-a.y)/(inLength||1)*r
    const ex=p.x+(b.x-p.x)/(outLength||1)*r,ey=p.y+(b.y-p.y)/(outLength||1)*r
    d+=` L${sx},${sy} Q${p.x},${p.y} ${ex},${ey}`
  }
  const end=list[list.length-1]
  d+=` L${end.x},${end.y}`
  // The label sits on the longest segment, where it has the most room.
  let label={x:(list[0].x+end.x)/2,y:(list[0].y+end.y)/2},best=-1
  for(let index=1;index<list.length;index+=1){
    const a=list[index-1],b=list[index],length=Math.hypot(b.x-a.x,b.y-a.y)
    if(length>best){best=length;label={x:(a.x+b.x)/2,y:(a.y+b.y)/2}}
  }
  return {d,labelPoint:label,x1:list[0].x,y1:list[0].y,x2:end.x,y2:end.y}
}

/** Routes between two cards of a row-based layout (layered map). */
function verticalRoute(a,b,gapX,gapY,lane=0){
  const ax=a.x+a.w/2,bx=b.x+b.w/2,shift=lane*4
  if(Math.abs(a.y-b.y)<1){
    // Same row: neighbours connect side to side, others hop over the row.
    const right=b.x>a.x
    if(Math.abs(b.x-a.x)<=a.w+gapX+1){
      const x1=right?a.x+a.w:a.x,x2=right?b.x:b.x+b.w,y=a.y+a.h/2
      return roundedPath([{x:x1,y},{x:x2,y}])
    }
    const top=a.y-gapY/2+shift
    return roundedPath([{x:ax,y:a.y},{x:ax,y:top},{x:bx,y:top},{x:bx,y:b.y}])
  }
  const down=b.y>a.y
  const start={x:ax+shift,y:down?a.y+a.h:a.y},end={x:bx+shift,y:down?b.y:b.y+b.h}
  const exit=down?a.y+a.h+gapY/2:a.y-gapY/2
  const enter=down?b.y-gapY/2:b.y+b.h+gapY/2
  const nextRow=down?Math.abs(enter-exit)<gapY:Math.abs(enter-exit)<gapY
  if(nextRow){
    const mid=(exit+enter)/2+shift
    return roundedPath([start,{x:start.x,y:mid},{x:end.x,y:mid},end])
  }
  // Several rows apart: run down the column gap next to the target.
  const channel=(ax<=bx?b.x-gapX/2:b.x+b.w+gapX/2)+shift
  return roundedPath([start,{x:start.x,y:exit+shift},{x:channel,y:exit+shift},{x:channel,y:enter+shift},{x:end.x,y:enter+shift},end])
}

/** Routes between two cards of a column-based layout (data-flow lanes). */
function horizontalRoute(a,b,gapX,gapY,lane=0){
  const ay=a.y+a.h/2,by=b.y+b.h/2,shift=lane*4
  const forward=b.x>a.x+1
  if(Math.abs(b.x-a.x)<1){
    const x=a.x+a.w+gapX/3+shift
    return roundedPath([{x:a.x+a.w,y:ay},{x,y:ay},{x,y:by},{x:b.x+b.w,y:by}])
  }
  const start={x:forward?a.x+a.w:a.x,y:ay+shift},end={x:forward?b.x:b.x+b.w,y:by+shift}
  const exit=forward?a.x+a.w+gapX/2:a.x-gapX/2
  const enter=forward?b.x-gapX/2:b.x+b.w+gapX/2
  if(Math.abs(enter-exit)<gapX){
    const mid=(exit+enter)/2+shift
    return roundedPath([start,{x:mid,y:start.y},{x:mid,y:end.y},end])
  }
  const channel=(ay<=by?b.y-gapY/2:b.y+b.h+gapY/2)+shift
  return roundedPath([start,{x:exit+shift,y:start.y},{x:exit+shift,y:channel},{x:enter+shift,y:channel},{x:enter+shift,y:end.y},end])
}

function routeEdges(edges,position,route,gapX,gapY){
  const lanes=new Map()
  return edges.map(edge=>{
    const a=position.get(edge.from),b=position.get(edge.to)
    if(!a||!b)return null
    // Parallel edges leaving the same card get small offsets instead of overlapping.
    const used=lanes.get(edge.from)||0
    lanes.set(edge.from,used+1)
    const lane=used===0?0:(used%2?1:-1)*Math.ceil(used/2)
    return {...edge,...route(a,b,gapX,gapY,Math.max(-3,Math.min(3,lane)))}
  }).filter(Boolean)
}

function hierarchyLayout(graph,{perRow:columns}={}){
  const layers=graph.layers.slice()
  const grouped=new Map(layers.map(layer=>[layer.id,[]]))
  for(const node of graph.nodes){
    const bucket=grouped.get(node.layer)||grouped.get(layers[0]?.id)
    if(bucket)bucket.push(node)
  }
  const perRow=Math.max(2,Math.min(6,columns||3)),nodeWidth=208,nodeHeight=56,gapX=34,gapY=30,left=56,right=56,top=36
  let y=top
  const bands=[],position=new Map()
  for(const layer of layers){
    const list=grouped.get(layer.id)||[]
    const rows=Math.max(1,Math.ceil(list.length/perRow))
    const bandHeight=46+rows*(nodeHeight+gapY)-gapY+20
    bands.push({...layer,y,height:bandHeight,count:list.length})
    list.forEach((node,index)=>{
      const column=index%perRow,row=Math.floor(index/perRow)
      position.set(node.id,{...node,layer:layer.id,x:left+column*(nodeWidth+gapX),y:y+46+row*(nodeHeight+gapY),w:nodeWidth,h:nodeHeight})
    })
    y+=bandHeight+22
  }
  const width=left+perRow*(nodeWidth+gapX)-gapX+right
  const height=y+14
  const edges=routeEdges(graph.edges,position,verticalRoute,gapX,gapY)
  return {width,height,nodes:[...position.values()],edges,layers,bands,nodeWidth,nodeHeight,kind:'hierarchy'}
}

const textWidth=(value,size=11.5)=>[...String(value)].reduce((sum,char)=>sum+(char.charCodeAt(0)>255?size:size*.58),0)
const clip=(value,max)=>{
  let out='',width=0
  for(const char of String(value||'')){
    width+=char.charCodeAt(0)>255?2:1
    if(width>max)return out+'…'
    out+=char
  }
  return out
}
const KIND_GLYPH={event:'E',resource:'R',state:'S',service:'Sv',command:'Cm',ui:'UI',data:'D',class:'C',interface:'I',enum:'En',record:'Rc',component:'Co',external:'?',other:'·'}

function GraphSvg({layout,selected,onSelect}){
  const {width,height,nodes,edges,kind}=layout
  const related=new Set(selected?[selected,...edges.filter(edge=>edge.from===selected||edge.to===selected).flatMap(edge=>[edge.from,edge.to])]:[])
  const showLabels=edges.length<=30
  const ordered=selected?[...edges.filter(edge=>edge.from!==selected&&edge.to!==selected),...edges.filter(edge=>edge.from===selected||edge.to===selected)]:edges
  return h('svg',{className:'dd-net-svg'+(selected?' focus':''),width,height,viewBox:`0 0 ${width} ${height}`,role:'img','aria-label':layout.label||(kind==='hierarchy'?'代码结构分层网络':'数据流网络')},
    h('defs',null,
      h('pattern',{id:'dd-net-grid',width:22,height:22,patternUnits:'userSpaceOnUse'},h('circle',{cx:1,cy:1,r:1,className:'dd-net-dot'})),
      h('marker',{id:'dd-net-arrow',viewBox:'0 0 10 10',markerWidth:7,markerHeight:7,refX:8.6,refY:5,orient:'auto-start-reverse',markerUnits:'userSpaceOnUse'},h('path',{d:'M0,1 L9,5 L0,9 Z',className:'dd-net-arrowHead'})),
      h('marker',{id:'dd-net-arrow-hot',viewBox:'0 0 10 10',markerWidth:8,markerHeight:8,refX:8.6,refY:5,orient:'auto-start-reverse',markerUnits:'userSpaceOnUse'},h('path',{d:'M0,1 L9,5 L0,9 Z',className:'dd-net-arrowHead hot'}))),
    h('rect',{width,height,className:'dd-net-bg',fill:'url(#dd-net-grid)'}),
    kind==='hierarchy'?layout.bands.map((band,index)=>{
      const labelWidth=textWidth(band.label,11.5)+22
      const count=band.count+' 个',countWidth=textWidth(count,10.5)+16
      return h('g',{key:band.id,className:'dd-net-band','data-tone':index%5},
        h('rect',{x:24,y:band.y,width:width-48,height:band.height,rx:14,className:'dd-net-bandRect'}),
        h('rect',{x:38,y:band.y+12,width:labelWidth,height:22,rx:11,className:'dd-net-bandPill'}),
        h('text',{x:49,y:band.y+27,className:'dd-net-bandLabel'},band.label),
        h('rect',{x:width-38-countWidth,y:band.y+13,width:countWidth,height:20,rx:10,className:'dd-net-bandCountPill'}),
        h('text',{x:width-38-countWidth/2,y:band.y+27,textAnchor:'middle',className:'dd-net-bandCount'},count))
    }):
      layout.lanes.map((lane,index)=>h('g',{key:lane,className:'dd-net-lane','data-tone':index%5},
        h('rect',{x:layout.left+index*(layout.nodeWidth+88)-24,y:28,width:layout.nodeWidth+48,height:height-70,rx:16,className:'dd-net-laneRect'}),
        h('text',{x:layout.left+index*(layout.nodeWidth+88)-8,y:54,className:'dd-net-laneLabel'},lane))),
    ...ordered.map(edge=>{
      const hot=selected&&(edge.from===selected||edge.to===selected)
      return h('path',{key:'e'+edge.from+'>'+edge.to+'>'+(edge.label||''),className:'dd-net-edge'+(edge.variant==='dashed'?' dashed':'')+(hot?' hot':''),d:edge.d,markerEnd:hot?'url(#dd-net-arrow-hot)':'url(#dd-net-arrow)'})
    }),
    ...ordered.map(edge=>{
      const hot=selected&&(edge.from===selected||edge.to===selected)
      if(!edge.label||(selected?!hot:!showLabels))return null
      const label=clip(edge.label,16),labelWidth=textWidth(label,10)+14
      return h('g',{key:'l'+edge.from+'>'+edge.to+'>'+edge.label,className:'dd-net-edgeLabel'+(hot?' hot':''),transform:`translate(${edge.labelPoint.x},${edge.labelPoint.y})`},
        h('rect',{x:-labelWidth/2,y:-9,width:labelWidth,height:18,rx:9}),
        h('text',{textAnchor:'middle',dy:3.5},label))
    }),
    ...nodes.map(node=>{
      const color=colorOf(node.kind),glyph=KIND_GLYPH[kindOf(node.kind)]||KIND_GLYPH.other
      const sub=[kindLabel(node.kind),node.description].filter(Boolean).join(' · ')
      return h('g',{key:node.id,transform:`translate(${node.x},${node.y})`,className:'dd-net-node'+(selected===node.id?' on':'')+(selected&&!related.has(node.id)?' dim':''),'data-kind':kindOf(node.kind),style:{'--node':color},
        onClick:event=>{event.stopPropagation();onSelect(node.id)},role:'button',tabIndex:0,'aria-label':node.label+'，'+kindLabel(node.kind),
        onKeyDown:event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();onSelect(node.id)}}},
        h('title',null,node.label+(node.description?'\n'+node.description:'')),
        h('rect',{width:node.w,height:node.h,rx:11,className:'dd-net-nodeRect'}),
        h('rect',{x:10,y:12,width:32,height:32,rx:8,className:'dd-net-glyphBox'}),
        h('text',{x:26,y:32.5,textAnchor:'middle',className:'dd-net-glyph'},glyph),
        h('text',{x:52,y:25,className:'dd-net-nodeTitle'},clip(node.label,20)),
        h('text',{x:52,y:42,className:'dd-net-nodeKind'},clip(sub,24)))
    }))
}

function NetworkCanvas({layout,onSelect,selected,fit:fitMode}){
  const viewport=useRef(null),drag=useRef(null),frame=useRef(0),touched=useRef(false),suppress=useRef(false)
  const [view,setView]=useState({x:0,y:0,scale:1})
  const viewRef=useRef(view)
  viewRef.current=view
  const fit=()=>{
    const element=viewport.current
    if(!element)return
    const rect=element.getBoundingClientRect()
    if(!rect.width||!rect.height)return
    // Width fit keeps tall layered maps readable: the top band shows first and the rest is a drag away.
    const byWidth=fitMode==='width'&&layout.height*rect.width/(layout.width+40)>rect.height+40
    const scale=Math.max(.35,Math.min(1.15,byWidth?rect.width/(layout.width+40):Math.min(rect.width/(layout.width+40),rect.height/(layout.height+40))))
    setView({x:(rect.width-layout.width*scale)/2,y:byWidth?12:(rect.height-layout.height*scale)/2,scale})
  }
  const reset=()=>{touched.current=false;fit()}
  useLayoutEffect(()=>{touched.current=false;fit()},[layout.width,layout.height])
  useEffect(()=>{
    const element=viewport.current
    if(!element||typeof ResizeObserver!=='function')return
    // Refit on resize only until the user has panned or zoomed.
    const observer=new ResizeObserver(()=>{if(!touched.current)fit()})
    observer.observe(element)
    return()=>observer.disconnect()
  },[layout.width,layout.height,fitMode])
  useEffect(()=>()=>cancelAnimationFrame(frame.current),[])
  // Keeps the map at least partly on screen so a fast drag cannot lose it.
  const clamp=(next,rect)=>{
    const w=layout.width*next.scale,hgt=layout.height*next.scale,margin=80
    return {...next,x:Math.min(rect.width-margin,Math.max(margin-w,next.x)),y:Math.min(rect.height-margin,Math.max(margin-hgt,next.y))}
  }
  const zoomAt=(factor,px,py)=>{
    const element=viewport.current
    if(!element)return
    const rect=element.getBoundingClientRect()
    touched.current=true
    setView(value=>{
      const next=Math.max(.35,Math.min(2.6,value.scale*factor))
      return clamp({scale:next,x:px-(px-value.x)*(next/value.scale),y:py-(py-value.y)*(next/value.scale)},rect)
    })
  }
  useEffect(()=>{
    const element=viewport.current
    if(!element)return
    const wheel=event=>{
      event.preventDefault()
      const rect=element.getBoundingClientRect()
      zoomAt(event.deltaY<0?1.12:1/1.12,event.clientX-rect.left,event.clientY-rect.top)
    }
    element.addEventListener('wheel',wheel,{passive:false})
    return()=>element.removeEventListener('wheel',wheel)
  },[layout.width,layout.height])
  const zoom=factor=>{
    const rect=viewport.current?.getBoundingClientRect()
    zoomAt(factor,(rect?.width||0)/2,(rect?.height||0)/2)
  }
  const end=event=>{
    const state=drag.current
    drag.current=null
    if(state?.moved){
      suppress.current=true
      try{event.currentTarget.releasePointerCapture?.(state.id)}catch{}
    }
  }
  return h('div',{className:'dd-net-canvas'},
    h('div',{ref:viewport,className:'dd-net-viewport',
      onPointerDown:event=>{
        if(event.button!==0)return
        suppress.current=false
        const current=viewRef.current
        drag.current={id:event.pointerId,x:event.clientX,y:event.clientY,ox:current.x,oy:current.y,moved:false}
      },
      onPointerMove:event=>{
        const state=drag.current
        if(!state||state.id!==event.pointerId)return
        const dx=event.clientX-state.x,dy=event.clientY-state.y
        if(!state.moved){
          // A small threshold keeps clicks on cards working.
          if(Math.hypot(dx,dy)<4)return
          state.moved=true
          touched.current=true
          try{event.currentTarget.setPointerCapture(event.pointerId)}catch{}
        }
        const rect=event.currentTarget.getBoundingClientRect()
        const target={x:state.ox+dx,y:state.oy+dy}
        cancelAnimationFrame(frame.current)
        frame.current=requestAnimationFrame(()=>setView(value=>clamp({...value,...target},rect)))
      },
      onPointerUp:end,onPointerCancel:end,onLostPointerCapture:()=>{if(drag.current?.moved){drag.current=null;suppress.current=true}},
      onClickCapture:event=>{if(suppress.current){suppress.current=false;event.stopPropagation();event.preventDefault()}},
      onClick:()=>{if(selected)onSelect(null)}},
      h('div',{className:'dd-net-stage',style:{transform:`translate(${view.x}px,${view.y}px) scale(${view.scale})`}},
        h(GraphSvg,{layout,selected,onSelect}))),
    h('div',{className:'dd-net-zoom'},btn('＋',()=>zoom(1.18),false,false,{'aria-label':'放大'}),btn('－',()=>zoom(1/1.18),false,false,{'aria-label':'缩小'}),btn('适应',reset),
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
    graph&&h('span',{className:'dd-net-cache'},'AI 生成 · 缓存于 '+(latest.savedAt?stamp(latest.savedAt):'本次会话')),
    btn('刷新结果',()=>refreshAI?.(),false,busy),
    btn(graph?'重新生成':'生成'+label,generate,true,busy))
  if(empty)return box('dd-network',header,
    box('dd-net-empty',
      box('dd-net-emptyArt',h('i'),h('i'),h('i'),h('i')),
      h('h3',null,'还没有'+label+'缓存'),
      h('p',null,'点击「生成'+label+'」会把当前工程、设计文档、逻辑结构参考和已解析机制交给 AI；AI 写回后缓存在本工程，直到下一次重新生成。'),
      box('dd-net-emptyActions',btn('刷新结果',()=>refreshAI?.(),false,busy),btn('生成'+label,generate,true,busy)),
      hint('缓存保存在工程的 AI 结果记录里，刷新页面或重开工程仍会显示；设计或代码变化不会自动清除，需要手动重新生成。')))
  return box('dd-network',header,h(GraphExplorer,{graph,kind:kind==='hierarchy'?'hierarchy':'dataflow',label,fit:kind==='hierarchy'?'width':undefined,perRow:kind==='hierarchy'?(graph.nodes.length>40?4:3):undefined}))
}
