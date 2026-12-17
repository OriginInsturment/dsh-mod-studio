import {useState,useEffect} from 'react'
import {studioElement as h} from '../client-bridge.mjs'
import {ProtoPage,PI} from './prototype.mjs'
import {FileActions,relativeFile} from './workflows.mjs'
import {MediaIntegrity} from './media-integrity.mjs'
import {WorkButton} from './work-button.mjs'
import {B2Dialog} from './studio-plans.mjs'
import {TestWorkflow} from './test-workflow.mjs'

export function compileView({root,attempt,compiling,record}){
  if(compiling)return {status:'编译中',record:null}
  if(attempt&&(!record||record.compileId!==attempt||record.projectRoot!==root))
    return {status:'本次编译没有保存新记录，请查看错误提示后重试。',record:null}
  if(!record||record.projectRoot!==root)return {status:'还没有编译记录',record:null}
  const cancelled=record.error?.code==='mod-studio/compile-cancelled'
  return {status:cancelled?'已取消编译':record.passed?'编译通过':'编译失败',record}
}
const button=(label,onClick,disabled,primary=false)=>h('button',{className:'btn sm'+(primary?' ac':''),onClick,disabled},label)
const metric=(label,value,caption)=>h('div',{className:'sc'},h('div',{className:'top'},h('span',{className:'ico'},h(PI,{name:({错误:'warn',警告:'pencil',耗时:'clock',记录:'check','本机游戏版本':'check','工程目标版本':'link','基础库':'folder','RitsuLib 兼容版本':'cards'})[label]})),label),h('b',null,value),h('small',null,caption))
const filesFor=items=>new Set((items||[]).map(item=>item.file).filter(Boolean)).size+' 个文件'
const versionTone=status=>status==='match'?'rel':status==='update-available'?'old':''
const versionLabel=status=>status==='match'?'版本一致':status==='update-available'?'需要适配':'信息不足'
const dependencyStateLabel=state=>({ok:'满足','update-required':'需更新',missing:'未检测到',unknown:'未知',failed:'检查失败'})[state]||state||'未知'
const versionRows=(version,dependencies)=>{
  if(dependencies)return (dependencies.dependencies||[]).map(item=>({id:item.id,minVersion:item.required||'',installedVersion:'',state:item.status,repo:item.repo,latest:item.latest}))
  return version?.dependencies||[]
}
export function VerifyPage(ctx){
  const [integrity,inspectMedia]=useState(false)
  const [rounds,showRounds]=useState(false)
  const {api,compiling,state:{root,manifest,project}}=ctx
  const attempt=ctx.lastAttempt.current
  const [result,set]=useState(null),[error,fail]=useState(''),[cancelling,wait]=useState(false)
  const [adapt,setAdapt]=useState(null),[adaptError,setAdaptError]=useState(''),[adaptBusy,setAdaptBusy]=useState(false)
  const [deps,setDeps]=useState(null),[depsBusy,setDepsBusy]=useState(false)
  useEffect(()=>{
    let live=true
    setAdapt(null);setAdaptError('')
    api('adapt-check',{projectRoot:root}).then(data=>{if(live)setAdapt({root,...data})},e=>{if(live)setAdaptError(e.message)})
    return ()=>{live=false}
  },[root])
  async function runAdaptCheck(){
    if(adaptBusy)return
    setAdaptBusy(true);setAdaptError('')
    try{const data=await api('adapt-check',{projectRoot:root});setAdapt({root,...data})}
    catch(e){setAdaptError(e.message)}
    finally{setAdaptBusy(false)}
  }
  async function runDependencyCheck(){
    if(depsBusy)return
    setDepsBusy(true);setAdaptError('')
    try{const data=await api('adapt-deps',{projectRoot:root});setDeps({root,...data})}
    catch(e){setAdaptError(e.message)}
    finally{setDepsBusy(false)}
  }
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
  const version=adapt?.root===root?adapt:null
  const dependencyData=deps?.root===root?deps:null
  const dependencyRows=versionRows(version,dependencyData)
  const game=version?.game,target=version?.target,libs=version?.libs
  const versionCard=h('section',{className:'panel adapt-card'},
    h('div',{className:'ph'},h(PI,{name:'check'}),h('b',null,'版本适配'),h('span',null,'本机游戏、工程目标与依赖仓库'),h('span',{className:'sp'}),
      h('span',{className:'pill2 '+(version?versionTone(version.status):''),role:'status'},version?versionLabel(version.status):'未检查')),
    h('div',{className:'adapt-body'},
      adaptError&&h('div',{className:'cs-alert',role:'alert'},adaptError),
      h('div',{className:'cards4'},
        metric('本机游戏版本',version?game?.installedVersion||'未检测到':'—',version?(game?.installedVersion?[game?.channel==='beta'?'beta 分支':'稳定分支',game?.install].filter(Boolean).join(' · '):'未检测到游戏安装目录'):'正在读取本机版本…'),
        metric('工程目标版本',version?target?.gameVersion||'未声明':'—',version?({csproj:'来自 csproj',manifest:'来自清单',project:'来自工程设置'}[target?.source]||'来自 csproj / 清单'):''),
        metric('基础库',version?target?.libraryLabel||'—':'—',version?(target?.library==='base'?(libs?.baseLibVersion?'BaseLib '+libs.baseLibVersion:'未检测到 BaseLib'):target?.library==='ritsu'?(libs?.ritsuVersion?'RitsuLib '+libs.ritsuVersion:'未检测到 RitsuLib'):'工程未使用基础库'):''),
        metric('RitsuLib 兼容版本',version?(libs?.ritsuVersions?.length?libs.ritsuVersions.join(' / '):'未检测到'):'—',version?(libs?.ritsuVersion?'安装版本 '+libs.ritsuVersion:'来自 RitsuLib compat 目录'):'')),
      dependencyRows.length>0&&h('div',{className:'adapt-table'},h('table',{className:'tb'},
        h('thead',null,h('tr',null,...(dependencyData?['依赖','最低版本','最新标签','状态','仓库']:['依赖','最低版本','本机版本','状态']).map(label=>h('th',{key:label},label)))),
        h('tbody',null,dependencyRows.map(item=>h('tr',{key:item.id},
          h('td',null,item.id),h('td',null,item.minVersion||'—'),
          dependencyData?h('td',null,item.latest||'—'):h('td',null,item.installedVersion||'—'),
          h('td',null,dependencyStateLabel(item.state)),
          dependencyData&&h('td',null,item.repo||'—')))))),
      dependencyData&&h('small',null,[dependencyData.configured?'.modstudio/dependencies.json':'尚未配置 .modstudio/dependencies.json（依赖 ID → 仓库地址）',dependencyData.checkedAt&&('检查于 '+new Date(dependencyData.checkedAt).toLocaleString('zh-CN'))].filter(Boolean).join(' · ')),
      version?.notes?.length>0&&h('ul',{className:'adapt-notes'},...version.notes.map((note,index)=>h('li',{key:index},note))),
      h('div',{className:'cs-row'},button(adaptBusy?'正在检查…':'检查版本',runAdaptCheck,adaptBusy||compiling,true),
        version&&h(WorkButton,{ctx,category:'verify',title:'版本适配排查',label:'分配适配排查…',disabled:adaptBusy||depsBusy||compiling,
          text:()=>['版本适配 · '+versionLabel(version.status),'游戏 · '+(game?.installedVersion||'未知'),'目标 · '+(target?.gameVersion||'未声明'),
            '基础库 · '+(target?.libraryLabel||'未知'),...dependencyRows.map(x=>[x.id,'最低 '+(x.minVersion||'未知'),
              dependencyData?'最新 '+(x.latest||'未知'):'本机 '+(x.installedVersion||'未知'),dependencyStateLabel(x.state)].join(' · '))].join('\n')}),
        button(depsBusy?'正在检查依赖…':'检查依赖仓库',runDependencyCheck,depsBusy||compiling)),
      h('small',null,'只读取版本信息，不会自动改写代码；代码结构问题请用本页「编译」按钮确认。')))
  return h(ProtoPage,{page:'verify',className:'cs-verify'},
    versionCard,
    h('section',{className:'hero'},h('h2',null,'验证'),h('p',null,'编译检查 · '+(project.modName||project.modId)),
      button('素材检查',()=>inspectMedia(true)),
      integrity&&h(MediaIntegrity,{ctx,close:()=>inspectMedia(false)}),
      button('机制分层验证',()=>showRounds(true)),
      rounds&&h(B2Dialog,{ctx,mode:'verify',close:()=>showRounds(false)}),
      ctx.testWorkflow&&h(TestWorkflow,{ctx}),
      ctx.ruleReview&&button('检查规则与影响范围',()=>ctx.navigate('code',{section:'rules'})),
      ctx.ruleReview&&ctx.implementationEnabled&&button('联动预览与写入历史',()=>ctx.navigate('code',{section:'rules',batch:true}))),
    h('div',{id:'out'},h('div',{className:'big '+(compiling?'run':!record||record.error?.code==='mod-studio/compile-cancelled'?'idle':record.passed?'ok':'no'),'data-status':display},h('span',{className:'ico'},h(PI,{name:record?(record.passed?'check':'warn'):'clock'})),
      h('div',{role:'status'},h('h2',null,display),h('p',null,record?.at?new Date(record.at).toLocaleString('zh-CN'):compiling?'正在运行编译，请稍候。':'编译结果会保存在本机。')),
      !!record?.errors?.length&&button('定位错误 · '+record.errors.length,jumpError),
      record&&h(WorkButton,{ctx,category:'verify',title:'编译排查',label:'分配编译排查…',
        note:'本次编译结果与诊断信息，不含控制台日志或源码。可在下方按文件单独分配。',
        text:()=>[display,record.error?.message,...[...groups].flatMap(([file,items])=>[file,...items.map(diagnosticText)])].filter(Boolean).join('\n')}),
      compiling?button(cancelling?'正在取消…':'取消编译',cancel,cancelling):button('编译',ctx.compileProject,ctx.busy,true)),
    (error||record?.error?.message)&&h('div',{className:'cs-alert',role:'alert'},error||record.error.message),
    ctx.testWorkflow&&h('small',{className:'ms2-hint'},'游戏测试与反馈中可编排取牌、遗物、状态和遭遇的手动复现步骤。'),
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
      h(WorkButton,{ctx,category:'verify',title:'编译诊断排查',label:'分配此组诊断…',text:()=>[file,...items.map(diagnosticText)].join('\n')}),
      h(FileActions,{ctx,file,generated:owned.has(file),request:'请分析编译诊断 '+file+'\n'+items.map(x=>[x.code,x.line,x.column,x.message].filter(Boolean).join(' ')).join('\n')}))),
    !compiling&&h('div',{className:'note2'},h('small',null,record?'编译通过后，仍需在游戏里验证实际效果。在发布页按版本记录实测结果。':'建议先预览并写入，再编译并在游戏里加载确认。'),
      record&&button('前往发布',()=>ctx.navigate('release'))),
    tail&&h('details',null,h('summary',null,'编译输出 · 末尾 40 行'),h('pre',null,tail))))
}
const diagnosticText=x=>[x.severity,x.code,x.line&&'L'+x.line,x.column&&'列 '+x.column,x.message].filter(Boolean).join(' · ')
