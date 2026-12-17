import {useState,useEffect,useRef} from 'react'
import {h,btn,input,select,hint} from './design-ui.mjs'
import {categories,pictureKinds,isPicture,isAudio,sizeOf} from './media-model.mjs'
import {folderChoice,projectName,supportedFiles,extension,isGodot,folderFor,freshName,keyFor,suggestedName,validFile,unsupported} from './import-model.mjs'

const dest=(mod,d)=>d.target||[mod,folderFor(d.name,d.category),d.subfolder,projectName(d.name)].filter(Boolean).join('/')
const max=1048576
export function existingReferences(rows,impact){
 const copies=new Set(impact.map(x=>x.file))
 const originals=new Set(rows.flatMap(({src})=>[src.name,projectName(src.name),projectName(suggestedName(src.name))]).map(keyFor))
 return [...new Set(impact.flatMap(x=>x.dependencies||[]).filter(path=>!copies.has(path)&&originals.has(keyFor(path.split('/').at(-1)))))]
}
export function makeRows(files,tab,mod,existing,target,bindingId,folder){
 const taken=new Set(existing.map(x=>keyFor(x.path)))
 return files.map((src,id)=>{
  const {category,subfolder}=folderChoice(src.name,folder,mod,tab)
  if(!category)return {id,src,problem:unsupported(src.name)}
  const limit=isAudio(src.name)?12*max:isGodot(src.name)?max/2:max
  const d={id,src,category,subfolder,name:suggestedName(src.name),target,bindingId}
  if(!src.size||src.size>limit)d.problem=!src.size?'文件为空。':'文件过大，单个上限 '+sizeOf(limit)+'。'
  if((target||bindingId)&&isGodot(src.name))d.problem='请选择相同类型的图片或音频。'
  if(!target){
   d.name=freshName(d.name,name=>taken.has(keyFor(dest(mod,{...d,name}))))
   taken.add(keyFor(dest(mod,d)))
  }
  return d
 })
}
async function part(file){
 return new Promise((resolve,reject)=>{
   const reader=new FileReader()
   reader.onload=()=>resolve(reader.result)
   reader.onerror=()=>reject(Error('文件读取失败。'))
   reader.readAsDataURL(file)
 })
}
async function stageFile(src,call,alive,record,progress){
 if(isPicture(src.name)){
   const bitmap=await createImageBitmap(src).catch(()=>null)
   if(!bitmap)throw Error('图片无法解码。')
   try{if(!bitmap.width||!bitmap.height||bitmap.width*bitmap.height>33554432)throw Error('图片尺寸无效或超过 3200 万像素。')}
   finally{bitmap.close()}
 }
 const url=await part(src)
 const data=url.slice(url.indexOf(',')+1)
 if(src.size<=384*1024)return {url,content:data}
 let token,offset=0
 while(offset<src.size){
   if(!alive())throw Error('已取消。')
   const content=data.slice(offset/3*4,offset/3*4+512*1024)
   const reply=await call('transfer',{size:src.size,offset,token,content})
   if(!token)record(reply.token)
   if(!reply.token||token&&reply.token!==token||reply.next!==Math.min(src.size,offset+384*1024))throw Error('文件分段传输失败。')
   token=reply.token;offset=reply.next
   progress(Math.round(offset/src.size*100))
 }
 return {url,token}
}

