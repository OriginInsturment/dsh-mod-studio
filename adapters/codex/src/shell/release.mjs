import {Fragment} from 'react'
import {FieldSync} from './field-sync.mjs'
import { useState, useEffect, useRef } from 'react'
import {ProtoPage,PI} from './prototype.mjs'
import { studioElement as h } from '../client-bridge.mjs'

const box=(name,...body)=>h(Fragment,null,h('h3',null,name),h('div',{className:'panel'},...body))
const row=(...body)=>h('div',{className:'cs-row'},...body)
const hint=value=>h('small',null,value)
const button=(name,onClick,disabled=false,primary=false)=>h('button',{type:'button',className:'btn'+(primary?' ac':''),disabled,onClick},({关联:'link',修改版本号:'pencil',提交:'check'})[name]&&h(PI,{name:({关联:'link',修改版本号:'pencil',提交:'check'})[name]}),name)
const input=(label,value,set,placeholder='',maxLength=200,disabled=false)=>h('label',{className:'rel-field'},hint(label),
  h('input',{className:'ms2-input',value:value??'',placeholder,maxLength,disabled,onChange:e=>set(e.target.value)}))
const select=(label,value,options,set)=>h('label',{className:'rel-field'},hint(label),
  h('select',{className:'ms2-select',value,onChange:e=>set(e.target.value)},options.map(item=>h('option',{key:item,value:item},item))))
const pick=(label,value,options,set,disabled=false)=>h('label',{className:'rel-field'},hint(label),
  h('select',{className:'ms2-select',value,disabled,onChange:e=>set(e.target.value)},options.map(([optionValue,text])=>h('option',{key:optionValue,value:optionValue},text))))
const check=(label,value,set,disabled=false)=>h('label',{className:'rel-check'},h('input',{type:'checkbox',checked:!!value,disabled,onChange:e=>set(e.target.checked)}),label)
const when=at=>at?new Date(at).toLocaleString('zh-CN',{hour12:false}):'—'
const table=(columns,rows)=>h('div',{className:'rel-table ms2-scroll'},h('table',{className:columns[0]==='变化'?'cm3':'tb'},
  h('thead',null,h('tr',null,columns.map(label=>h('th',{key:label},label)))),
  h('tbody',null,rows.map((cells,i)=>h('tr',{key:i},cells.map((value,j)=>h('td',{key:j},value||'—')))))))
const metric=(label,value,caption,icon=({ 'Mod 版本':'branch',兼容目标:'link',最近发布:'check',兼容性:'warn'})[label],color)=>h('div',{className:'sc',style:color?{'--c':color}:undefined},h('div',{className:'top'},h('span',{className:'ico'},h(PI,{name:icon})),label),h('b',null,value||'—'),hint(caption))
const lib=value=>({base:'BaseLib',ritsu:'RitsuLib',none:'无基础库'})[value]||value
const releaseKey=s=>JSON.stringify([s.version,s.library,s.batch])
function publishRecords(ctx,key,clean='idle'){
  const changes=new Set([...(ctx.view.releaseDrafts?.keys()||[]),...(ctx.view.nextVersions?.keys()||[])])
  const current=changes.delete(key)
  ctx.publishSave?.('releaseOther',changes.size?'dirty':'idle')
  ctx.publishSave?.('release',current?'dirty':clean)
}

