import {useEffect,useState} from 'react'
import {studioElement as h} from '../client-bridge.mjs'
import {btn} from './content-ui.mjs'

export function IntegrityReport({data,ctx,close}){
 const {counts,issues,exportCheck}=data
 const [filter,setFilter]=useState('all')
 const rows=issues.filter(x=>filter==='all'||x.level===filter)
 const total=counts.errors+counts.warnings
 return h('div',{className:'mi-report'},
  h('div',{className:'mi-summary'},h('strong',null,counts.files+' 个素材文件'),
   h('span',null,counts.bindings+' 项绑定'),h('span',null,counts.references+' 处引用')),
  h('div',{className:'mi-evidence'},
   h('strong',null,exportCheck.verified?'独立导出已核对':'独立导出待核对'),
   h('span',null,exportCheck.pck===null?'清单的 has_pck 未确认':exportCheck.pck?'清单要求 PCK':'清单未要求 PCK'),
   h('div',null,exportCheck.reason),
   exportCheck.pck&&h('small',null,'仅检查 PCK 文件头，包内素材和游戏加载仍需验证。')),
  h('div',{className:'mi-summary'},...Object.entries({all:'全部 '+total,errors:'需处理 '+counts.errors,warnings:'待核对 '+counts.warnings})
   .map(([id,label])=>btn(label,()=>setFilter(id),id===filter?'accent tiny':'tiny',{key:id,'aria-pressed':id===filter}))),
  total>issues.length&&h('small',null,'仅列出前 '+issues.length+' 项，请处理后重新检查。'),
  rows.length?h('ul',{className:'mi-list','aria-label':'素材检查明细'},rows.map((issue,i)=>
   h('li',{key:i},
    h('b',{'data-level':issue.level},issue.level==='errors'?'需处理':'待核对'),
    h('div',null,h('code',null,issue.path),h('div',null,issue.message),
     issue.line&&ctx.openFile?btn(issue.source+' · 第 '+issue.line+' 行',()=>{close();ctx.openFile(issue.source,issue.line)},'tiny'):
      h('small',null,issue.source+(issue.line?' · 第 '+issue.line+' 行':'')))))):
   h('div',{role:'status'},total?'当前筛选没有可显示的记录。':'本次可核对的素材和引用未发现问题。'),
  h('small',null,'只读检查已保存的绑定、预设图片、静态 res:// 素材路径和图集贴图。动态路径与运行时依赖需另行验证。'))
}

export function MediaIntegrity({ctx,close}){
 const projectRoot=ctx.state.root
 const [tick,reload]=useState(0),[result,setResult]=useState()
 const active=result?.root===projectRoot&&result.tick===tick?result:null
 useEffect(()=>{
  let live=true
  ctx.api('b2-media-integrity',{projectRoot}).then(data=>{
   if(live)setResult({root:projectRoot,tick,data})
  }).catch(e=>{if(live)setResult({root:projectRoot,tick,error:e.message||'未能完成检查。'})})
  return ()=>{live=false}
 },[projectRoot,tick])
 return h(ctx.Modal,{title:'素材完整性检查 · '+ctx.state.project.modId,onClose:close,wide:true},
  !active?h('p',{role:'status'},'正在核对工程文件、绑定和导出记录…'):
  active.error?h('p',{role:'alert'},active.error):h(IntegrityReport,{ctx,close,data:active.data}),
  h('div',{className:'mi-actions'},btn('重新检查',()=>reload(tick+1),'',{disabled:!active}),btn('关闭',close)))
}
