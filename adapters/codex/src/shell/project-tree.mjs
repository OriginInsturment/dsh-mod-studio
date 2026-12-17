import {useState,useEffect,useMemo,useRef,useLayoutEffect} from 'react'
import {studioElement as h} from '../client-bridge.mjs'

export const isArtFile=p=>/\.(?:tscn|tres|scn|res|anim|gdshader|gdshaderinc|svg|png|webp|jpe?g|wav|mp3|ogg|ttf|otf|woff2?|atlas|skel|spine-json|spine-binary)$/i.test(p)
export const parentOf=p=>p.slice(0,Math.max(0,p.lastIndexOf('/')))
const safe=p=>typeof p==='string'&&p.length<=2048&&p.split('/').every(s=>s&&!s.startsWith('.')&&!/[\\:\x00-\x1f]/.test(s))
const isDir=n=>n.children!==undefined
const compare=(a,b)=>Number(isDir(b))-Number(isDir(a))||a.name.localeCompare(b.name,'zh',{numeric:true})
export function makeTree(kind,files,dirs=[]){
 const root={path:'',name:'res://',children:[],count:0,level:1}
 const index=new Map([['',root]])
 function ensure(path){
  let node=root
  if(!path)return node
  for(const name of path.split('/')){
   const key=node.path?node.path+'/'+name:name
   if(!index.has(key)){
    const child={path:key,name,children:[],count:0,parent:node.path,level:node.level+1}
    index.set(key,child);node.children.push(child)
   }
   node=index.get(key)
  }
  return node
 }
 for(const d of dirs)if(safe(d))ensure(d)
 const paths=new Set()
 for(const f of files){
   const p=f?.path
   if(!safe(p)||paths.has(p)||isArtFile(p)!==(kind==='art'))continue
   paths.add(p)
   let node=ensure(parentOf(p))
   node.children.push({path:p,name:p.split('/').at(-1),parent:node.path,level:node.level+1,file:f})
   while(node){node.count++;node=index.get(node.parent)}
 }
 for(const node of index.values())node.children.sort(compare)
 return {root,index,paths}
}
const shapes={
 prev:'M15 5l-7 7 7 7',next:'M9 5l7 7-7 7',up:'M12 20V4m-7 7 7-7 7 7',fold:'M6 4h14v14M3 8h13v13H3zM6 14h7',
 locate:'M12 2v5m0 10v5M2 12h5m10 0h5M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0',
 search:'M18 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M16 16l5 5',
 folder:'M2 6q0-2 2-2h6l3 3h7q2 0 2 2v9q0 2-2 2H4q-2 0-2-2z',
 open:'M2 17V6q0-2 2-2h6l3 3h6v3M2 19l3-9h17l-3 9z',
 code:'M8 6l-6 6 6 6m8-12 6 6-6 6m-3-15-2 18',
 image:'M3 4h18v16H3zM3 16l6-6 5 5 3-3 4 4M16 8h1',
 sound:'M9 17V5l11-2v13M9 17a3 2.5 0 1 1-6 0 3 2.5 0 1 1 6 0m11-1a3 2.5 0 1 1-6 0 3 2.5 0 1 1 6 0',
 scene:'M12 3l9 5-9 5-9-5zM3 8v9l9 5 9-5V8M12 13v9',
 file:'M5 3h9l5 5v13H5zM14 3v6h5M8 14h8M8 17h5',
 close:'M6 6l12 12M18 6L6 18'
}
const glyph=key=>h('svg',{viewBox:'0 0 24 24',width:16,height:16,'aria-hidden':true,className:'fs-'+key},
 h('path',{d:shapes[key],fill:'none',stroke:'currentColor',strokeWidth:1.8,strokeLinecap:'round',strokeLinejoin:'round'}))
