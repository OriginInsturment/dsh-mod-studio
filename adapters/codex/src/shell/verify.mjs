import {useState,useEffect} from 'react'
import {studioElement as h} from '../client-bridge.mjs'
import {ProtoPage,PI} from './prototype.mjs'
import {FileActions,relativeFile} from './workflows.mjs'

export function compileView({root,attempt,compiling,record}){
  if(compiling)return {status:'编译中',record:null}
  if(attempt&&(!record||record.compileId!==attempt||record.projectRoot!==root))
    return {status:'本次编译没有保存新记录，请查看错误提示后重试。',record:null}
  if(!record||record.projectRoot!==root)return {status:'还没有编译记录',record:null}
  const cancelled=record.error?.code==='mod-studio/compile-cancelled'
  return {status:cancelled?'已取消编译':record.passed?'编译通过':'编译失败',record}
}
const button=(label,onClick,disabled,primary=false)=>h('button',{className:'btn sm'+(primary?' ac':''),onClick,disabled},label)
const metric=(label,value,caption)=>h('div',{className:'sc'},h('div',{className:'top'},h('span',{className:'ico'},h(PI,{name:({错误:'warn',警告:'pencil',耗时:'clock',记录:'check'})[label]})),label),h('b',null,value),h('small',null,caption))
const filesFor=items=>new Set((items||[]).map(item=>item.file).filter(Boolean)).size+' 个文件'
export function VerifyPage(ctx){
  const {api,compiling,state:{root,manifest,project}}=ctx
  const attempt=ctx.lastAttempt.current
  const [result,set]=useState(null),[error,fail]=useState(''),[cancelling,wait]=useState(false)
  useEffect(()=>{
    let live=true
    set(null);fail('');wait(false)
    if(!compiling)api('compile-record',{projectRoot:root}).then(data=>{
      if(live&&ctx.lastAttempt.current===attempt)set({root,attempt,record:data.record})
    },e=>{if(live)fail(e.message)})
    return ()=>{live=false}
  },[root,attempt,compiling])
  async function cancel(){
    const compileId=ctx.compileId.current
    if(!compileId||cancelling)return
    wait(true)
    try{await api('cancel-compile',{projectRoot:root,compileId})}
    catch(e){if(ctx.compileId.current===compileId){fail(e.message);wait(false)}}
  }
  const canLocate=['VS Code','Cursor','Notepad++','Sublime Text','VSCodium','Windsurf','Rider'].includes(ctx.editor?.current?.name)
  const [copied,report]=useState('')
  const current=result?.root===root&&result.attempt===attempt
  const {record,status}=compileView({root,attempt,compiling,record:current?result.record:null})
  const display=compiling||current?status:error?'无法读取编译记录':'读取编译记录…'
  const groups=new Map(),owned=new Set((manifest?.files||[]).map(file=>relativeFile(root,file)))
  for(const key of ['errors','warnings'])for(const item of record?.[key]||[]){
    const file=relativeFile(root,item.file)
    if(!groups.has(file))groups.set(file,[])
    groups.get(file).push({...item,severity:key==='errors'?'错误':'警告'})
  }
  const jumpError=()=>{
    const rows=[...document.querySelectorAll('.cs-verify .dr:has(.lv.e)')]
    if(!rows.length)return
    const active=rows.findIndex(x=>x.hasAttribute('data-current'))
    const target=rows[(active+1)%rows.length]
    rows[active]?.removeAttribute('data-current')
    target.setAttribute('data-current','')
    target.tabIndex=-1
    target.focus({preventScroll:true})
    target.scrollIntoView({block:'center'})
  }
  const tail=(Array.isArray(record?.tail)?record.tail.join('\n'):String(record?.tail||'')).trimEnd().split(/\r?\n/).slice(-40).join('\n')
  return h(ProtoPage,{page:'verify',className:'cs-verify'},
    h('section',{className:'hero'},h('h2',null,'验证'),h('p',null,'编译检查 · '+(project.modName||project.modId))),
    h('div',{id:'out'},h('div',{className:'big '+(compiling?'run':!record||record.error?.code==='mod-studio/compile-cancelled'?'idle':record.passed?'ok':'no'),'data-status':display},h('span',{className:'ico'},h(PI,{name:record?(record.passed?'check':'warn'):'clock'})),
      h('div',{role:'status'},h('h2',null,display),h('p',null,record?.at?new Date(record.at).toLocaleString('zh-CN'):compiling?'正在运行编译，请稍候。':'编译结果会保存在本机。')),
      !!record?.errors?.length&&button('定位错误 · '+record.errors.length,jumpError),
      compiling?button(cancelling?'正在取消…':'取消编译',cancel,cancelling):button('编译',ctx.compileProject,ctx.busy,true)),
    (error||record?.error?.message)&&h('div',{className:'cs-alert',role:'alert'},error||record.error.message),
    record&&h('div',{className:'cards4'},metric('错误',record.errors?.length??0,filesFor(record.errors)),metric('警告',record.warnings?.length??0,filesFor(record.warnings)),
      metric('耗时',record.durationMs==null?'—':(record.durationMs/1000).toLocaleString('zh-CN',{maximumFractionDigits:3})+' 秒','dotnet build'),
      metric('记录','已保存','供发布页和提交说明引用')),
    copied&&h('p',{role:'status'},copied),
    record&&groups.size>0&&h('h3',null,record.errors?.length?'编译诊断':'警告'),
    ...[...groups].map(([file,items])=>h('section',{className:'dg',key:file},
      h('div',{className:'dh'},h(PI,{name:'file'}),h('b',null,file||'工程诊断'),file&&h('span',{className:'pill2 '+(owned.has(file)?'rel':'loc')},owned.has(file)?'创作台生成':'手写文件'),h('small',null,items.length+' 条诊断')),
      ...items.map((item,i)=>h('div',{key:i,className:'dr'},h('span',{className:'lv '+(item.severity==='错误'?'e':'w')},'!'),h('div',null,
        h('code',null,[item.severity,item.code,item.line&&('第 '+item.line+' 行'),item.column&&('第 '+item.column+' 列')].filter(Boolean).join(' · ')),h('br'),h('span',null,item.message)),
        canLocate&&file&&item.line>0&&button('定位到第 '+item.line+' 行',()=>ctx.openFile(file,item.line,item.column)),
        file&&item.line>0&&button('复制位置',async()=>{
          const position=file+':'+item.line+':'+(item.column||1)
          try{await navigator.clipboard.writeText(position);report('已复制 '+position)}catch{report('位置：'+position)}
        }))),
      h(FileActions,{ctx,file,generated:owned.has(file),request:'请分析编译诊断 '+file+'\n'+items.map(x=>[x.code,x.line,x.column,x.message].filter(Boolean).join(' ')).join('\n')}))),
    !compiling&&h('div',{className:'note2'},h('small',null,record?'编译通过后，仍需在游戏里验证实际效果。在发布页按版本记录实测结果。':'建议先预览并写入，再编译并在游戏里加载确认。'),
      record&&button('前往发布',()=>ctx.navigate('release'))),
    tail&&h('details',null,h('summary',null,'编译输出 · 末尾 40 行'),h('pre',null,tail))))
}