export function ImportQueue({ctx,source,existing,mod,call,stage,approve,upload,busy,cancel,current}){
 const [rows,setRows]=useState(()=>makeRows(source.files,source.tab,mod,existing,source.target,source.bindingId,source.folder))
 const [error,warn]=useState(''),[progress,show]=useState(''),[working,lock]=useState(false)
 const nextId=useRef(source.files.length),flight=useRef(0),cache=useRef(new Map()),tokens=useRef(new Set())
 const total=rows.reduce((n,d)=>n+d.src.size,0)
 const trusted=rows.some(d=>isGodot(d.src.name))
 const occupied=new Set(existing.map(x=>keyFor(x.path)))
 const destinations=new Set()
 const problems=rows.map(d=>{
  if(d.problem)return d.problem
  if(!validFile(d.name))return '副本名称无效，请去掉路径、前导点或系统保留名。'
  if(d.subfolder&&d.subfolder.split('/').some(s=>!validFile(s)||s.includes('.')))return '子目录只能用 / 分隔，不可包含点号、盘符或保留字。'
  const key=keyFor(dest(mod,d))
  if(destinations.has(key))return '与本批其他文件重名。'
  destinations.add(key)
  if(!d.target&&occupied.has(key))return '已存在同名文件，请修改副本名。'
 })
 const issue=total>12*max?'每批最多 12 MiB，请分批导入。':rows.filter(d=>isPicture(d.src.name)).reduce((n,d)=>n+d.src.size,0)>4*max?'图片合计超过 4 MiB，请分批导入。':''
 const reset=list=>{flight.current++;setRows(list);warn('');stage(null);approve(false);show('');lock(false)}
 function append(inputElement){
   const extra=Array.from(inputElement.files)
   inputElement.value=''
   if(!extra.length||disabled)return
   if(rows.length+extra.length>16){warn('每批最多 16 个文件。');return}
   const start=nextId.current
   nextId.current+=extra.length
   const known=[...existing,...rows.filter(d=>!d.problem).map(d=>({path:dest(mod,d)}))]
   reset([...rows,...makeRows(extra,source.tab,mod,known,undefined,undefined,source.folder).map((d,i)=>({...d,id:start+i}))])
 }
 function update(d,values){reset(rows.map(x=>x===d?{...d,...values}:x))}
 const discard=token=>{if(token)call('discard',{token}).catch(()=>{})}
 function remove(d){
   const remaining=rows.filter(r=>r!==d)
   if(!remaining.some(r=>r.src===d.src)){
     const token=cache.current.get(d.src)?.token
     if(token){discard(token);tokens.current.delete(token)}
     cache.current.delete(d.src)
   }
   reset(remaining)
 }
 useEffect(()=>()=>{
   flight.current++
   tokens.current.forEach(discard)
   tokens.current.clear()
 },[])
 async function checkFiles(){
  if(issue||problems.some(Boolean)||busy||working)return
  const attempt=++flight.current
  const live=()=>attempt===flight.current&&ctx.isCurrentProject?.()!==false
  lock(true);warn('');approve(false);stage(null)
  let filename=''
  try{
   const files=[],urls=[]
   if(cache.current.size&&[...cache.current.values()].some(v=>v.token&&Date.now()-v.lastUsed>8*60*1000)){
     tokens.current.forEach(discard);tokens.current.clear();cache.current.clear()
   }
   for(const [i,d] of rows.entries()){
     filename=d.src.name
     const status=n=>{if(live())show('正在读取 '+(i+1)+' / '+rows.length+' · '+n+'%')}
     status(0)
     const info=cache.current.get(d.src)||await stageFile(d.src,call,live,token=>{if(live())tokens.current.add(token);else discard(token)},status)
     if(!live())return
     info.lastUsed=Date.now()
     cache.current.set(d.src,info)
     files.push({filename:d.name,category:d.category,subfolder:d.subfolder,target:d.target,content:info.content,token:info.token})
     urls.push(isGodot(d.name)?null:info.url)
   }
   filename=''
   const payload={files,bindingId:source.bindingId,externalCopy:!source.target}
   show('正在核对工程路径与引用…')
   const result=await call('preview',payload)
   if(!live())return
   stage({...result,payload,urls,external:true,trusted,ambiguous:existingReferences(rows,result.impact)})
   if(current.current)current.current.scrollTop=0
  }catch(e){
   if(live()){
    tokens.current.forEach(discard);tokens.current.clear();cache.current.clear()
    warn((filename?filename+' · ':'')+e.message)
   }
  }finally{if(live()){lock(false);show('')}}
 }
 useEffect(()=>{void checkFiles()},[])
 const disabled=busy||working
 return h('div',{className:'mi-queue'},
  h('div',{className:'mi-qhead'},h('div',null,h('h3',null,'导入素材'),hint(rows.length+' 个文件 · '+sizeOf(total)+' · 仅复制，保留原件')),
    h('div',{className:'mi-view'},
     !source.target&&!source.bindingId&&h('label',{className:'btn sm media-picker',tabIndex:disabled?-1:0,
       onKeyDown:e=>{if(['Enter',' '].includes(e.key)){e.preventDefault();e.currentTarget.querySelector('input').click()}}},
       '添加文件',h('input',{type:'file',hidden:true,multiple:true,accept:supportedFiles,'aria-label':'添加文件',disabled,onChange:e=>append(e.target)})),
     btn('取消导入',cancel,false,busy))),
  source.folder&&hint('按类型匹配当前目录。路径不匹配的文件使用各自默认目录，请逐项核对。'),
  ...rows.map((d,i)=>{
    const ext=extension(d.src.name),sound=isAudio(d.src.name),godot=isGodot(d.src.name)
    const name='副本名称 '+(i+1)
    return h('section',{key:d.id,className:'mi-qrow'},
     h('div',{className:'mi-qsource'},h('small',null,'来源'),h('strong',{title:d.src.name},d.src.name),hint(sizeOf(d.src.size)),
       rows.length>1&&btn('移除',()=>remove(d),false,disabled,{'aria-label':'移除 '+d.src.name})),
     !d.problem&&!d.target&&h('fieldset',{className:'mi-qfields',disabled},
       h('label',null,'副本名称',h('div',null,input(name,d.name.slice(0,-ext.length),v=>update(d,{name:v+ext}),{disabled,maxLength:150}),h('code',null,projectName(ext)))),
       !godot&&h('label',null,'分类',select('导入分类 '+(i+1),d.category,sound?['music','sfx']:pictureKinds,v=>update(d,{category:v}),k=>k==='images'?'通用图片':categories[k])),
       h('label',null,'子目录',input('子目录 '+(i+1),d.subfolder,v=>update(d,{subfolder:v}),{disabled,maxLength:140,placeholder:'可选，如 battle'}))),
     problems[i]?h('p',{role:'alert'},problems[i]):h('div',{className:'mi-qtarget'},h('small',null,d.target?'替换目标':'复制到'),h('code',null,'res://'+dest(mod,d))),
     !d.problem&&/\.anim$/i.test(d.src.name)&&hint('Godot 文本动画将以 .tres 副本保存，不会改写其他文件的引用。'),
     !d.problem&&!d.target&&d.src.name!==d.name&&hint('仅工程副本改名，外部原文件名不变。'))
  }),
  trusted&&hint('按路径检查依赖，并核对同批文本中可比对的 UID。工程内已有资源的 UID 请在 Godot 中复核。不会自动改写路径。'),
  (error||issue)&&h('p',{role:'alert'},error||issue),
  h('div',{className:'mi-qfoot'},h('span',{role:'status'},progress||(upload?'已核对 · 请在预览中确认':'尚未写入工程')),
   btn(upload?'重新核对':'预览导入',checkFiles,true,!!issue||problems.some(Boolean)||disabled)))
}
