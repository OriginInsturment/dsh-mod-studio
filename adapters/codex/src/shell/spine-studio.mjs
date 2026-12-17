import {useState,useEffect} from 'react'
import {h,btn,input,select} from './design-ui.mjs'

function pageIssue(page,file){
 if(!page.path)return '路径或格式不支持'
 if(!file||file.missing)return '缺少贴图或未索引'
 if(!file.digest)return '不可读或超过 16 MiB'
 return ''
}
function AtlasPage({page,file,issue,read}){
 const [src,show]=useState(''),[progress,report]=useState(0),[error,warn]=useState('')
 const [size,measure]=useState(),[query,filter]=useState(''),[chosen,choose]=useState(0)
 const [zoom,setZoom]=useState(false)
 useEffect(()=>{
  if(issue)return
  let live=true
  async function load(){
   const parts=[]
   let offset=0
   while(live){
    const r=await read({offset,pageDigest:file.digest})
    if(!live)return
    if(!Number.isSafeInteger(r.next)||r.next<=offset||r.next>file.size||r.done!==(r.next===file.size))throw Error('贴图分段不完整，请重新扫描。')
    parts.push(r.content)
    if(r.done){show('data:'+r.mime+';base64,'+parts.join(''));return}
    offset=r.next
    report(Math.round(offset/file.size*100))
   }
  }
  load().catch(e=>{if(live)warn(e.message)})
  return ()=>{live=false}
 },[file?.digest,issue])
 const matches=page.regions.map((r,i)=>({...r,i})).filter(r=>r.name.toLowerCase().includes(query.trim().toLowerCase()))
 const r=matches.find(r=>r.i===chosen)||matches[0]
 const valid=r?.width&&size&&r.x+r.width<=size[0]&&r.y+r.height<=size[1]
 const box=valid&&zoom?[r.x,r.y,r.width,r.height]:size&&[0,0,...size]
 const mismatch=size&&page.size&&size.join()!==page.size.join()
 return h('div',{className:'spine-grid'},
  h('section',null,
   h('div',{className:'spine-stage'},
    error||issue?h('span',{role:'alert'},error||issue):!src?'正在载入贴图 · '+progress+'%':
     !size?h('img',{src,alt:page.name,onLoad:e=>measure([e.target.naturalWidth,e.target.naturalHeight]),onError:()=>warn('当前宿主无法解码此贴图。')}):
      h('svg',{viewBox:box.join(' '),role:'img','aria-label':page.name+(valid?' · '+r.name:'')},
       h('svg',{x:box[0],y:box[1],width:box[2],height:box[3],viewBox:box.join(' '),overflow:'hidden'},
        h('image',{href:src,width:size[0],height:size[1]})),
       valid&&!zoom&&h('rect',{x:r.x,y:r.y,width:r.width,height:r.height,fill:'#76efd922',stroke:'#70ffe3',strokeWidth:2,vectorEffect:'non-scaling-stroke'}))),
   h('div',{className:'spine-bar'},
    h('span',null,size?'实际 '+size.join(' × '):page.name,mismatch&&' · 图集标注 '+page.size.join(' × ')+'，尺寸不符'),
    btn('整页',()=>setZoom(false),!zoom||!valid),btn('放大区域',()=>setZoom(true),zoom&&!!valid,!valid))),
  h('section',null,h('b',null,'区域 · '+matches.length+' / '+page.regions.length),
   input('筛选区域名称',query,s=>{filter(s);choose(-1)},{type:'search'}),
   matches.length?h('select',{size:9,'aria-label':'贴图区域',value:r.i,onChange:e=>choose(Number(e.target.value))},
    ...matches.map(m=>h('option',{key:m.i,value:m.i,title:m.name},m.name))):h('small',null,page.regions.length?'没有匹配区域。':'此页没有区域记录。'),
   r&&h('small',null,r.name,' · ',r.width?'坐标 '+r.x+', '+r.y+' · '+r.width+' × '+r.height+' · 旋转 '+r.angle+'°':'区域坐标或旋转角度无法识别。',size&&r.width&&!valid?' · 超出贴图范围。':'')))
}
export function SpineStudio({ctx,file,files,close}){
 const [info,set]=useState(),[error,warn]=useState(''),[page,pick]=useState(0)
 const projectRoot=ctx.state.root
 const read=extra=>ctx.api('b2-spine-read',{projectRoot,path:file.path,digest:file.digest,...extra})
 useEffect(()=>{
  let live=true
  set(null);warn('');pick(0)
  read().then(data=>{if(live)set(data)}).catch(e=>{if(live)warn(e.message)})
  return ()=>{live=false}
 },[file.path,file.digest,projectRoot])
 const pages=info?.pages||[]
 const targets=pages.map(p=>files.find(f=>f.path===p.path))
 const issues=pages.map((p,i)=>pageIssue(p,targets[i]))
 const s=info?.skeleton
 return h('div',{className:'spine-studio'},
  h('div',{className:'spine-bar'},h('b',null,file.path),btn('关闭',close)),
  error?h('div',{role:'alert'},error):!info?'正在核对图集与骨骼…':
  h('div',{className:'spine-body'},
   info.message?h('small',null,info.atlas+' · '+info.message):
    h('div',{className:'spine-bar'},h('b',null,'图集 · '+pages.length+' 页'+(issues.some(Boolean)?' · '+issues.filter(Boolean).length+' 页待核对':'')),
     select('图集页',String(page),pages.map((_,i)=>String(i)),v=>pick(Number(v)),(_,i)=>(i+1)+' · '+pages[i].name+(issues[i]?' · '+issues[i]:''))),
   pages[page]&&h(AtlasPage,{key:JSON.stringify([projectRoot,file.path,info.atlasDigest,page,targets[page]?.digest]),page:pages[page],file:targets[page],issue:issues[page],
    read:extra=>read({...extra,page,atlasDigest:info.atlasDigest})}),
   s&&h('section',{className:'spine-meta'},
    h('b',null,s.path+' · Spine '+(s.version||'版本未知')+' · 骨骼 '+s.bones+(s.slots==null?'':' · 插槽 '+s.slots)+' · 动画 '+s.total),
    !!s.total&&h('div',{className:'spine-clips'},...s.names.map((n,i)=>h('code',{key:i},n)),s.total>s.names.length&&'仅列前 512 项。')),
   ...info.notes.map((n,i)=>h('small',{key:i},n)),
   h('small',null,'按同目录同名文件配对。静态预览保留打包方向，未执行骨骼动画或验证运行时兼容性。')))
}
