import {useEffect,useMemo,useRef,useState} from 'react'
import {h,box,btn,select,space} from './design-ui.mjs'
import {compileView} from './verify.mjs'

const levels={all:'全部级别',error:'错误',warning:'警告',success:'成功',info:'信息'}
const sources={all:'所有来源',studio:'操作记录',build:'最近编译',raw:'编译原文'}
const tags={error:'ERROR',warning:'WARN',success:'OK',info:'INFO'}
const help='help 帮助 · find 关键词 · errors 错误 · warnings 警告 · logs 操作 · build 最近编译 · raw 编译原文 · cls 清屏 · all 恢复全部'
const plain=value=>String(value??'').replace(/\x1b\[[0-9;]*m/g,'')
const time=at=>at&&Number.isFinite(Date.parse(at))?new Date(at).toLocaleTimeString('zh-CN',{hour12:false}):'--:--:--'

export function operationRows(logs,root,ctx){
  return logs.filter(e=>root&&e?.projectRoot===root&&typeof e.action==='string').reverse().map(e=>{
    const d=e.data||{}
    const level=e.level==='error'||d.passed===false||d.failed>0?'error':
      e.level==='warning'||d.warningCount>0||d.conflicts>0||d.diagnostics>0?'warning':e.level==='success'?'success':'info'
    const detail=e.level==='error'||e.action==='compile-project'?'':ctx.consoleDetail(e,ctx.t)
    return {key:'op-'+e.id,at:e.at,source:'studio',level,origin:ctx.consoleActionLabel(ctx.t,e.action),code:d.code,
      text:plain([ctx.consoleSummary(ctx.t,e),detail].filter(Boolean).join('\n'))}
  })
}

export function buildRows({root,attempt,compiling,record,error}){
  const view=compileView({root,attempt,compiling,record})
  const build=view.record
  const cancelled=build?.error?.code==='mod-studio/compile-cancelled'
  const level=error?'error':cancelled?'warning':!build?'info':build.passed?'success':'error'
  const base={at:build?.at,source:'build'}
  const rows=[{...base,key:'status',level,origin:'dotnet',code:build?.error?.code,
    text:error?'读取编译记录失败：'+error:[view.status,build?.error?.message,build?.durationMs!=null&&build.durationMs+' ms'].filter(Boolean).join(' · ')}]
  if(!build)return rows
  for(const severity of ['warning','error']){
    const items=build[severity+'s']
    if(!Array.isArray(items))continue
    items.forEach((item,index)=>{
      const location=item.line?'('+[item.line,item.column].filter(Boolean).join(',')+')':''
      rows.push({...base,key:severity+index,level:severity,origin:(item.file||'工程')+location,code:item.code,text:plain(item.message)})
    })
  }
  const tail=Array.isArray(build.tail)?build.tail.join('\n'):build.tail
  plain(tail).split(/\r?\n/).filter(Boolean).slice(-200).forEach((text,i)=>{
    const severity=/(?:^|:\s*)\s*(?:fatal error|error|错误)(?:\s|[:：])/i.test(text)?'error':
      /(?:^|:\s*)\s*(?:warning|警告)(?:\s|[:：])/i.test(text)?'warning':'info'
    rows.push({...base,source:'raw',key:'raw'+i,level:severity,origin:'stdout',text})
  })
  return rows
}

const rowText=r=>[time(r.at),tags[r.level],r.origin,r.code,r.text].filter(Boolean).join(' ')
export function visibleRows(rows,source,level,query){
  const term=query.trim().toLowerCase()
  // Raw output duplicates structured diagnostics, so it is an explicit view only.
  return rows.filter(r=>(source==='all'?r.source!=='raw':r.source===source)&&
    (level==='all'||r.level===level)&&(!term||rowText(r).toLowerCase().includes(term)))
}

export function StudioConsole({ctx}){
  const {state:{root,project},api,compiling}=ctx
  const attempt=ctx.lastAttempt.current
  const logs=ctx.useConsoleLogs()
  const [view]=useState(()=>ctx.view?(ctx.view.consoleView??={}):{})
  const [snapshot,setSnapshot]=useState(null),[revision,reload]=useState(0)
  const [source,setSource]=useState(view.source||'all'),[level,setLevel]=useState(view.level||'all'),[query,search]=useState(view.query||'')
  const [notice,report]=useState(''),[follow,setFollow]=useState(view.follow??true),[cleared,clear]=useState(view.cleared||null)
  const output=useRef(null),restore=useRef(view.scrollTop)
  useEffect(()=>{Object.assign(view,{source,level,query,follow,cleared})},[source,level,query,follow,cleared])
  useEffect(()=>{
    let live=true
    if(!compiling)api('compile-record',{projectRoot:root}).then(({record})=>{
      if(live)setSnapshot({attempt,revision,record})
    },e=>{if(live)setSnapshot({attempt,revision,error:e.message})})
    return ()=>{live=false}
  },[root,attempt,compiling,revision,api])
  const current=snapshot?.attempt===attempt&&snapshot?.revision===revision
  const rows=useMemo(()=>{
    const ops=operationRows(logs,root,ctx)
    const latest=current||compiling?buildRows({root,attempt,compiling,record:snapshot?.record,error:current?snapshot.error:null}):[]
    return [...ops,...latest.map(r=>({...r,key:[attempt,r.at,r.key].join(':')}))].sort((a,b)=>(Date.parse(a.at)||Infinity)-(Date.parse(b.at)||Infinity))
  },[logs,root,ctx.t,current,compiling,snapshot,attempt])
  const visible=visibleRows(cleared?rows.filter(r=>!cleared.has(r.key)):rows,source,level,query)
  useEffect(()=>{
    if(!output.current||!current)return
    if(follow)output.current.scrollTop=output.current.scrollHeight
    else if(restore.current!=null)output.current.scrollTop=restore.current
    restore.current=null
  },[rows,current,follow,level,source,query])
  function filter(nextSource='all',nextLevel='all',term=''){
    setSource(nextSource);setLevel(nextLevel);search(term);report('');clear(null)
  }
  function command(text){
    const cmd=text.trim().toLowerCase()
    if(cmd==='help')return report(help)
    if(cmd==='cls'){clear(new Set(rows.map(r=>r.key)));return report('仅清空当前显示，输入 all 恢复。')}
    if(cmd==='all')return filter()
    if(cmd==='errors'||cmd==='warnings')return filter('all',cmd.slice(0,-1))
    if(cmd==='logs'||cmd==='build'||cmd==='raw')return filter(cmd==='logs'?'studio':cmd)
    if(/^find\s+./.test(cmd))return filter(source,level,text.trim().slice(5).trim())
    report('未知命令。输入 help 查看支持的查询；不会执行系统命令。')
  }
  async function copy(){
    try{await navigator.clipboard.writeText(visible.map(rowText).join('\n'));report('已复制 '+visible.length+' 条。')}
    catch{report('剪贴板不可用，请选中输出文字后复制。')}
  }
  return h('section',{className:'ai-console','aria-label':'工程诊断控制台'},
    box('ai-console-bar',select('日志来源',source,Object.keys(sources),v=>filter(v,level,query),v=>sources[v]),
      select('日志级别',level,Object.keys(levels),v=>filter(source,v,query),v=>levels[v]),
      h('input',{type:'search',value:query,placeholder:'搜索文件、错误码或消息','aria-label':'搜索输出',onChange:e=>{search(e.target.value);report('')}}),
      btn('刷新',()=>{reload(v=>v+1);clear(null);report('')},false,compiling),btn('复制输出',copy,false,!visible.length),
      btn(cleared?'恢复':'清屏',()=>command(cleared?'all':'cls')),btn('帮助',()=>command('help'))),
    box('ai-console-meta',h('b',null,project.modId||project.modName||root),h('span',null,compiling?'编译中':!current?'读取编译记录…':visible.length+' 条'),space(),
      h('label',null,h('input',{type:'checkbox',checked:follow,onChange:e=>setFollow(e.target.checked)}),' 跟随输出')),
    h('div',{ref:output,className:'ai-output',role:'log',tabIndex:0,'aria-label':'当前工程输出',onScroll:e=>{view.scrollTop=e.currentTarget.scrollTop}},
      !visible.length&&current&&h('div',null,cleared?'已清屏。':source==='raw'&&!snapshot?.record?.tail?'暂无编译原文。':'没有匹配的输出。'),
      ...visible.map(r=>h('div',{key:r.key,'data-level':r.level},h('time',null,time(r.at)),' ',h('strong',null,tags[r.level]),' ',
        h('span',null,r.origin),' ',r.code&&h('b',null,String(r.code)+' '),r.text))),
    notice&&h('div',{className:'ai-console-notice',role:'status'},notice),
    h('form',{onSubmit:e=>{e.preventDefault();const input=e.currentTarget.elements.namedItem('cmd');command(input.value);input.value=''}},
      h('b',null,'STUDIO>'),h('input',{name:'cmd','aria-label':'控制台命令',placeholder:'输入 help 查看命令，仅查询当前工程',autoComplete:'off',spellCheck:false}),
      h('button',{type:'submit',className:'btn sm'},'执行')))
}