const icon=p=>/\.(png|webp|jpe?g|svg)$/i.test(p)?'image':/\.(wav|ogg|mp3)$/i.test(p)?'sound':/\.(cs|gd)$/i.test(p)?'code':isArtFile(p)?'scene':'file'
const ancestors=p=>{const a=[''];for(let i=0;i<p.length;i++)if(p[i]==='/')a.push(p.slice(0,i));return a}
export function ProjectTree({kind,files,dirs=[],folder='',selected='',onFile,onFolder,onContextFolder,onContextFile,view,disabled,query,onQuery,onReveal,placeholder,children}){
 const key='tree:'+kind,title=kind==='art'?'美术文件':'代码文件'
 const memo=view?.[key]
 const [local,search]=useState(memo?.query||''),term=(query??local).trim().toLowerCase()
 const changeQuery=onQuery||search
 const [opened,expand]=useState(()=>new Set(memo?.opened||['','Scripts']))
 const [history,travel]=useState(()=>memo?.history||{back:[],next:[]})
 const [cap,more]=useState(300)
 const scroller=useRef(null)
 const {root,index,paths}=useMemo(()=>makeTree(kind,files,dirs),[kind,files,dirs])
 const location=(paths.has(selected)||(selected&&onReveal))?selected:index.has(folder)?folder:''
 const parent=parentOf(location)
 const current=location===selected?parentOf(location):location
 const navigate=(p,record=true)=>{
   if(disabled||!paths.has(p)&&!index.has(p))return
   if(term&&!paths.has(p)&&!p.toLowerCase().includes(term))changeQuery('')
   if(record&&p!==location)travel({back:[...history.back,location].slice(-50),next:[]})
   expand(prev=>new Set([...prev,...ancestors(p),...(index.has(p)?[p]:[])]))
   if(paths.has(p))onFile(p)
   else onFolder(p)
 }
 const visit=direction=>{
   const opposite=direction==='back'?'next':'back'
   const stack=history[direction].filter(x=>index.has(x)||paths.has(x))
   if(!stack.length)return
   travel({[opposite]:[...history[opposite],location].slice(-50),[direction]:stack.slice(0,-1)})
   navigate(stack.at(-1),false)
 }
 const reveal=()=>{
   if(onReveal)onReveal()
   else if(term)changeQuery('')
   expand(prev=>new Set([...prev,...ancestors(location),current]))
   if(cursor>=0)setStart(Math.max(0,cursor-80))
   requestAnimationFrame(()=>scroller.current?.querySelector('[aria-selected=true]')?.scrollIntoView({block:'nearest'}))
 }
 useEffect(()=>{if(view)view[key]={opened:[...opened],history,query:local}},[opened,history,local,view,key])
 useEffect(()=>{more(300)},[term])
 useLayoutEffect(()=>{
   if(!location)return
   expand(prev=>new Set([...prev,...ancestors(location),current]))
 },[location])
 const rows=useMemo(()=>{
   const result=[]
   function add(node){
    if(!isDir(node)){
      if(!term||query!==undefined||node.path.toLowerCase().includes(term))result.push(node)
      return
    }
    const start=result.length
    result.push(node)
    if(term||opened.has(node.path))for(const child of node.children)add(child)
    if(term&&node.path&&start+1===result.length&&!node.path.toLowerCase().includes(term))result.pop()
   }
   add(root)
   return result
 },[root,opened,term,query])
 const cursor=rows.findIndex(n=>n.path===location)
 const [start,setStart]=useState(0)
 useLayoutEffect(()=>{
   if(cursor>=0&&(cursor<start||cursor>=start+cap))setStart(Math.max(0,cursor-80))
   else if(start>=rows.length)setStart(0)
 },[cursor,cap,rows.length])
 useLayoutEffect(()=>{
   if(term||!location||!scroller.current)return
   const el=scroller.current.querySelector('[aria-selected=true]')
   if(el){
    const pane=scroller.current
    const a=el.getBoundingClientRect(),b=pane.getBoundingClientRect()
    if(a.top<b.top||a.bottom>b.bottom)pane.scrollTop+=a.top-b.top-pane.clientHeight/3
   }
 },[location,start,term])
 const toggle=p=>{
  if(term)return
  expand(prev=>{const next=new Set(prev);if(next.has(p))next.delete(p);else next.add(p);return next})
 }
 const action=(name,icon,fn,off=false)=>h('button',{type:'button',title:name,'aria-label':name,onClick:fn,disabled:disabled||off},glyph(icon))
 const focus=p=>requestAnimationFrame(()=>{
   const target=[...scroller.current?.querySelectorAll('[role=treeitem]')||[]].find(el=>el.dataset.path===p)
   target?.focus()
 })
 const keydown=(e,node,idx)=>{
   const k=e.key,dir=isDir(node),open=term||opened.has(node.path)
   if(!['ArrowDown','ArrowUp','ArrowLeft','ArrowRight','Home','End'].includes(k))return
   e.preventDefault()
   if(k==='ArrowRight'&&dir&&!open)return toggle(node.path)
   if(k==='ArrowLeft'&&dir&&open&&!term)return toggle(node.path)
   if(k==='ArrowLeft'){
    const i=rows.findIndex(n=>n.path===node.parent)
    if(i<0)return
    if(i<start)setStart(Math.max(0,i-80))
    return focus(node.parent)
   }
   if(k==='ArrowRight'&&(!dir||!node.children.length))return
   const i=k==='Home'?0:k==='End'?rows.length-1:k==='ArrowUp'?idx-1:idx+1
   if(!rows[i])return
   if(i<start||i>=start+cap)setStart(Math.max(0,i-80))
   focus(rows[i].path)
 }
 const render=(node,i)=>{
  const dir=isDir(node),open=!!term||opened.has(node.path),has=dir&&node.children.length>0
  const context=dir?onContextFolder:onContextFile
  return h('div',{key:node.path,className:'fs-row','data-path':node.path,style:{'--depth':node.level-1}},
   h('button',{type:'button',role:'treeitem','aria-level':node.level,'aria-selected':location===node.path,'aria-expanded':has?open:undefined,
    disabled,'data-path':node.path,'aria-label':(dir?'目录 ':'文件 ')+(node.path||'res://'),title:'res://'+node.path,
    onClick:e=>{if(has&&e.target.closest('.fs-caret')&&!term)toggle(node.path);else navigate(node.path)},
    onContextMenu:e=>{if(context){e.preventDefault();context(node.path)}},onKeyDown:e=>keydown(e,node,i+start)},
    h('span',{className:'fs-caret','aria-hidden':true},has?(open?'▾':'▸'):''),
    glyph(dir?(open?'open':'folder'):icon(node.path)),
    h('span',{className:'fs-label'},node.name),dir&&h('small',null,node.count)))
 }
 return h('div',{className:'folder-tree fs-browser','data-kind':kind},
   h('div',{className:'fs-toolbar'},h('strong',null,title),
    action('后退','prev',()=>visit('back'),!history.back.some(x=>paths.has(x)||index.has(x))),
    action('前进','next',()=>visit('next'),!history.next.some(x=>paths.has(x)||index.has(x))),
    action('上一级','up',()=>navigate(parent),!location),
    action('定位当前文件','locate',reveal,!location),
    action('折叠全部','fold',()=>{changeQuery('');expand(new Set(['']));setStart(0);more(300)})),
   h('code',{className:'fs-path',title:'res://'+location,dir:'rtl'},h('bdi',{dir:'ltr'},'res://'+location)),
   h('div',{className:'fs-query'},glyph('search'),h('input',{type:'search',disabled,placeholder:placeholder||'筛选文件或目录','aria-label':placeholder||'筛选文件或目录',value:query??local,onChange:e=>{changeQuery(e.target.value);setStart(0)}}),
      term&&action('清除文件筛选','close',()=>changeQuery(''))),
   children,
   h('div',{className:'fs-scroll',role:'tree',ref:scroller,'aria-label':title},
    start>0&&h('button',{type:'button',disabled,onClick:()=>setStart(Math.max(0,start-300))},'显示上方条目'),
    ...rows.slice(start,start+cap).map(render),
    rows.length>start+cap&&h('button',{type:'button',disabled,onClick:()=>more(cap+300)},'显示更多 · '+(rows.length-start-cap)),
    rows.length<=1&&term&&h('small',null,'没有匹配的文件')))
}
