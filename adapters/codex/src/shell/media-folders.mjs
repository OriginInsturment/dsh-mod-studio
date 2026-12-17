import {useState,Fragment} from 'react'
import {h,btn,input,select,hint} from './design-ui.mjs'
import {PI} from './prototype.mjs'
import {validFile} from './import-model.mjs'

const baseFolders=['images','audio/music','audio/sfx','scenes','resources','animations','shaders']
export function directoryTree(data,mod){
 const dirs=new Set([''])
 const add=p=>{
   const parts=p.split('/')
   let current=''
   for(const part of parts){
     current=(current?current+'/':'')+part
     dirs.add(current)
   }
 }
 const defaults=baseFolders.map(p=>mod+'/'+p)
 for(const d of defaults)add(d)
 for(const file of data?.files||[]){
   if(file.path.includes('/'))add(file.path.slice(0,file.path.lastIndexOf('/')))
 }
 for(const d of data?.dirs||[])if(defaults.some(p=>d===p||d.startsWith(p+'/')))add(d)
 return dirs
}
export function writableFolder(mod,folder){
 const parts=folder.split('/')
 return parts[0]===mod&&parts.length<=12&&parts.slice(2).join('/').length<=140&&baseFolders.some(p=>folder===mod+'/'+p||folder.startsWith(mod+'/'+p+'/'))&&
  parts.slice(1).every(p=>validFile(p)&&!p.includes('.')&&p.length<=60)
}
export function Folders({data,mod,folder,choose,save,disabled}){
 const [adding,set]=useState(false),[name,edit]=useState('')
 const parts=folder?folder.split('/'):[]
 const dirs=directoryTree(data,mod),prefix=folder?folder+'/':''
 const direct=[...dirs].filter(s=>s&&s.startsWith(prefix)&&!s.slice(prefix.length).includes('/')).sort((a,b)=>a.localeCompare(b))
 const counts=new Map()
 for(const file of data?.files||[]){
  if(!file.path.startsWith(prefix))continue
  const d=prefix+file.path.slice(prefix.length).split('/')[0]
  if(d!==file.path)counts.set(d,(counts.get(d)||0)+1)
 }
 const canCreate=writableFolder(mod,folder)&&parts.length<12
 return h('section',{className:'mg-browser'},
   h('div',{className:'mg-breadcrumb'},
     btn('工程根目录',()=>choose(''),false,disabled),
     ...parts.map((p,i)=>h(Fragment,{key:i},h('span',null,'/'),btn(p,()=>choose(parts.slice(0,i+1).join('/')),false,disabled))),
     canCreate&&btn('新建目录',()=>set(!adding),false,disabled,{'aria-expanded':adding})),
   adding&&canCreate&&h('div',{className:'mg-edit'},
     input('目录名称',name,edit,{maxLength:60,disabled,placeholder:'输入新目录名，例如 首领战'}),
     btn('创建目录',()=>save({op:'folder',parent:folder,name:name.trim()}),true,disabled||!name.trim()),
     hint('将创建 res://'+folder+'/'+name.trim()+'/，含不存在的上级目录。')),
   direct.length>0&&h('div',{className:'mg-folders'},...direct.map(d=>
     h('button',{key:d,type:'button',disabled,title:'res://'+d,'aria-label':'进入目录 '+d,onClick:()=>choose(d)},
       h(PI,{name:'folder',size:17}),h('span',null,d.slice(prefix.length)),
       h('small',null,data?.dirs?.includes(d)?counts.get(d)||0:'待建')))),
   hint(writableFolder(mod,folder)?'仅显示本层文件。导入时会为同类文件预选当前目录。':'按实际目录浏览。进入 '+mod+' 下的素材目录可新建子目录；「待建」会在写入时创建。'))
}
export function Groups({data,groupId,choose,save,disabled}){
 const [mode,set]=useState(''),[name,edit]=useState(''),[query,find]=useState(''),[picked,selectPaths]=useState([])
 const groups=data?.groups||[],active=groups.find(g=>g.id===groupId)
 const known=new Set(data?.files.filter(f=>f.digest).map(f=>f.path))
 const members=new Set(active?.paths||[])
 const adding=mode==='add'
 const candidates=(adding?[...known].filter(p=>!members.has(p)):[...members]).filter(p=>p.toLowerCase().includes(query.toLowerCase().trim()))
 const [count,limit]=useState(50)
 function act(v){set(v);edit(v==='rename'?active.name:'');selectPaths([]);find('');limit(50)}
 const submit=async args=>{if(await save({...args,id:active?.id}))act('')}
 if(data?.collectionsError)return h('p',{role:'alert'},data.collectionsError)
 return h('section',{className:'mg-browser'},
   h('div',{className:'mg-edit'},
    h('strong',null,'自定义分组'),
    groups.length>0&&select('当前分组',active?.id||'',['',...groups.map(g=>g.id)],v=>{if(!disabled){act('');choose(v)}},v=>{const g=groups.find(g=>g.id===v);return g?g.name+' · '+g.paths.length:'全部素材'}),
    btn('新建分组',()=>act('create'),false,disabled),
    active&&btn('添加素材',()=>act('add'),true,disabled),
    active&&btn('移出素材',()=>act('remove'),false,disabled||!members.size),
    active&&btn('改名',()=>act('rename'),false,disabled),
    active&&btn('删除分组',()=>act('delete'),false,disabled)),
   !mode&&hint('同一文件可加入多个分组。仅记录归属，不移动原件或修改引用。'),
   ['create','rename'].includes(mode)&&h('div',{className:'mg-edit'},
    input('分组名称',name,edit,{maxLength:60,disabled,placeholder:'例如 夜暗 · 能量表盘'}),
    btn(mode==='rename'?'保存名称':'创建分组',()=>submit({op:mode,name:name.trim()}),true,disabled||!name.trim()),
    btn('取消',()=>act(''),false,disabled)),
   mode==='delete'&&active&&h('div',{className:'mg-edit'},h('span',null,'只删除分组「'+active.name+'」，不删除文件。'),
    btn('确认删除分组',()=>submit({op:mode}),true,disabled),btn('取消',()=>act(''),false,disabled)),
   active&&['add','remove'].includes(mode)&&h('div',{className:'mg-picker'},
     h('div',{className:'mg-edit'},input('筛选分组素材',query,v=>{find(v);limit(50)},{disabled,type:'search',placeholder:'搜索文件名或路径'}),
       btn('选中筛选结果',()=>selectPaths([...new Set([...picked,...candidates])]),false,disabled||!candidates.length||candidates.length>500),
       btn('清空',()=>selectPaths([]),false,disabled)),
     h('div',{className:'mg-options'},...candidates.slice(0,count).map(p=>h('label',{key:p},h('input',{type:'checkbox',checked:picked.includes(p),disabled,onChange:e=>selectPaths(e.target.checked?[...picked,p]:picked.filter(x=>x!==p))}),h('span',null,p+(known.has(p)?'':' · 待核对')))),
       candidates.length>count&&btn('显示更多',()=>limit(count+50),false,disabled),
       !candidates.length&&hint('没有匹配的素材。')),
     h('div',{className:'mg-edit'},btn((adding?'确认添加':'确认移出')+' · '+picked.length,()=>submit({op:mode,paths:picked}),true,disabled||!picked.length||picked.length>500),
       btn('取消',()=>act(''),false,disabled),hint('每次最多 500 项。'))),
   active&&[...members].some(p=>!known.has(p))&&hint('部分文件缺失或无法读取，可在「移出素材」中检查。'))
}
