import {useEffect,useState} from 'react'
import {studioElement as h} from '../client-bridge.mjs'

export function ProjectHistory({ctx,close,initial}){
  const [items,setItems]=useState([]),[old,setOld]=useState(initial),[target,setTarget]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('')
  const locked=busy||ctx.busy
  useEffect(()=>{
    let active=true
    ctx.api('recent-list').then(data=>{if(active)setItems(data.recent)}).catch(e=>{if(active)setError(e.message)})
    return ()=>{active=false}
  },[])
  const run=async task=>{
    if(locked)return
    setError('');setBusy(true)
    try{await task()}catch(e){setError(e.message)}finally{setBusy(false)}
  }
  const open=(path,from)=>run(async()=>{
    if(await ctx.setProject(path,from))close()
    else setError('打开失败，请检查路径和工程身份。原记录保留。')
  })
  const button=(title,click,disabled=false)=>h('button',{type:'button',className:'ms2-btn',disabled:disabled||locked,onClick:click},title)
  const pathStyle={overflowWrap:'anywhere',flex:1,minWidth:0}
  return h(ctx.Modal,{title:old?'恢复工程访问':'最近工程',onClose:locked?()=>{}:close,wide:true},
    h('div',{className:'ms2-form'},
      old?h('div',null,
        h('p',{style:pathStyle},old.name,' · ',old.root),
        button('按原路径重试',()=>open(old.root)),
        old.modId?h('div',null,
          h('p',{className:'ms2-hint'},'如已移动，请选择同一工程的新根目录。确认后核对 Mod ID（'+old.modId+'）并更新最近记录，不移动文件，也不迁移旧路径的草稿和 AI 会话。'),
          h('div',{className:'ms2-inputRow'},
            h('input',{className:'ms2-input','aria-label':'新工程根目录',disabled:locked,value:target,onChange:e=>setTarget(e.target.value)}),
            button('浏览',()=>run(async()=>{const path=await ctx.pickDirectory();if(path)setTarget(path)}))),
          button('确认重新定位',()=>open(target.trim(),old.root),!target.trim()||target.trim()===old.root)):
          h('p',{className:'ms2-hint'},'旧记录缺少 Mod ID，请关闭窗口后通过打开已有工程或切换工程单独打开。')):
      items.length?items.map(item=>h('div',{key:item.root,className:'ms2-inputRow'},
        h('div',{style:pathStyle},h('strong',null,item.name),h('div',{className:'ms2-hint'},item.root)),
        item.available?button(item.root===ctx.state?.root?'当前工程':'打开',()=>open(item.root),item.root===ctx.state?.root):
          button('恢复访问',()=>setOld(item)))):h('p',null,'暂无最近工程'),
      (error||ctx.error)&&h('p',{className:'ms2-errorText'},[error,ctx.error].filter(Boolean).join(' ')),
      h('div',{className:'ms2-modalActions'},button('关闭',close))))
}