export function remoteState(oid,branch,refs){
  return oid&&branch&&refs?.['refs/heads/'+branch]===oid?'已推送':'未核对'
}
const visibilityOptions=[['public','公开'],['friends','仅好友'],['private','私有'],['unlisted','不公开']]
const workshopDefaults=info=>({
  title:info?.modName||info?.modId||'',
  description:'',
  visibility:'public',
  contentDir:info?.contentFolder||info?.contentCandidates?.[0]?.path||'',
  previewFile:info?.previewCandidates?.[0]?.path||'',
  publishedFileId:info?.publishedFileId||'',
  account:info?.account||'',
})
export function workshopDraftReducer(state,action){
  switch(action.type){
    case 'load-form':return {...state,form:state.form||action.form,outcomeUncertain:!!action.outcomeUncertain,outcomeConfirmed:false}
    case 'edit':return {...state,form:{...(state.form||{}),...action.fields},prepared:null,result:null,armed:false,outcomeConfirmed:false}
    case 'preparing':return {...state,prepared:null,result:null,armed:false}
    case 'prepared':return {...state,prepared:action.value,outcomeUncertain:false,outcomeConfirmed:false}
    case 'result':{
      const status=action.value?.status
      if(status==='timeout'||status==='failed'||status==='published'){
        const publishedFileId=typeof action.value.publishedFileId==='string'?action.value.publishedFileId:''
        return {
          ...state,
          form:publishedFileId&&state.form?{...state.form,publishedFileId}:state.form,
          prepared:null,
          result:action.value,
          armed:false,
          outcomeUncertain:status!=='published'||!publishedFileId,
          outcomeConfirmed:false,
        }
      }
      return {...state,result:action.value}
    }
    case 'confirm-outcome':return {...state,outcomeConfirmed:action.value}
    case 'armed':return {...state,armed:action.value}
    default:return state
  }
}
function Workshop({ctx,root}){
  const [info,setInfo]=useState(null)
  const [error,fail]=useState(''),[notice,inform]=useState('')
  const [loading,wait]=useState(true),[busy,setBusy]=useState(false),[publishing,setPublishing]=useState(false)
  const [draft,setDraft]=useState({form:null,prepared:null,result:null,armed:false,outcomeUncertain:false,outcomeConfirmed:false})
  const {form,prepared,result,armed,outcomeUncertain,outcomeConfirmed}=draft
  const transition=action=>setDraft(previous=>workshopDraftReducer(previous,action))
  const seq=useRef(0)
  async function refresh(){
    const ticket=++seq.current
    wait(true);fail('')
    try{
      const data=await ctx.api('studio-workshop-info',{projectRoot:root})
      if(seq.current!==ticket)return
      setInfo({root,...data})
      const last=data.lastResult
      const uncertain=!!last&&last.reconciled!==true&&(last.requiresReconciliation===true||last.ok===false)
      transition({type:'load-form',form:workshopDefaults(data),outcomeUncertain:uncertain})
    }catch(e){if(seq.current===ticket){fail(e.message);setInfo({root,error:e.message})}}
    finally{if(seq.current===ticket)wait(false)}
  }
  useEffect(()=>{refresh();return()=>{seq.current++}},[])
  const update=fields=>transition({type:'edit',fields})
  const candidates=info?.contentCandidates||[],previews=info?.previewCandidates||[]
  const outcomeResolved=!outcomeUncertain||!!form?.publishedFileId.trim()||outcomeConfirmed
  const canPrepare=!!form&&outcomeResolved&&!busy&&!publishing&&!ctx.busy&&!ctx.compiling
  const publishBlocked=!prepared?'请先生成上传文件。':!info?.steamcmd?'未检测到 steamcmd.exe，请安装 SteamCMD 或用 README.txt 中的命令手动上传。':!form?.account.trim()?'请填写 Steam 账号名（不需要密码）。':''
  async function prepare(){
    if(!canPrepare||!ctx.isCurrentProject())return
    setBusy(true);fail('');inform('');transition({type:'preparing'})
    try{
      const data=await ctx.api('studio-workshop-prepare',{
        projectRoot:root,title:form.title,description:form.description,visibility:form.visibility,
        contentDir:form.contentDir.trim(),previewFile:form.previewFile.trim(),
        publishedFileId:form.publishedFileId.trim(),account:form.account.trim(),confirmNoExistingItem:outcomeConfirmed})
      if(!ctx.isCurrentProject())return
      transition({type:'prepared',value:{root,...data}})
      inform('已生成上传文件：'+data.vdf)
      const latest=await ctx.api('studio-workshop-info',{projectRoot:root}).catch(()=>null)
      if(latest&&ctx.isCurrentProject())setInfo({root,...latest})
    }catch(e){fail(e.message)}
    finally{setBusy(false)}
  }
  async function publish(){
    if(!prepared||publishing||!ctx.isCurrentProject())return
    if(!armed){transition({type:'armed',value:true});inform('再次点击「确认发布到创意工坊」才会调用 steamcmd 上传。');return}
    transition({type:'armed',value:false});setPublishing(true);fail('');inform('')
    try{
      const data=await ctx.api('studio-workshop-publish',{projectRoot:root,confirm:true,account:form.account.trim(),vdf:prepared.vdf,
        preparationId:prepared.preparationId})
      if(!ctx.isCurrentProject())return
      transition({type:'result',value:{root,...data}})
      inform(data.status==='published'?'发布完成。':data.notice||(data.status==='prepared'?'已生成上传文件，但本机条件不足，未上传。':'发布未完成，请查看输出尾部。'))
      const latest=await ctx.api('studio-workshop-info',{projectRoot:root}).catch(()=>null)
      if(latest&&ctx.isCurrentProject())setInfo({root,...latest})
    }catch(e){fail(e.message)}
    finally{setPublishing(false)}
  }
  const command=prepared?.command||result?.command||info?.lastResult?.command||''
  const tail=result?.tail||info?.lastResult?.tail||''
  const published=result?.publishedFileId||info?.publishedFileId||''
  return h(Fragment,null,
    h('h3',null,'Steam 创意工坊'),
    h('div',{className:'panel workshop-panel'},
      error&&h('div',{className:'cs-alert',role:'alert'},error),
      notice&&h('div',{role:'status',className:result?.status==='published'?'rel-success':'cs-alert'},notice),
      h('div',{className:'cards4 workshop-metrics'},
        metric('App ID',info?.appId||'2868840','创意工坊应用','folder'),
        metric('steamcmd',loading?'检测中…':info?.steamcmd?'已检测到':'未检测到',loading?'正在搜索本机':(info?.steamcmd||'可用 README.txt 中的命令手动上传'),'check'),
        metric('已发布 ID',published||'—',result?.status==='published'?'本次已上传':(prepared?'已生成上传文件':'更新已有物品时填写'),'link'),
        metric('上传文件',prepared?'已生成':'未生成',prepared?.vdf||'先生成 item.vdf 再发布','file')),
      h('div',{className:'cs-row'},input('标题',form?.title,value=>update({title:value}),info?.modName||'创意工坊标题',200,busy||publishing),
        pick('可见性',form?.visibility||'public',visibilityOptions,value=>update({visibility:value}),busy||publishing)),
      h('label',{className:'rel-field'},hint('描述'),h('textarea',{className:'ms2-input',rows:5,maxLength:8000,value:form?.description??'',disabled:busy||publishing,onChange:e=>update({description:e.target.value})})),
      h('div',{className:'cs-row'},input('内容目录',form?.contentDir,value=>update({contentDir:value}),'游戏 mods 目录或工程构建输出目录',500,busy||publishing)),
      candidates.length>0&&h('div',{className:'cs-row workshop-hints'},hint('候选：'),...candidates.slice(0,6).map(item=>h(Fragment,{key:item.path},button(item.label,()=>update({contentDir:item.path}),publishing||busy,false)))),
      h('div',{className:'cs-row'},input('预览图',form?.previewFile,value=>update({previewFile:value}),'PNG/JPG 预览图路径',500,busy||publishing)),
      previews.length>0&&h('div',{className:'cs-row workshop-hints'},hint('候选：'),...previews.slice(0,8).map(item=>h(Fragment,{key:item.path},button(item.label,()=>update({previewFile:item.path}),publishing||busy,false)))),
      h('div',{className:'cs-row'},input('Steam 账号名',form?.account,value=>update({account:value}),'仅账号名，不保存密码',64,busy||publishing),
        input('已发布 ID',form?.publishedFileId,value=>update({publishedFileId:value}),'更新已有物品时填写',20,busy||publishing)),
      hint('账号名只用于 steamcmd 登录缓存；创作台不保存密码。首次登录请在命令行执行 steamcmd +login <账号>。'),
      outcomeUncertain&&hint('上次 SteamCMD 结果不确定。先核对工坊：若物品已创建或更新，请填写已发布 ID；若确认没有物品，勾选后再生成上传文件。'),
      outcomeUncertain&&!form?.publishedFileId.trim()&&check('我已核对工坊，确认没有创建该物品',outcomeConfirmed,value=>transition({type:'confirm-outcome',value}),busy||publishing),
      h('div',{className:'cs-row'},button(loading?'正在检测…':'重新检测',refresh,loading||busy||publishing),
        button(busy?'正在生成…':'生成上传文件',prepare,!canPrepare),
        button(publishing?'正在发布…':armed?'确认发布到创意工坊':'一键发布',publish,!prepared||!form?.account.trim()||!info?.steamcmd||busy||publishing||!!ctx.busy||!!ctx.compiling,true),
        armed&&!publishing&&button('取消',()=>{transition({type:'armed',value:false});inform('')})),
      publishBlocked&&!result&&hint(publishBlocked),
      prepared&&h('div',{className:'cs-row workshop-files'},hint('上传文件：'),h('code',null,prepared.vdf)),
      prepared?.releaseCheck&&h('details',{className:'release-check'},
        h('summary',null,'已核对 '+prepared.releaseCheck.files.length+' 个文件 · 查看上传副本'),
        hint(prepared.uploadFolder),hint('改动内容、副本、预览图或上传配置后请重新生成。'),
        h(FileList,{files:prepared.releaseCheck.files})),
      command&&h('div',{className:'cs-row'},h('pre',{className:'workshop-pre','aria-label':'steamcmd 命令'},command)),
      tail&&h('div',{className:'cs-row'},h('details',{className:'workshop-details',open:true},h('summary',null,'最近一次发布输出 · 末尾 40 行'),h('pre',{className:'workshop-pre'},tail))),
      info?.lastResult&&hint('最近发布：'+(info.lastResult.ok?'成功':'未完成')+' · '+when(info.lastResult.at)+(info.lastResult.durationMs!=null?' · '+(info.lastResult.durationMs/1000).toFixed(1)+' 秒':'')),
      hint('发布可能更新线上物品；steamcmd 使用本机缓存的登录凭据。创作台只写入 .modstudio/workshop。')))
}
export function ReleasePage(ctx) {
  return h(Page,{...ctx,key:ctx.tab+'|'+ctx.state.root})
}
function Page(ctx) {
  const root=ctx.state.root, git=ctx.tab==='git'
  const [state,set]=useState(null),[pending,ask]=useState(null),[notice,inform]=useState(''),[error,fail]=useState('')
  const [loading,wait]=useState(false),[refs,remember]=useState(null), seq=useRef(0)
  const parentRoot=useRef(null)
  const call=(action,args)=>ctx.api('studio-'+action,{projectRoot:root,parentRoot:parentRoot.current,...args})
  function parent(value){parentRoot.current=value;set(null);refresh()}
  async function refresh(next=null) {
    const ticket=++seq.current
    wait(true);fail('');remember(null)
    try {
      const result=await call(git?'git-status':'release-status')
      if(seq.current!==ticket) return
      set(result)
      if(next?.refs&&result.remote===next.remote&&result.branch===next.branch&&result.head===next.head){
        remember(next.refs);inform(next.notice)
      }
      if(next?.push && result.head===next.head && result.remote===next.remote && result.branch===next.branch) ask(pushOrder(result))
    }catch(e){if(seq.current===ticket){fail(e.message);set(null);parentRoot.current=null}}
    finally{if(seq.current===ticket)wait(false)}
  }
  useEffect(()=>{refresh();return()=>{seq.current++}},[])
  async function execute(approval) {
    const order=pending
    if(!order||ctx.busy||loading||ctx.projectRoot.current!==root) return
    ask(null)
    if(order.action==='reuse'){parent(order.args.parentRoot);return}
    ctx.setBusy(true);wait(true);inform('');fail('');remember(null)
    const scope=git?'git':'release'
    ctx.publishSave?.(scope,'saving')
    try {
      const result=await call(order.action,{...order.args,...(order.audit?approval:{}),confirm:true,revision:state.revision})
      if(!ctx.isCurrentProject())return
      if(order.action==='release-save')ctx.view.releaseDrafts.delete(releaseKey(state))
      if(git)ctx.publishSave?.(scope,'saved')
      else if(order.action==='release-save')publishRecords(ctx,releaseKey(state),'saved')
      if(!result.refs)inform(result.notice)
      if(order.action==='git-restore'){
        try{await ctx.rescan()}
        catch{inform(result.notice+' 工程重扫失败，请手动刷新。')}
      }
      if(order.action==='release-version'){
        ctx.view.nextVersions?.delete(releaseKey(state))
        publishRecords(ctx,releaseKey({...state,version:order.args.version}),'saved')
        const updated=await ctx.api('scan',{projectRoot:root})
        if(!ctx.isCurrentProject())return
        ctx.setState(updated)
      }
      await refresh({remote:state.remote,branch:state.branch,...result,push:order.push})
    } catch(e) { ctx.publishSave?.(scope,'error');fail(e.message) }
    finally {wait(false);ctx.setBusy(false)}
  }
  const locked=ctx.busy||ctx.compiling||loading
  return h(ProtoPage,{page:git?'git':'rel',className:'rel-page'},
    h('section',{className:'hero'},h('h2',null,git?'Git 仓库':'发布'),
      h('p',null,git?(state&&!state.repo?'此工程还没有 Git 仓库':root):[ctx.state.project.modName,state?.version&&'当前版本 '+state.version,state?.entries?.find(e=>e.version===state.version&&e.library===state.library&&(e.batch??'')===state.batch)?.status||'开发中'].filter(Boolean).join(' · ')),
      h('div',{className:'release-tools'},
        !git&&ctx.fieldSync&&h(FieldSync,{ctx,initial:'history'}),
        button(loading?'正在读取…':'刷新',()=>{inform('');refresh()},locked))),
    error&&h('div',{role:'alert',className:'cs-alert'},error),
    notice&&h('div',{role:'status',className:'rel-success'},notice),
    state&&h('fieldset',{disabled:locked},h(git?Repository:Records,{key:state.revision,s:state,ctx,ask,refs,parent})),
    !git&&state&&h(Workshop,{key:'workshop-'+root,ctx,root}),
    pending&&h(ctx.Modal,{title:pending.title,onClose:()=>ask(null)},
      pending.audit?h(PackageConfirmation,{ctx,order:pending,revision:state.revision,cancel:()=>ask(null),execute,locked}):
        h('div',{className:'cs-dialog rel-confirm'},hint(root),h('pre',null,pending.detail),
          row(button('取消',()=>ask(null)),button('确认执行',execute,locked,true)))))
}
const pushOrder=s=>({title:'确认推送并读回',action:'git-push',args:{remote:s.remote,branch:s.branch,head:s.head},
  detail:s.remote+'\n分支 '+s.branch+'\n提交 '+s.head+'\n将推送该分支尚未上传的全部历史。'})
