import {useEffect,useState,useRef,Fragment} from 'react'
import {h,row,input,btn,select,hint} from './design-ui.mjs'
import {literalPattern} from './source-tools.mjs'

const kinds=['类','接口','抽象类','枚举']
const scopes=['当前文件','已打开','工程']
const check=(name,checked,change,disabled=false)=>h('label',null,h('input',{type:'checkbox',checked,onChange:e=>change(e.target.checked),disabled}),name)
const leaf=file=>file.split('/').at(-1)
export function SourceBatch({ctx,initial,files,dirs,opened,current,close,choose,folder}){
 const [mode,switchTo]=useState(initial.mode),[query,find]=useState(''),[exact,matchCase]=useState(false),[words,whole]=useState(false),[scope,range]=useState('工程')
 const [replacement,replace]=useState(''),[result,report]=useState([]),[picked,pick]=useState([]),[plan,preview]=useState(null)
 const [kind,type]=useState(kinds[0]),[name,rename]=useState(''),[ns,change]=useState(ctx.state.project.namespace||ctx.state.project.modId)
 const [err,warn]=useState(''),[busy,lock]=useState(false),[progress,setProgress]=useState('')
 const [from,origin]=useState(initial.folder||dirs[0]),[to,target]=useState(dirs.find(d=>d!==(initial.folder||dirs[0]))||dirs[0]),[edits,edit]=useState({})
 const stopped=useRef(false)
 const [searching,mark]=useState(false)
 useEffect(()=>()=>{stopped.current=true},[])
 useEffect(()=>{if(!from&&dirs.length){origin(dirs[0]);target(dirs[1]||dirs[0])}},[from,dirs])
 const api=(op,extra)=>ctx.api('source-ops-'+op,{projectRoot:ctx.state.root,...extra})
 const toggle=(p,on)=>{pick(list=>on?[...list,p]:list.filter(x=>x!==p));preview(null)}
 function clear(){preview(null);pick([]);report([]);warn('');setProgress('')}
 function update(fn){return v=>{clear();fn(v)}}
 const moving=mode==='合并脚本',creating=mode==='新建类型'
 const options=files.filter(f=>f.path.startsWith(from+'/')&&f.path.endsWith('.cs')&&!f.large&&f.origin==='手写')
 const destination=p=>edits[p]??((to||'')+p.slice(from.length))
 async function run(job){
  stopped.current=false;lock(true);mark(job===search);warn('')
  try{await job()}catch(e){warn(e.message)}finally{lock(false);mark(false)}
 }
 async function search(){
  clear()
  const selected=files.filter(f=>scope==='工程'||(scope==='当前文件'?f.path===current:opened.includes(f.path)))
  const pattern=literalPattern(query,exact,words)
  const found=[]
  for(const [i,f] of selected.entries()){
   if(stopped.current)break
   setProgress('读取 '+(i+1)+' / '+selected.length+' · '+f.path)
   try{
    let text=''
    if(f.large){
     let token,offset=0
     do{
      if(stopped.current)break
      const part=await api('part',{path:f.path,offset,token})
      text+=part.text
      setProgress(f.path+' · '+part.next+' / '+part.size+' 字节')
      if(part.next===part.size)break
      if(part.next<=offset)throw Error('未能完整读取。')
      token=part.token;offset=part.next
     }while(true)
    }else text=(await ctx.api('project-file-read',{projectRoot:ctx.state.root,path:f.path})).text
    if(stopped.current)break
    const hits=[]
    let count=0
    for(const [n,line] of text.split(/\r\n?|\n/).entries()){
     pattern.lastIndex=0
     const hit=pattern.exec(line)
     if(hit){
      count++
      if(hits.length<40)hits.push({line:n+1,text:line.slice(Math.max(hit.index-45,0),hit.index+110)})
     }
    }
    if(count)found.push({file:f.path,hits,count,hash:f.fingerprint,writable:f.origin==='手写'&&!f.large&&f.path.startsWith('Scripts/')&&f.path.endsWith('.cs')})
   }catch(e){found.push({file:f.path,error:e.message})}
  }
  setProgress(stopped.current?'查找已取消，结果不完整。':'已检查 '+selected.length+' 项，命中或读取异常 '+found.length+' 项。每文件展示前 40 行，替换针对所有命中。')
  report(stopped.current?[]:found)
 }
 async function inspect(){
  preview(null)
  if(moving&&(!to||to===from||to.startsWith(from+'/')))throw Error('请选择不同于当前目录且不在其下的目标。')
  const params=creating?{operation:'new',folder:from,name,kind,namespace:ns}:moving?
    {operation:'move',targets:picked.map(file=>({file,destination:destination(file)}))}:
    {operation:'replace',query,exact,words,replacement,targets:result.filter(x=>picked.includes(x.file)).map(({file,hash})=>({file,hash}))}
  const data=await api('refactor',params)
  preview({...data,params})
 }
 async function apply(){
  if(ctx.isCurrentProject?.()===false)return
  await api('refactor',{...plan.params,confirm:true,preview:plan.stamp})
  preview(null)
  await ctx.rescan()
  choose(plan.changes.find(c=>c.after!=null&&c.file.endsWith('.cs'))?.file)
  close()
 }
 const dirsSelect=dirs.length?select('脚本目录',from,dirs,update(v=>{origin(v);edit({})})):hint('请先新建 Scripts 目录')
 return h(ctx.Modal,{title:'工程文件操作',wide:true,onClose:()=>!busy&&close()},
  h('fieldset',{className:'ms2-form source-edits',style:{border:0,minWidth:0},disabled:busy},
   row(...['查找替换','新建类型','合并脚本'].map(m=>btn(m,()=>{clear();switchTo(m)},mode===m,false,{key:m})),btn('关闭',close)),
   creating?h(Fragment,null,btn('新建子目录',()=>{close();folder(from||'')}),dirsSelect,row(select('类型',kind,kinds,update(type)),input('类型名称',name,update(rename))),
    input('声明命名空间',ns,update(change)),hint('创建手写 C# 骨架，不实现游戏逻辑。是否参与编译仍需核对工程配置。')):
   moving?h(Fragment,null,hint('移动选定脚本至现有目录，保留声明及未选文件。子目录需先建好，冲突项请改目标名或取消勾选。'),
    row(dirsSelect,hint('移入'),select('目标目录',to,dirs,update(v=>{target(v);edit({})}))),
    ...options.map(f=>h('div',{key:f.path},check(f.path,picked.includes(f.path),v=>toggle(f.path,v)),
      input('目标 · '+leaf(f.path),destination(f.path),v=>{preview(null);edit({...edits,[f.path]:v})}))),
    !options.length&&hint('没有已索引的小型手写脚本。')):
    h(Fragment,null,row(select('查找范围',scope,scopes,update(range)),input('查找文本',query,update(find)),check('区分大小写',exact,update(matchCase)),check('全词',words,update(whole)),btn('查找',()=>run(search),false,!query)),
      input('替换为，留空删除命中文本',replacement,v=>{preview(null);replace(v)}),hint(progress),
      ...result.map(x=>h('details',{key:x.file,open:true},h('summary',null,x.file+' · '+(x.error||x.count+' 行')),
        x.error?null:x.writable?check('替换此文件的全部命中',picked.includes(x.file),v=>toggle(x.file,v)):hint('只读'),
        ...(x.hits||[]).map(y=>h('div',{key:y.line},btn('L'+y.line,()=>{choose(x.file,y.line);close()}),h('code',null,y.text)))))),
   err&&h('p',{role:'alert'},err),
   btn('预览文件差异',()=>run(inspect),true,creating?!name||!from:!picked.length),
   plan&&h(Fragment,null,hint('请核对 '+plan.changes.length+' 项原文与结果。保存后可在目录栏撤销最近一次重构。'),
    ...plan.changes.map(c=>h('details',{key:c.file},h('summary',null,c.file),h('pre',null,c.before??'无原文件'),hint('变更后'),h('pre',null,c.after??'移除原文件'))),
    btn('确认写入并备份',()=>run(apply),true))),
   searching&&btn('停止查找',()=>{stopped.current=true}))
}
