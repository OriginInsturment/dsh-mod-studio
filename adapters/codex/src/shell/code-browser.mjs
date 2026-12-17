import {mergeBlocks} from './source-tools.mjs'
import {useState,useEffect,useMemo,useRef,Fragment} from 'react'
import {h,btn,input,row,hint} from './design-ui.mjs'

export function matchingLine(file,sig){
 const clean=s=>String(s||'').replace(/\s/g,'')
 const matches=file?.declarations.flatMap(d=>d.members||[]).filter(m=>['方法','构造','运算符','转换','析构'].includes(m.kind)&&[clean(m.name),clean(m.signature)].includes(clean(sig)))
 return matches?.length===1?matches[0].line:0
}
export function Members({file,choose,line}){
 return h(Fragment,null,...file.declarations.map((d,i)=>h('details',{key:i,open:true,className:'studio-outline'},
   h('summary',null,d.className+' · '+(d.members?.length||0)),
   btn('类型 · '+d.className,()=>choose(file.path,d.line),line===d.line),
   ...(d.members||[]).map((m,j)=>btn(m.kind+' · '+m.signature,()=>choose(file.path,m.line),line===m.line,false,{key:j,title:m.signature+'　L'+m.line})))))
}
function difference(a,b){
 if(a===b)return '未更改'
 const x=a.split('\n'),y=b.split('\n')
 let i=0,j=0
 while(i<x.length&&x[i]===y[i])i++
 while(j<Math.min(x.length,y.length)-i&&x.at(-j-1)===y.at(-j-1))j++
 return ['从 L'+(i+1)+' 开始的变化区间',...x.slice(i,x.length-j).map(l=>'- '+l),...y.slice(i,y.length-j).map(l=>'+ '+l)].join('\n')
}
function CompareBlocks({base,disk,draft,apply}){
 const [choice,set]=useState({})
 const blocks=useMemo(()=>mergeBlocks(base,disk,draft),[base,disk,draft])
 const changes=blocks.filter(b=>b.kind!=='same')
 if(changes.length>250)return hint('差异块过多，请在草稿中手动合并。')
 return h('details',null,h('summary',null,'逐块比较 · '+changes.length+' 处'),
  hint('选择每块保留的内容，行数变化时请整段核对。应用仅更新草稿。'),
  ...changes.map(b=>h('section',{key:b.line},hint('L'+b.line),
   h('div',{style:{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(235px,100%),1fr))',gap:8}},
    ...[['base','原始基线'],['disk','当前磁盘'],['draft','当前草稿']].map(([key,label])=>
     h('div',{key},btn(label,()=>set({...choice,[b.line]:key}),choice[b.line]===key),h('pre',null,b[key])))))),
  btn('把所选内容放入草稿',()=>apply(blocks.map(b=>b.kind==='same'?b.draft:b[choice[b.line]]).join('')),true,!changes.length||changes.some(b=>!choice[b.line])))
}
export function SourceActions({ctx,file,close,onFile}){
 const root=ctx.state.root,path=file.path
 const [snapshot,set]=useState(null),[draft,edit]=useState(''),[err,warn]=useState(''),[mode,select]=useState('草稿')
 const [destination,move]=useState(path),[ns,change]=useState(file.namespace||''),[refs,report]=useState(null)
 const [busy,lock]=useState(false),[accept,setAccept]=useState(false)
 const call=(op,body={})=>ctx.api('source-ops-'+op,{projectRoot:root,path,...body})
 const base=snapshot?.text,old=snapshot?.draft
 useEffect(()=>{let live=true
  call('read').then(result=>{
   if(live){set(result);edit(result.draft?.text??result.text)}
  },e=>{if(live)warn(e.message)})
  return ()=>{live=false}
 },[root,path])
 const history=useRef({undo:[],redo:[]})
 const [external,setExternal]=useState(null)
 const [basis,remember]=useState(null)
 const updateDraft=(next,step)=>{
  const {undo,redo}=history.current
  if(step==='undo'){if(!undo.length)return;redo.push(draft);next=undo.pop()}
  else if(step==='redo'){if(!redo.length)return;undo.push(draft);next=redo.pop()}
  else {undo.push(draft);if(undo.length>20)undo.shift();redo.length=0}
  edit(next);setAccept(false);report(null)
 }
 useEffect(()=>{
  if(!snapshot||busy)return
  let live=true
  const recheck=()=>call('read').then(next=>{
   if(!live)return
   if(next.revision!==snapshot.revision){warn('另一窗口已修改草稿，请先复制输入后重开。');return}
   if(next.stamp!==snapshot.stamp){setExternal(next);setAccept(false);report(null)}else setExternal(null)
  },e=>{if(live)warn(e.message)})
  window.addEventListener('focus',recheck)
  if(mode==='差异')recheck()
  return ()=>{live=false;window.removeEventListener('focus',recheck)}
 },[snapshot,busy,mode])
 const original=basis??old?.base??base
 const conflict=!!snapshot&&original!==base
 const closeEditor=()=>{if(busy)return;if(snapshot&&(draft!==(old?.text??base)||basis!==null)){select('关闭确认');return}close()}
 async function perform(op){
  if(busy||ctx.isCurrentProject?.()===false)return
  lock(true);warn('')
  try{
    const common={revision:snapshot.revision,stamp:snapshot.stamp}
    if(op==='inspect'){
     const data=await call(op,{destination,namespace:ns})
     report(data)
     if((destination!==path||ns!==(file.namespace||''))&&!data.blockers.length&&!data.failed.length&&!external&&draft===base&&!old){
      const plan=await call('refactor',{destination,namespace:ns})
      report({...data,plan})
     }
     return
    }
    if(op==='refactor'){
     await call(op,{destination,namespace:ns,confirm:true,preview:refs.plan.stamp})
     await ctx.rescan()
     onFile(destination)
     close();return
    }
    if(op==='draft'){
     await call(op,{...common,base:original,text:draft})
     close();return
    }
    await call(op,{...common,base,text:draft,confirm:true})
    await ctx.rescan()
    close()
  }catch(e){warn(e.message)}finally{lock(false)}
 }
 const bytes=new TextEncoder().encode(draft).length
 const proposed=ns&&file.namespace&&ns!==file.namespace?base?.replace(/^(\s*namespace\s+)[\w.]+/m,(_,p)=>p+ns):base
 const lines=base?.includes('\r\n')?'\r\n':base?.includes('\r')?'\r':'\n'
 const compare=mode==='差异',undo=mode==='恢复'
 return h(ctx.Modal,{title:'文件操作 · '+path,wide:true,onClose:closeEditor},
  h('fieldset',{className:'ms2-form source-edits',disabled:busy,style:{border:0,minWidth:0}},
   row(...['草稿','差异','移动与命名空间','恢复'].map(m=>btn(m,()=>{select(m);setAccept(false);warn('')},m===mode,!snapshot,{key:m}))),
   err&&h('p',{role:'alert'},err),
   external&&row(hint('文件或归属已变化。保留当前输入，重新比较后再保存。'),btn('比较最新磁盘',()=>{remember(original);set(external);setExternal(null);select('差异');setAccept(false)})),

   snapshot&&(mode==='关闭确认'?row(hint('草稿尚未暂存。'),btn('返回编辑',()=>select('草稿')),btn('放弃本次输入',close),btn('暂存草稿',()=>perform('draft'),true)):
    mode==='移动与命名空间'?h(Fragment,null,
      hint('仅修改路径可预览移动，仅修改声明可预览命名空间重构。调整未来生成位置请用工程设置。'),
      hint('目标相对路径'),input('目标路径',destination,v=>{move(v);report(null)}),
      hint('目标命名空间'),input('目标命名空间',ns,v=>{change(v);report(null)},{disabled:!file.namespace}),
      h('pre',null,path+' → '+destination+'\n'+difference(base,proposed)),
      btn(busy?'正在核对…':'检查引用',()=>perform('inspect'),false,!destination||!!file.namespace&&!ns),
      refs&&h('pre',null,['索引 '+refs.count+' 项 · '+refs.matches.length+' 个候选',...refs.blockers.map(x=>'阻断 · '+x),...refs.matches,...refs.failed.map(x=>'需另行核对 · '+x)].join('\n')),
      (draft!==base||old)?hint('请先保存草稿，当前仅预览。'):
      refs?.plan?h(Fragment,null,
       hint((ns===(file.namespace||'')?'仅移动 · C# 内容不变':'声明已通过隔离静态编译')+' · '+refs.plan.changes.length+' 项变化。未运行游戏或工程构建。请复核动态引用。'),
       ...refs.plan.changes.map(c=>h('details',{key:c.file},h('summary',null,(c.before==null?'新增':c.after==null?'移除':'修改')+' · '+c.file),h('pre',null,difference(c.before??'',c.after??'')))),
       btn('确认重构并备份',()=>perform('refactor'),true,!!external)):
       hint('仅支持现有目录内的手写 Scripts 脚本。缺少依赖或引用未解决时保留预览。')):
    undo?h(Fragment,null,
      snapshot.pending?row(hint('上次写入中断，已保留原内容。'),btn('恢复中断修改',()=>perform('recover'),true,!snapshot.writable||draft!==(old?.text??base))):
      snapshot.undo!=null?h(Fragment,null,h('pre',null,difference(base,snapshot.undo)),btn('确认恢复上次保存前版本',()=>perform('undo'),true,!snapshot.writable||draft!==(old?.text??base))):hint('尚无可恢复记录。')):
    h(Fragment,null,
      hint('UTF-8 · '+(base.startsWith('\uFEFF')?'BOM · ':'')+(lines==='\r\n'?'CRLF':lines==='\r'?'CR':'LF')+' · '+bytes+' 字节'),
      conflict&&hint('草稿基线已变化。请比较磁盘与原始基线，手动合并后再确认。'),
      compare?h(Fragment,null,
       conflict&&h('details',null,h('summary',null,'原始基线 → 当前磁盘'),h('pre',null,difference(original,base))),
       conflict&&h(CompareBlocks,{key:snapshot.stamp,base:original,disk:base,draft,apply:s=>{updateDraft(s);select('草稿')}}),
       hint('当前磁盘 → 草稿'),h('pre',null,difference(base,draft)),
       conflict&&h('label',null,h('input',{type:'checkbox',checked:accept,onChange:e=>setAccept(e.target.checked)}),'已手动核对并合并磁盘改动')):
       h(Fragment,null,row(btn('撤销输入',()=>updateDraft(null,'undo'),false,!history.current.undo.length),btn('重做输入',()=>updateDraft(null,'redo'),false,!history.current.redo.length)),
        input('源码草稿',draft,v=>updateDraft(v.replace(/\r\n?|\n/g,lines)),{rows:18,spellCheck:false})),
      hint('暂存只保存在本机。写回仅支持 512 KiB 以内的 Scripts 手写 C#，不覆盖生成文件。'),
      bytes>524288&&hint('超出 '+(bytes-524288)+' 字节，仅可暂存。'),
      row(btn('暂存草稿',()=>perform('draft'),true,bytes>1048576),
       compare?btn('确认保存到工程',()=>perform('save'),true,!snapshot.writable||snapshot.pending||external||conflict&&!accept||bytes>524288||draft===base):btn('比较后保存',()=>select('差异'))))),
   btn('关闭',closeEditor)))
}
export function RefactorHistory({ctx}){
 const root=ctx.state.root
 const [data,set]=useState(null),[open,show]=useState(false),[err,warn]=useState(''),[busy,lock]=useState(false)
 useEffect(()=>{
  let live=true
  ctx.api('source-ops-refactor-status',{projectRoot:root}).then(x=>{if(live)set(x)},e=>{if(live)warn(e.message)})
  return ()=>{live=false}
 },[root,ctx.state.designFiles])
 if(data?.foreign)return hint('重构未完成，请在原宿主恢复。')
 if(!data?.files?.length)return err?hint(err):null
 async function revert(){
  lock(true)
  try{
   await ctx.api('source-ops-revert',{projectRoot:root,confirm:true,stamp:data.stamp})
   set(null);show(false);warn('');await ctx.rescan()
  }catch(e){warn(e.message)}finally{lock(false)}
 }
 const title=data.pending?'恢复中断重构':'撤销上次重构'
 return h(Fragment,null,btn(title,()=>show(true)),open&&h(ctx.Modal,{title,onClose:()=>!busy&&show(false)},
   hint('仅恢复本机最近一次操作 · '+data.at),h('pre',null,data.files.join('\\n')),err&&hint(err),
   row(btn('取消',()=>show(false),false,busy),btn('确认恢复整组',revert,true,busy))))
}
export function RuleLinks({ctx,path}){
 const [links,update]=useState([])
 useEffect(()=>{let active=true
  ctx.api('project-record-read',{projectRoot:ctx.state.root,kind:'design',name:'mechanism-library'}).then(({value})=>{
   if(active&&value?.modId===ctx.state.project.modId){
    const rows=value.library.items.flatMap(i=>i.rules.filter(r=>[r,...r.extraBindings||[]].some(b=>b.file===path)).map(r=>({id:i.id,rule:r.id,name:i.name+' / '+r.name})))
    for(const o of value.objectOutputs||[]){
     const item=value.library.items.find(i=>o.itemId===i.id)
     if(o.file===path&&item)rows.unshift({id:item.id,name:'生成对象 · '+item.name})
    }
    update(rows)
   }
  }).catch(()=>{})
  return ()=>{active=false}
 },[ctx.state.root,path])
 if(!links.length)return null
 const buttons=links.map((l,i)=>btn(l.rule?'文件关联 · '+l.name:l.name,()=>ctx.navigate('mechanisms',{id:l.id,ruleId:l.rule}),false,false,{key:i,title:l.name}))
 return h('div',{className:'reader-links'},links.length>2?h('details',null,h('summary',null,'关联细则与对象 · '+links.length),row(...buttons)):row(...buttons))
}