function Repository({s,ctx,ask,refs,parent}) {
  const [url,setURL]=useState(''),[tag,setTag]=useState(''),[message,edit]=useState(s.message||'')
  const [files,choose]=useState(()=>s.files?.filter(f=>f.selected).map(f=>f.path)||[])
  const [selectedOnly,filter]=useState(false)
  const unsafeURL=/(?:\/\/(?!git@)[^/]*@|[?#\r\n]|gh[pousr]_|github_pat_|glpat-)/i.test(url)
  const custom=useRef(false)
  const generate=list=>'更新 '+list.length+' 个工程文件'+(list.length?'（'+list.join('、')+'）':'')+'\n验证：'+s.verification
  const draft=()=>{custom.current=false;edit(generate(files))}
  function selectFile(path,value){
    const next=value?[...files,path]:files.filter(name=>name!==path)
    choose(next)
    if(!custom.current)edit(generate(next))
  }
  const commit=push=>ask({title:push?'先提交到本地，再确认推送':'提交到本地',action:'git-commit',args:{files,message},push,
    detail:(s.parentRoot?'上级仓库 '+s.parentRoot+'\n':'')+'分支 '+s.branch+'\n'+files.join('\n')+'\n\n'+message+(push?'\n\n下一步核对远端 '+s.remote:'')})
  const bind=()=>ask({title:'关联远端 origin',action:'git-link',args:{url},detail:url+'\n只关联地址，不会推送。'})
  const link=()=>box('关联远端（可选）',h('div',{className:'msgbox'},h('p',null,'先在远程平台创建仓库。沿用本机 Git 凭据，请勿填写密码或令牌。'),
    h('div',{className:'inrow'},input('远端地址',url,setURL,'https://example.com/owner/mod.git',500),button('关联',bind,!url.trim()||unsafeURL)),
    unsafeURL&&hint('请移除用户名、密码、令牌和查询参数。')))
  const summary=h(Fragment,null,h('h3',null,'当前状态'),
    h('div',{className:'cards4'},...[
      ['folder','仓库',!s.repo?'未配置':s.parentRoot?'复用上级':ctx.state.project.modName||ctx.state.project.modId,s.repo?ctx.state.root:'工程尚未纳入 Git'],
      ['branch','分支',s.repo?s.branch||'分离 HEAD':'—',s.head?.slice(0,8)],
      ['link','远端',s.remote?'已关联':s.repo?'未关联':'—',s.remote?'origin':''],
      ['pencil','未提交',s.repo?String(s.files.length):'—',s.repo?'个文件':'']
    ].map(([icon,name,value,caption])=>h(Fragment,{key:name},metric(name,value,caption,icon,!s.repo?'#6c7490':icon==='link'&&!s.remote?'#f2b84b':undefined)))))
  if(!s.repo)return h(Fragment,null,summary,
    h('div',null,h('h3',null,'设立仓库'),s.parent&&h('div',{className:'warnbar'},h(PI,{name:'warn'}),'检测到上级仓库 '+s.parent+'。在这里新建会产生嵌套仓库。复用后只会列出并提交此工程的文件。'),
      s.parent&&row(button('复用上级仓库',()=>ask({title:'确认复用上级仓库',action:'reuse',args:{parentRoot:s.parent},detail:'上级仓库 '+s.parent+'\n只列出和提交当前工程中的文件。不会推送或打标签。'})),hint('仅列出和提交当前工程的文件。')),
      h('div',{className:'two'},
        h('div',{className:'opt'},h('div',{className:'ico2'},h(PI,{name:'branch'})),h('h4',null,'在此工程建立本地仓库'),h('p',null,s.ignore?'会新建 .gitignore 并忽略临时输出。':'沿用原有 .gitignore。'),
          button(s.parent?'仍在此处新建':'建立本地仓库',()=>ask({title:'建立本地仓库',action:'git-init',args:{nested:!!s.parent},
            detail:(s.parent?'上级已有仓库 '+s.parent+'，将创建嵌套仓库。\n':'')+'创建 .git 目录'+(s.ignore?' 和 .gitignore':'')}),false,true)),
        h('div',{className:'opt'},h('div',{className:'ico2'},h(PI,{name:'folder'})),h('h4',null,'关联已有仓库'),h('p',null,'选择已经克隆、包含 Mod 工程的目录。工程文件不会自动搬移。'),
          button('选择仓库…',ctx.choose)))))
  const remoteRef=refs?.['refs/heads/'+s.branch]
  return h(Fragment,null,
    summary,box('仓库信息',row(h('span',{className:'rel-badge'},s.remote?'已关联远端':s.blocked?'远端待核对':'仅本地仓库'),h('strong',null,s.branch||'分离的 HEAD'),hint(s.head?s.head.slice(0,8):'暂无提交'),
      hint(s.blocked?'远端地址含凭据、有重写规则或格式不支持。请在 Git 客户端核对。':s.remote||'尚未关联远端')),
      s.remote&&row(button('核对远端',()=>ask({title:'连接远端并读取分支和标签',action:'git-check',args:{branch:s.branch,remote:s.remote},detail:s.remote+'\n'+s.branch}),!s.branch),
        button('推送并读回',()=>ask(pushOrder(s)),!s.head||!s.branch),refs&&hint(remoteRef&&remoteRef===s.head?'远端与本地一致':remoteRef?'远端提交 '+remoteRef.slice(0,8):'远端暂无此分支'))),
    s.parentRoot&&row(hint('复用 '+s.parentRoot+' · 推送和标签影响整个上级仓库，请在 Git 客户端操作。'),button('退出复用',()=>parent(null))),
    !s.parentRoot&&!s.origin&&link(),
    box('提交',h('div',{className:'ph git-selection'},h(PI,{name:'pencil'}),h('b',null,'已选 '+files.length+' / '+s.files.length+' 个文件'),
      h('span',{title:s.parentRoot||ctx.state.root},(s.parentRoot||ctx.state.project.modName||ctx.state.project.modId)+' · '+(s.branch||'分离 HEAD')),check('仅看已选',selectedOnly,filter)),
      h('div',{className:'git-files'},selectedOnly&&!files.length&&hint('尚未选择文件，请取消“仅看已选”后勾选。'),
      ...['源码','本地化','设计与记录','默认不提交'].map(name=>{
        const group=s.files.filter(f=>f.group===name&&(!selectedOnly||files.includes(f.path)))
        return group.length?h('details',{key:name,open:true},h('summary',{className:'g2'},name+' · '+group.length),
          group.map(f=>h('label',{className:'fr',key:f.path},h('input',{type:'checkbox',checked:files.includes(f.path),onChange:event=>selectFile(f.path,event.target.checked)}),h(PI,{name:'file'}),f.path,
            h('span',{className:'tag2 '+(f.status==='??'||f.status.includes('A')?'n':'m')},f.status.includes('D')?'删除':f.status==='??'||f.status.includes('A')?'新增':'修改')))):null
      })),
      h('div',{className:'msgbox'},h('div',{className:'lab'},h('span',null,'提交说明 · 已根据改动和验证范围生成草稿，可以修改'),h('span',{className:'sp'}),button('重新生成',draft)),
      h('textarea',{className:'ta',rows:4,'aria-label':'提交说明',value:message,maxLength:4000,onChange:e=>{custom.current=true;edit(e.target.value)}}),
      message.length>4000&&hint('提交说明超过 4000 字符，请精简说明或分批提交。'),
      hint('提交只记录已选文件。推送会上传该分支全部待推历史，执行前会再次确认。'),
      row(button('提交',()=>commit(false),!files.length||!message.trim()||message.length>4000||!s.branch,true),
        s.remote&&button('提交并推送',()=>commit(true),!files.length||!message.trim()||message.length>4000||!s.branch)))),
    h(HistoryCompare,{ctx,s}),
    s.head&&h(HistoryRestore,{ctx,s,ask}),
    box('最近提交',s.recent.length?table(['说明','提交','时间','位置'],s.recent.map(c=>[c.subject,c.oid.slice(0,8),when(c.at),remoteState(c.oid,s.branch,refs)])):hint('尚无提交。')),
    !s.parentRoot&&box('版本（标签）',row(input('标签名',tag,setTag,'v0.1.0',100),
      button('给当前提交打标签',()=>ask({title:'创建本地标签',action:'git-tag',args:{tag},detail:tag+' → '+s.head}),!tag||!s.head||!!s.files.length||!s.branch||s.tagBlocked)),
      s.tagBlocked&&hint('仓库含子模块，创作台未运行子模块命令。请在 Git 客户端核对并打标签。'),
      hint('有未提交文件时不能打标签。标签只读列出，创作台不提供删除。'),
      s.tags.length?table(['标签','提交','日期','位置'],s.tags.map(t=>[t.tag,t.target.slice(0,8),when(t.at),
        !s.origin?'仅本地':!refs?'未核对':refs['refs/tags/'+t.tag]===t.oid?'已推送':refs['refs/tags/'+t.tag]?'远端不同':'仅本地'])):hint('尚无版本标签。')))
}

const reviewStep=(index,done,title,detail)=>h('div',{className:'step'+(done?' ok':'')},h('span',{className:'b'},done?'✓':index),h('div',null,title,h('small',null,detail)))
const saveLabels={config:'配置文件',unlocks:'解锁数据',run:'进行中的一局'}
const migrationLabels={id:'内容 ID',registration:'注册方式',assets:'资源路径',saves:'旧档'}
function coverage(from,to) {
  const pair=[from,to].map(v=>/^0\.(\d+)(?:\.0)?$/.exec(v||'')?.[1]).map(Number)
  const ranges=[99,103,105,106,107,108,109,110,111,113]
  const i=ranges.indexOf(pair[0])
  return i>=0&&ranges.indexOf(pair[1])>i?'T072 · 游戏版本迁移':null
}
export function compatibility(reference,build,saves){
  const verified=saves.filter(x=>x.status==='已验证').length
  const unsupported=saves.some(x=>x.status==='不支持')
  const complete=verified===3
  return [
    reference?{tone:'reference',label:'有参考',detail:reference}:{tone:'none',label:'未匹配专门资料'},
    build?{tone:build.passed?'pass':'fail',label:build.passed?'通过':'失败',detail:when(build.at)}:{tone:'none',label:'无匹配记录'},
    {tone:unsupported?'fail':complete?'pass':'pending',label:unsupported?'存在不支持项':complete?'已验证':saves.some(x=>x.status==='未验证')?'未验证':'含无此数据项',detail:verified+' / 3 已验证'}
  ]
}
function FileList({files}){
  return h('pre',{className:'workshop-pre'},files.map(f=>f.path+' · '+f.size+' B\n'+f.hash).join('\n'))
}
function PackageConfirmation({ctx,order,revision,cancel,execute,locked}){
  const [folder,point]=useState(order.folder||'dist')
  const [report,show]=useState(null),[busy,wait]=useState(false),seq=useRef(0)
  async function inspect(){
    const ticket=++seq.current
    wait(true);show(null)
    try{
      const data=await ctx.api('studio-release-check',{projectRoot:ctx.state.root,folder,revision,confirm:true})
      if(ticket===seq.current&&ctx.isCurrentProject())show(data.releaseCheck)
    }catch(error){if(ticket===seq.current)show({allowed:false,reason:error.message})}
    finally{if(ticket===seq.current)wait(false)}
  }
  useEffect(()=>{inspect();return ()=>{seq.current++}},[revision])
  const valid=report?.allowed===true&&!!report.digest&&!busy
  const entry=order.args.entry
  const action=(title,fn,disabled=false,primary=false)=>h('button',{type:'button',className:'ms2-btn'+(primary?' accent':''),onClick:fn,disabled},title)
  return h('div',{className:'cs-dialog rel-confirm rel-package'},
    h('div',{className:'rel-package-title'},h('b',null,ctx.state.project.modId+' · '+entry.version),hint(ctx.state.root)),
    h('div',{className:'release-check'},
      busy&&h('small',{role:'status'},'正在核对正式包…'),
      valid&&h('details',null,h('summary',null,'已核对 '+report.files.length+' 个文件 · '+folder),
        h(FileList,{files:report.files})),
      report?.reason&&h('div',{role:'alert',className:'cs-alert'},report.reason),
      !valid&&!busy&&row(input('包目录（工程内）',folder,v=>{point(v);show(null)},'dist',500),
        action('重新核对',inspect,locked||!folder.trim())),
      valid&&action('更换目录',()=>show(null),locked)),
    h('dl',null,...order.summary.map(([label,value])=>h(Fragment,{key:label},h('dt',null,label),h('dd',null,value)))),
    hint('只保存本地发布记录，不会上传文件。'),
    row(action('取消',cancel),action('确认执行',()=>execute({folder,releaseDigest:report.digest}),locked||!valid,true)))
}
function Records({s,ctx,ask}) {
  const drafts=ctx.view.releaseDrafts??=new Map()
  const key=releaseKey(s)
  const [version,setVersion]=useState(()=>ctx.view.nextVersions?.get(key)||'')
  const saved=s.entries.find(e=>e.version===s.version&&e.library===s.library&&(e.batch??'')===s.batch)
  const recent=s.entries.filter(e=>e.status==='已发布').sort((a,b)=>String(b.publishedAt).localeCompare(String(a.publishedAt)))
  const last=recent.find(e=>e!==saved)
  const [initial]=useState(()=>({version:s.version,game:s.game,status:'开发中',...saved,library:s.library,batch:s.batch,
    tested:!!(saved?.tested&&saved.testedAt),
    saves:Object.keys(saveLabels).map(key=>saved?.saves?.find(x=>x.key===key)||{key,status:'未验证',note:''}),
    migrationItems:s.migrations.map(m=>saved?.migrationItems?.find(x=>x.at===m.at)||s.entries.flatMap(x=>x.migrationItems||[]).find(x=>x.at===m.at)||{at:m.at,items:{}})}))
  const [e,set]=useState(()=>drafts.get(key)?.value||initial)
  const required=e.status==='已发布'
  const stale=drafts.has(key)&&drafts.get(key).base!==JSON.stringify(initial)
  useEffect(()=>{publishRecords(ctx,key)},[key])
  function changeVersion(v){
    const versions=ctx.view.nextVersions??=new Map()
    if(v)versions.set(key,v)
    else versions.delete(key)
    setVersion(v);publishRecords(ctx,key)
  }
  function patch(fields){
    const value={...e,...fields}
    const base=drafts.get(key)?.base??JSON.stringify(initial)
    if(JSON.stringify(value)===base&&!stale)drafts.delete(key)
    else drafts.set(key,{base,value})
    publishRecords(ctx,key)
    set(value)
  }
  const target=x=>[x.game&&'游戏 '+x.game,x.library,x.libraryVersion].filter(Boolean).join(' · ')
  const compile=!s.compile?'无匹配记录':(s.compile.passed?'通过':'失败')+' · '+when(s.compile.at)
  const readback=e.saves.filter(x=>x.status==='已验证').length+' / 3 已验证'
  const migration=s.migrations.at(-1)
  const previousLibrary=migration?.to&&lib(migration.to)===s.library?lib(migration.from):last?.library
  const changes=[[last?.game?'游戏 '+last.game+' → '+(e.game||'未填写'):'游戏 '+(e.game||'未填写'),coverage(last?.game,e.game)],
    [(previousLibrary?previousLibrary+' '+(previousLibrary===last?.library?last.libraryVersion||'':'')+' → ':'')+s.library+' '+(e.libraryVersion||''),previousLibrary==='BaseLib'&&s.library==='RitsuLib'?'T073 · 基础库迁移':null]]
    .map(([change,ref],i)=>[change,...compatibility(ref,s.compile,e.saves).map(({tone,label,detail},col)=>
      h(Fragment,null,h('span',{className:'rel-status','data-tone':tone},label),col===0?
        button(i?'T073 · 基础库迁移':'T072 · 游戏版本迁移',()=>ctx.navigate('migration-guide',{topic:i?'sts2-t073':'sts2-t072'})):detail&&hint(detail)))])
  const confirmation=[s.version,e.status,target(e),e.tag,e.location,e.installed?'已安装':'安装未确认',e.tested?'已实测':'未进游戏实测',e.testNote,
    ...e.saves.map(x=>saveLabels[x.key]+' · '+x.status+' '+x.note),
    ...e.migrationItems.map(m=>when(m.at)+' '+Object.entries(m.items).map(([k,v])=>migrationLabels[k]+' '+v).join('、'))].filter(Boolean).join('\n')
  return h(Fragment,null,
    h(Fragment,null,h('h3',null,'当前版本'),h('div',{className:'cards4'},metric('Mod 版本',s.version,e.status+' · '+(s.file||'未找到清单')),
      metric('兼容目标',e.game||'未填写',s.library+' '+(e.libraryVersion||'')),
      metric('最近发布',recent[0]?.version,recent[0]?.location||'暂无发布位置'),
      metric('兼容性',!s.compile?'待编译':s.compile.passed?'编译通过':'编译失败',readback)),
      row(h('b',null,'待核对：'+([!s.compile?.passed&&'编译',!e.installed&&'安装',!e.tested&&'游戏实测',e.saves.some(x=>x.status==='未验证')&&'旧档回读'].filter(Boolean).join('、')||'无')),
        e.saves.some(x=>x.status==='不支持')&&h('span',{className:'rel-status','data-tone':'fail'},'旧档存在不支持项，请核对兼容风险'),
        drafts.has(key)&&hint('发布记录未保存 · 本次会话保留'),
        button('保存核对与发布记录',()=>ask({title:required?'确认发布记录':'保存到 .modstudio/records/releases.json',
          action:'release-save',audit:required,folder:saved?.releaseCheck?.folder,args:{entry:e},
          summary:[['发布状态',e.status],['兼容目标',target(e)],['对应标签',e.tag],['发布位置',e.location],
            ['安装与实测',[e.installed?'已安装':'未确认安装',e.tested?'已实测':'未实测',e.testNote].filter(Boolean).join(' · ')],
            ...e.saves.map(x=>[saveLabels[x.key],[x.status,x.note].filter(Boolean).join(' · ')]),
            ...e.migrationItems.map(m=>['迁移 '+when(m.at),Object.entries(m.items).map(([k,v])=>migrationLabels[k]+' '+v).join('、')])].filter(([,v])=>v),
          detail:confirmation+'\n只登记记录，不会上传或发布。'}),!s.version||stale,true)),
      stale&&row(h('span',{role:'alert'},'核对记录已在其他地方修改。请先复制需要保留的输入。'),button('放弃草稿并载入最新记录',()=>{drafts.delete(key);set(initial);publishRecords(ctx,key)})),
      row(input('新版本号',version,changeVersion,'0.2.0',64),button('修改版本号',()=>ask({title:'修改清单版本号',action:'release-version',args:{version},
        detail:s.file+'\n'+s.version+' → '+version+'\n只更新清单。请先保存本页尚未记录的内容。'}),!s.file||!version||version===s.version),
        button('前往 Git 仓库打标签',()=>ctx.navigate('git')))),
    box('兼容性',row(input('游戏目标版本',e.game,game=>patch({game}),'0.113.0',50),
      input(s.library+' 目标版本',e.libraryVersion,libraryVersion=>patch({libraryVersion}),'',50)),
      table(['变化','教程覆盖','实际编译','旧档回读'],changes),
      hint('教程覆盖按知识库 T072 与 T073 的迁移区间匹配。有参考资料不代表已经兼容。'),
      hint('实际编译取自本机验证页，按 Mod 版本和基础库匹配。手填的游戏与库版本还需人工核对。'),
      hint('旧档回读以旧存档副本加载、另存并重新进入的结果为准。'),
      row(button('前往验证',()=>ctx.navigate('verify')))),
    ...s.migrations.map((m,i)=>box('迁移记录 · '+lib(m.from)+' → '+lib(m.to),hint(when(m.at)),
      row(...Object.entries(migrationLabels).map(([key,label])=>select(label,e.migrationItems[i].items[key]||'未处理',
        ['未处理','处理中','已对照','不适用','未验证','已验证'],value=>patch({migrationItems:e.migrationItems.map((x,j)=>i===j?{...x,items:{...x.items,[key]:value}}:x)})))))),
    box((s.version||'当前版本')+' 的核对记录',reviewStep(1,s.version,'源码改号',s.version?'清单版本为 '+s.version:'缺少版本号'),
      reviewStep(2,s.compile?.passed,'编译',compile+(s.compile?' · '+s.compile.errors+' 个错误 · '+s.compile.warnings+' 个警告':'')),
      reviewStep(3,e.installed,check('已安装替换构建包',e.installed,installed=>patch({installed})),'人工确认：把构建包放进游戏 mods 目录'),
      reviewStep(4,e.tested,check('游戏内已加载并实测',e.tested,tested=>patch({tested})),'人工确认：在游戏里加载并测试受影响内容'),
      e.tested&&hint(e.testedAt?'实测确认时间 '+when(e.testedAt):'保存时记录实测确认时间'),
      s.issues.length>0&&table(['本版本已解决的问题','记录时间'],s.issues.map(x=>[x.title,when(x.at)])),
      input('实测范围与问题记录',e.testNote,testNote=>patch({testNote}),'',500)),
    box('旧档回读明细',...e.saves.map((x,i)=>{
      const change=fields=>patch({saves:e.saves.map((v,j)=>i===j?{...v,...fields}:v)})
      return h('div',{className:'mg',key:x.key},h('b',null,saveLabels[x.key]),h('select',{className:'sel','aria-label':saveLabels[x.key],value:x.status,onChange:event=>change({status:event.target.value})},...['未验证','已验证','不支持','无此数据'].map(status=>h('option',{key:status},status))),h('input',{className:'txt','aria-label':saveLabels[x.key]+'说明',placeholder:'说明',maxLength:500,value:x.note,onChange:event=>change({note:event.target.value})}))
    }),hint('只记录已验证的结论。新开一局成功不能证明旧存档兼容，回退代码也不会回退存档。')),
    box('发布记录',row(select('状态',e.status,['开发中','已发布'],status=>patch({status})),
      input('对应标签',e.tag,tag=>patch({tag}),'',100),input('发布位置',e.location,location=>patch({location}))),
      table(['版本','状态','对应标签','兼容目标','迁移时间','发布位置'],[e,...s.entries.filter(x=>x!==saved)].map(x=>[x.version,x.status,x.tag,target(x),when(x===e?migration?.at:x.migratedAt),x.location])),
      hint('手动登记发布位置。保存不会打包、打标签、上传或发布。')))
}

function HistoryRestore({ctx,s,ask}){
 const [oid,change]=useState(s.recent[0]?.oid||s.head),[files,list]=useState(null),[file,selectFile]=useState('')
 const [preview,show]=useState(null),[busy,lock]=useState(false),[error,fail]=useState('')
 function choose(value){change(value.trim().toLowerCase());show(null);list(null);selectFile('');fail('')}
 async function read(path){
  lock(true);fail('');show(null)
  if(!path){selectFile('');list(null)}
  try{
   const result=await ctx.api('studio-git-restore',{projectRoot:ctx.state.root,parentRoot:s.parentRoot,revision:s.revision,oid,...(path?{file:path}:{})})
   if(path)show(result)
   else {list(result.files);selectFile(result.files[0]||'')}
  }catch(e){fail(e.message||'读取历史失败，请刷新。')}
  finally{lock(false)}
 }
 const choices=s.recent.map(c=>[c.oid,c.oid.slice(0,8)+' · '+c.subject.slice(0,64)])
 const complete=oid.length===s.head.length&&/^[a-f0-9]+$/.test(oid)
 const confirm=()=>ask({title:'确认恢复单个文件',action:'git-restore',args:{file,oid,stamp:preview.stamp},
   detail:file+'\n来源提交 '+oid+'\n会替换此文件的当前内容并保留上次保存前的备份。Git 暂存区和提交历史保持原样。'})
 return box('从本地提交恢复源码',
  hint('选择当前分支的提交，或粘贴完整提交编号。仅恢复同路径、已跟踪的手写 Scripts C# 文件，单个文件上限 512 KiB。'),
  row(pick('最近提交',choices.some(([id])=>id===oid)?oid:'',[['','输入其他提交编号'],...choices],choose,busy),
   input('完整提交编号',oid,choose,'当前分支上的提交',s.head.length,busy),button('读取文件列表',()=>read(),busy||!complete||!s.branch)),
  !s.branch&&hint('请先切换到一个本地分支。'),
  files&&(files.length?row(pick('历史文件',file,files.map(x=>[x,x]),v=>{selectFile(v);show(null);fail('')},busy),
   button('与当前文件比较',()=>read(file),busy||!file)):hint('此提交没有可选的 Scripts 源码。')),
  busy&&hint('正在读取本地仓库…'),error&&h('p',{role:'alert'},error),
  preview&&h('div',null,h('strong',null,file),preview.normalized&&hint(' 已沿用当前文件的 BOM 和换行格式。'),
   h(HistoryDiff,{pair:preview,from:'当前文件',to:'恢复后'}),
   preview.before===preview.after?hint('内容一致，无需恢复。'):row(button('恢复此版本…',confirm,busy,true),
     hint('确认前不会写入。恢复后可在代码结构的文件操作中撤销。'))))
}
function HistoryCompare({ctx,s}){
 const [from,start]=useState(s.recent[1]?.oid),[to,end]=useState(s.recent[0]?.oid)
 const [comparison,show]=useState(null),[pair,open]=useState(null),[error,fail]=useState(''),[busy,lock]=useState(false)
 if(s.recent.length<2)return hint('至少需要两次涉及当前工程的本地提交才能比较。')
 const choices=s.recent.map(c=>[c.oid,c.oid.slice(0,8)+' · '+c.subject.slice(0,64)])
 function choose(set,value){set(value);show(null);open(null);fail('')}
 async function read(file){
  lock(true);fail('');open(null)
  if(!file)show(null)
  try{
   const result=await ctx.api('studio-git-compare',{projectRoot:ctx.state.root,parentRoot:s.parentRoot,revision:s.revision,from,to,...(file?{file}:{})})
   if(file)open(result);else show(result)
  }catch(e){fail(e.message||'读取历史失败，请刷新或在 Git 客户端核对。')}
  finally{lock(false)}
 }
 return box('比较两次提交',
  hint('仅比较当前工程最近八次提交中的文本文件。只读，不影响工作树或暂存区。'),
  row(pick('基准',from,choices,v=>choose(start,v),busy),pick('目标',to,choices,v=>choose(end,v),busy),button(busy?'读取中…':'只读比较',()=>read(),busy||from===to)),
  error&&h('div',{role:'alert'},error),
  comparison&&h('div',null,hint(comparison.files.length+' 个可查看文件 · 跳过 '+comparison.skipped+' 项受限路径或非文本类型'),
   h('div',{style:{maxHeight:'180px',overflow:'auto'}},...comparison.files.map(f=>h('div',{key:f.path},button(({A:'新增',D:'删除',M:'修改'})[f.status]+' · '+f.path,()=>read(f.path),busy))))),
  pair&&h('div',null,h('strong',null,pair.path),hint('高亮首尾差异之间的区间。常见凭据模式已遮蔽。'),
   h(HistoryDiff,{pair,from:from.slice(0,8),to:to.slice(0,8)})))
}
function HistoryDiff({pair,from,to}){
 const left=pair.before?.split('\n')||[],right=pair.after?.split('\n')||[]
 let lead=0,tail=0
 while(lead<Math.min(left.length,right.length)&&left[lead]===right[lead])lead++
 while(tail<Math.min(left.length,right.length)-lead&&left.at(-tail-1)===right.at(-tail-1))tail++
 function pane(name,source,lines,mode){
  return h('div',{style:{minWidth:0}},h('strong',null,name+(mode?' · '+mode:'')),
   h('pre',{style:{overflow:'auto',maxHeight:'36vh',whiteSpace:'pre',userSelect:'text'}},
    source==null?'此版本不存在':source===''?'空文件':[
     lines.slice(0,lead).join('\n')+(lead?'\n':''),
     h('mark',{key:'delta',style:{background:'#e9ac4238',color:'inherit'}},lines.slice(lead,lines.length-tail).join('\n')),
     (tail?'\n':'')+lines.slice(lines.length-tail).join('\n')]))
 }
 return h('div',{style:{display:'grid',gridTemplateColumns:'repeat(2,minmax(0,1fr))',gap:12}},
    pane(from,pair.before,left,pair.oldMode),pane(to,pair.after,right,pair.newMode))
}
