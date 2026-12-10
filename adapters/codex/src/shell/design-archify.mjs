import {useEffect,useMemo,useState} from 'react'
import {box,hint,btn,space} from './design-ui.mjs'
import {studioElement as h} from '../client-bridge.mjs'
import {logicArchitecture,hierarchyArchitecture,networkDataflow} from './design-archify-model.mjs'

const CACHE = new Map()
const keyFor = (kind, candidate) => `${kind}:${JSON.stringify(candidate)}`
function remember(key, value) {
  CACHE.set(key, value)
  if (CACHE.size > 10) CACHE.delete(CACHE.keys().next().value)
}

function candidateFor(kind, source, title) {
  if (kind === 'logic') return logicArchitecture(source, { title })
  if (kind === 'hierarchy') return hierarchyArchitecture(source, { title })
  return networkDataflow(source, { title })
}

export function ArchifyView({ctx,kind,source,title}){
  const candidate=useMemo(()=>{
    try { return candidateFor(kind, source, title) } catch { return null }
  },[kind,source,title])
  const [status,setStatus]=useState(null),[html,setHtml]=useState(''),[meta,setMeta]=useState(null)
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[copied,setCopied]=useState(false)

  async function load(force=false) {
    if(!candidate||busy)return
    const key=keyFor(kind,candidate)
    if(!force){
      const hit=CACHE.get(key)
      if(hit){setHtml(hit.html);setMeta({...hit.meta,cached:true});setError('');return}
    }
    setBusy(true);setError('')
    try{
      const result=await ctx.api('archify-render',{type:candidate.diagram_type,candidate})
      setHtml(result.html||'')
      setMeta(result)
      remember(key,{html:result.html||'',meta:result})
    }catch(e){setError(e.message)}finally{setBusy(false)}
  }
  async function detect() {
    setStatus(null);setError('');setHtml('');setMeta(null)
    try{
      const result=await ctx.api('archify-status')
      setStatus(result)
      if(result.available&&candidate)await load(false)
    }catch(e){setStatus({available:false,reason:e.message})}
  }
  useEffect(()=>{
    let live=true
    ;(async()=>{
      try{
        const result=await ctx.api('archify-status')
        if(!live)return
        setStatus(result)
        if(!result.available||!candidate)return
        const key=keyFor(kind,candidate)
        const hit=CACHE.get(key)
        if(hit){setHtml(hit.html);setMeta({...hit.meta,cached:true});return}
        setBusy(true)
        try{
          const rendered=await ctx.api('archify-render',{type:candidate.diagram_type,candidate})
          if(live){
            setHtml(rendered.html||'')
            setMeta(rendered)
            remember(key,{html:rendered.html||'',meta:rendered})
          }
        }catch(e){if(live)setError(e.message)}
        finally{if(live)setBusy(false)}
      }catch(e){if(live)setStatus({available:false,reason:e.message})}
    })()
    return()=>{live=false}
  },[candidate,kind])
  function download(){
    if(!html)return
    const blob=new Blob([html],{type:'text/html;charset=utf-8'})
    const url=URL.createObjectURL(blob)
    const anchor=document.createElement('a')
    anchor.href=url
    anchor.download=(String(title||'archify').replace(/[\\/:*?"<>|]+/g,'-').slice(0,60)||'archify')+'.html'
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
    setTimeout(()=>URL.revokeObjectURL(url),2000)
  }
  async function copyInstall(){
    try{
      await navigator.clipboard.writeText(status?.installHint||'dsh plugin --profile desktop add @tt-a1i/archify-dsh@1.2.0')
      setCopied(true)
      setTimeout(()=>setCopied(false),1600)
    }catch{ /* clipboard can be denied */ }
  }
  const header=box('dd-archify-head',
    h('div',null,h('h3',null,'Archify 视图'),h('p',null,'由 Archify 生成并内嵌在创作台；依赖本机 @tt-a1i/archify-dsh，渲染只在本机进行，不联网、不写入工程。')),
    box('dd-archify-badges',
      h('span',{className:'dd-archify-badge'},'正式视图'),
      status?.available&&h('span',{className:'dd-archify-badge ok'},'Archify '+(status.version||status.skillVersion||'已安装')),
      meta?.cached&&h('span',{className:'dd-archify-badge'},'缓存'),
      meta&&h('span',{className:'dd-archify-badge'},Math.round((meta.bytes||0)/1024)+' KB')),
    space(),btn('重新检测',detect,false,busy),candidate&&status?.available&&btn(html?'重新生成':'生成视图',()=>load(true),true,busy))
  if(!candidate)return box('dd-archify',header,hint('当前数据不足：需要至少两个组件/节点和对应的关系数据，才能生成 Archify 视图。'))
  if(!status)return box('dd-archify',header,box('dd-archify-loading',h('i'),hint('正在检测 Archify 插件并准备视图…')))
  if(!status.available)return box('dd-archify',header,
    box('dd-archify-missing',
      h('b',null,'该功能需要 Archify 插件'),
      h('p',null,'当前 DSH profile 未找到 @tt-a1i/archify-dsh。安装后刷新创作台即可启用内嵌 Archify 视图；解析视图和自绘网络仍然可用。'),
      h('code',null,status.installHint||'dsh plugin --profile desktop add @tt-a1i/archify-dsh@1.2.0'),
      box('dd-archify-actions',btn(copied?'已复制':'复制安装命令',copyInstall,false,false),btn('重新检测',detect,false,busy)),
      status.reason&&hint(status.reason)))
  if(error)return box('dd-archify',header,
    box('dd-archify-error',h('b',null,'Archify 渲染失败'),h('p',null,error),box('dd-archify-actions',btn('重试',()=>load(true),true,busy),btn('下载上次结果',download,false,!html))))
  if(busy&&!html)return box('dd-archify',header,box('dd-archify-loading',h('i'),hint('正在调用本机 Archify CLI 渲染…')))
  return box('dd-archify',header,
    h('iframe',{className:'dd-archify-frame',title:'Archify · '+(title||'视图'),sandbox:'allow-scripts allow-downloads allow-popups',srcDoc:html}),
    box('dd-archify-meta',
      meta?.generatedAt&&h('span',null,(meta.cached?'缓存 · 生成于 ':'生成于 ')+(meta.generatedAt?new Date(meta.generatedAt).toLocaleTimeString('zh-CN',{hour12:false}):'')),
      meta?.archify?.skillVersion&&h('span',null,'Archify '+meta.archify.skillVersion),
      h('span',null,'沙箱内嵌'),
      space(),btn('下载 HTML',download,false,busy),
      btn('重新生成',()=>load(true),true,busy)))
}
