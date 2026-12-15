import {Fragment,useEffect,useLayoutEffect,useRef,useState} from 'react'
import {createPortal} from 'react-dom'
import {studioElement as h} from '../client-bridge.mjs'
import {btn,hint} from './content-ui.mjs'
import {FeedbackAI,checkScreenshots} from './feedback-ai.mjs'
import {DebugScenario} from './debug-scenario.mjs'

const labels={title:'问题标题',steps:'复现步骤',actual:'实际表现',expected:'预期表现',related:'相关内容',log:'游戏日志',normal:'正常情境',boundary:'边界情境'}
const limits={title:120,related:200,log:32000}
const actions={create:'新增',replace:'覆盖',keep:'保留'}
const statuses={running:'测试已启动','recovery-required':'需恢复',restored:'已恢复','rolled-back':'已回滚'}
const pending=run=>['running','recovery-required'].includes(run?.status)
const currentRun=({run,revision})=>run?.status==='running'&&run.revision===revision&&run.runId
const identity=({revision,issuesRevision})=>({revision,issuesRevision})
// Keep unfinished retests of other issues only while the same fix is under review.
export const retestKey=(data,item)=>JSON.stringify([item?.id,item?.fixedRev,item?.fixedStamp,
  item?.history?.findLast(e=>e.status==='待复测')?.at,data?.revision])
const shortRev=rev=>rev?.length>14?rev.slice(0,12):rev
const present=s=>typeof s==='string'&&!!s.trim()
const imageData=/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/
const note=(text,alert=false)=>h('p',{className:alert?'impl-alert':'impl-note'},text)
const row=(...children)=>h('div',{className:'tw-row'},...children)
const pair=(...children)=>h('div',{className:'impl-controls'},...children)
const label=(text,element)=>h('label',{className:'impl-field'},text,element)
const check=(text,checked,onChange)=>h('label',{className:'tw-check'},
  h('input',{type:'checkbox',checked:!!checked,onChange:e=>onChange(e.target.checked)}),text)
function field(key,draft,edit,placeholder){
  const line=['title','related'].includes(key)
  return label(labels[key],h(line?'input':'textarea',{'aria-label':labels[key],value:draft[key]??'',placeholder,
    maxLength:limits[key]||4000,rows:line?undefined:key==='log'?4:2,onChange:e=>edit({[key]:e.target.value})}))
}

export function deploymentRequest(data,preview,confirmed){
  if(pending(data.run)||preview?.state!=='preview'||!present(preview.token)||!present(preview.target)||!present(preview.backup)||
    !present(preview.revision)||preview.revision!==data.revision||preview.version!==data.version||
    !Array.isArray(preview.files)||!preview.files.length||preview.files.some(f=>!present(f.name)||!present(f.hash)||!Object.hasOwn(actions,f.action)))
    throw Error('部署范围不完整或工程已变化，请重新读取并预览。')
  if(preview.exportNotice&&!confirmed)throw Error('请核对导出文件的来源。')
  return {token:preview.token,confirm:true,...(preview.exportNotice?{confirmExport:true}:{})}
}

function validate(key,value,required=true){
  if(required&&!present(value))throw Error('请填写'+labels[key]+'。')
  const limit=limits[key]||4000
  if(value?.length>limit)throw Error(labels[key]+'最多 '+limit+' 字。')
}
function reviewAttachments(files){
  if(files.length>4)throw Error('最多附 4 份截图或文本。')
  const result=files.map(({name,data,text})=>{
    if(!present(name))throw Error('附件名称缺失。')
    if(data!=null){
      if(!imageData.test(data)||data.split(',')[1].replace(/=+$/,'').length*3/4>2*1024*1024)
        throw Error('仅接受 2 MiB 以内的 PNG、JPEG、WebP 截图。')
      return {name,data}
    }
    if(!present(text)||text.length>32000)throw Error('文本附件需包含 1 至 32000 字。')
    return {name,text}
  })
  if(new TextEncoder().encode(JSON.stringify(result)).length>5*1024*1024)throw Error('附件总量超过 5 MiB，请移除部分附件。')
  return result
}
const hasFeedback=draft=>Object.entries(draft).some(([key,value])=>
  key==='attachments'?value?.length:!['source','generated'].includes(key)&&value)
export const staleFeedback=(data,draft)=>!!draft.source&&
  (draft.source.version!==data.version||draft.source.revision!==data.revision)
export function bindFeedback(data,draft){
  if(!hasFeedback(draft))return {attachments:[]}
  return {...draft,source:{version:data.version,revision:data.revision}}
}
export function moveFeedback(data,draft){
  return bindFeedback(data,{...draft,runId:''})
}
function requireCurrent(data,draft){
  if(staleFeedback(data,draft))throw Error('草稿来自其他修订，请先在手动反馈中核对版本和实测材料。')
}
// Only replace an entire, unique block bounded by line breaks. A shorter command
// can be a prefix of a longer command even when their targets differ.
function updateBlock(key,current,previous,value){
  if(!current)return value
  if(!previous)return current+'\n'+value
  const text='\n'+current+'\n',block='\n'+previous+'\n'
  const at=text.indexOf(block)
  if(at<0||at!==text.lastIndexOf(block))
    throw Error('上次生成的'+labels[key]+'已修改或重复，未合并。请在手动反馈中核对，恢复原块或清空该栏后重试。')
  return current.slice(0,at)+value+current.slice(at+previous.length)
}
export function mergeScenario(data,draft,fields){
  requireCurrent(data,draft)
  if(draft.runId&&draft.runId!==currentRun(data)||fields.designId&&draft.designId&&draft.designId!==fields.designId||
    fields.file&&draft.file&&draft.file!==fields.file)
    throw Error('已有反馈关联了其他设计、文件或旧运行。请先保存这份反馈，再生成新的。')
  const next={...draft,generated:{}}
  for(const key of ['steps','expected']){
    next[key]=updateBlock(key,draft[key],draft.generated?.[key],fields[key])
    validate(key,next[key])
    next.generated[key]=fields[key]
  }
  for(const key of ['title','related']){
    if(!draft[key]||draft[key]===draft.generated?.[key])next[key]=next.generated[key]=fields[key]
  }
  for(const key of ['designId','file'])if(fields[key])next[key]=fields[key]
  return bindFeedback(data,next)
}
export function feedbackRequest(data,draft){
  requireCurrent(data,draft)
  const {runId,file,designId}=draft
  if(runId&&currentRun(data)!==runId)throw Error('本次运行与当前工程修订不匹配，请核对材料后改为手动反馈。')
  if(file&&!data.files.includes(file)||designId&&!data.entries.some(item=>item.id===designId))
    throw Error('原关联已失效，请重新选择。')
  const issue={attachments:reviewAttachments(draft.attachments||[])}
  for(const key of ['title','actual','expected','steps','related','log']){
    const value=draft[key]??''
    validate(key,value,!['related','log'].includes(key))
    issue[key]=value
  }
  if(file)issue.file=file
  if(designId)issue.designId=designId
  return {...identity(data),issue,...(runId?{runId}:{})}
}
export function issueRequest(data,issue,action,answers={}){
  const request={...identity(data),id:issue.id,confirm:true}
  if(action==='close'&&issue.status==='待复测'&&issue.fixedRev&&issue.fixedRev===data.revision){
    validate('normal',answers.normal)
    validate('boundary',answers.boundary)
    return {...request,normal:answers.normal,boundary:answers.boundary}
  }
  if(action==='reopen'&&issue.status==='已关闭'||action==='fixed'&&['待修复','待复测'].includes(issue.status))return request
  throw Error('问题状态或修订不匹配，请重新核对。')
}
export function issueLinks({designId,docId,file}){
  const links=[]
  if(designId)links.push({text:'查看关联规则',page:'code',args:{section:'rules',ruleItem:designId}})
  if(docId)links.push({text:'查看设计原文',page:'design',args:{id:docId,section:designId}})
  if(file)links.push({text:'查看实现文件',page:'code',args:{file}})
  return links
}

function paths(item){
  return h(Fragment,null,
    h('dl',{className:'tw-list'},
      h('dt',null,'部署目标'),h('dd',null,item.target),
      h('dt',null,'备份目录'),h('dd',null,item.backup),
      h('dt',null,'工程修订'),h('dd',null,item.version,' · ',item.revision)),
    h('ul',{className:'tw-files'},item.files?.map(f=>h('li',{key:f.name},
      h('b',null,actions[f.action]),h('span',null,f.name),h('code',null,f.hash)))))
}

export function TestDeployment({data,preview,inspect,restore,deploy,confirmed,approve,feedback}){
  const {run,compile}=data
  return h(Fragment,null,
    row(h('b',null,'辅助测试'),hint(compile?compile.passed?'上次编译通过，部署前还需核对产物。':'上次编译失败，请先修复并重新编译。':'暂无编译记录。')),
    compile?.tail&&h('details',{className:'impl-material'},h('summary',null,'最近编译输出'),h('pre',null,Array.isArray(compile.tail)?compile.tail.join('\n'):compile.tail)),
    run&&h('section',{className:'batch-section'},
      row(h('b',null,statuses[run.status]),hint('运行编号 · '+run.runId)),
      paths(run),
      !!run.blocked?.length&&note('以下文件需人工核对，无法自动恢复。\n'+run.blocked.join('\n'),true),
      pending(run)&&hint('退出游戏后再恢复。仅恢复本次变更，外部修改会阻止覆盖。'),
      pending(run)&&row(btn('确认恢复测试前的文件',restore,'tiny'),btn('去填写反馈',feedback,'tiny accent'))),
    !pending(run)&&row(btn('预览部署',inspect,'tiny accent'),btn('去填写反馈',feedback,'tiny')),
    preview?.state==='manual'&&note(preview.reason||'当前环境仅支持手动反馈。'),
    preview?.state==='preview'&&h('section',{className:'batch-section'},
      h('b',null,'核对部署范围'),paths(preview),
      note('确认后备份被覆盖的文件，再替换、核对并启动游戏。测试结束后请返回此页恢复原文件并移除本次新增文件。'),
      preview.exportNotice&&note(preview.exportNotice,true),
      preview.exportNotice&&check('确认这批导出文件来自当前工程',confirmed,approve),
      row(btn('确认部署并启动游戏',deploy,'tiny accent',{disabled:!!preview.exportNotice&&!confirmed}))))
}

async function importAttachment(file){
  const name=file.name
  if(/\.(txt|log)$/i.test(name)){
    if(file.size>128000)throw Error('文本附件最多 32000 字。')
    return {name,text:await file.text()}
  }
  if(!/^image\/(png|jpeg|webp)$/.test(file.type)||file.size>2*1024*1024)throw Error('请选择 PNG、JPEG、WebP 截图（每张不超过 2 MiB）或 TXT、LOG 文本。')
  const data=await new Promise((resolve,reject)=>{
    const reader=new FileReader()
    reader.onload=()=>resolve(reader.result)
    reader.onerror=()=>reject(Error('无法读取 '+name))
    reader.readAsDataURL(file)
  })
  return {name,data}
}

function attachments(files,edit){
  return files?.map(({name,data,text},i)=>h('section',{className:'tw-attachment',key:i},
    row(h('b',null,name),edit&&btn('移除',()=>edit({attachments:files.filter((f,j)=>i!==j)}),'tiny',{'aria-label':'移除 '+name})),
    data&&imageData.test(data)?h('img',{src:data,alt:name}):edit?
      label('附件内容',h('textarea',{'aria-label':'附件内容',value:text??'',maxLength:32000,onChange:e=>edit({attachments:files.map((f,j)=>i===j?{name,text:e.target.value}:f)})})):
      h('pre',null,text)))
}

export function FeedbackForm({data,draft,edit,importFiles,readLog}){
  const current=currentRun(data)
  const selected=data.entries.find(item=>item.id===draft.designId)
  return h(Fragment,null,
    hint('填写游戏中的表现。保存前可以核对、删改日志和截图，材料只保存在本机。'),
    field('title',draft,edit,'用一句话概括问题'),
    pair(field('actual',draft,edit),field('expected',draft,edit)),
    field('steps',draft,edit,'从什么状态开始，依次做了什么？'),
    pair(label('关联设计',h('select',{'aria-label':'关联设计',value:draft.designId||'',onChange:e=>{
      const item=data.entries.find(item=>item.id===e.target.value)
      edit({designId:e.target.value,file:item?.files?.length===1&&data.files.includes(item.files[0])?item.files[0]:''})
    }},h('option',{value:''},'不关联'),data.entries.map(item=>h('option',{value:item.id,key:item.id},item.name+' · '+item.id)))),
    label('关联实现',h('select',{'aria-label':'关联实现',value:draft.file||'',onChange:e=>edit({file:e.target.value})},h('option',{value:''},'不关联'),
      data.files.map(file=>h('option',{value:file,key:file},file+(selected?.files?.includes(file)?' · 关联文件':'')))))),
    field('related',draft,edit,'可选，补充涉及的角色、卡牌或机制'),
    (current||draft.runId)&&row(
      check('关联运行 '+(draft.runId||current),draft.runId,checked=>edit({runId:checked?current:''})),
      current&&btn('读取本次日志',readLog,'tiny'),hint('读取后追加到下方，并关联本次运行。')),
    !current&&data.run?.status==='running'&&note('部署的修订与当前工程不一致。请手动提供与当前工程相符的实测材料。',true),
    field('log',draft,edit,'可选，粘贴或读取后删去无关内容'),
    label('截图或文本附件',h('input',{type:'file',multiple:true,accept:'image/png,image/jpeg,image/webp,.txt,.log',
      onChange:e=>{const files=[...e.target.files];e.target.value='';if(files.length)importFiles(files)}})),
    hint('最多 4 份，PNG / JPEG / WebP 每张不超过 2 MiB，TXT / LOG 每份最多 32000 字。'),
    attachments(draft.attachments,edit))
}

export function FeedbackSummary({data,issue,runId}){
  const entry=data.entries.find(item=>item.id===issue.designId)
  const rules=issue.ruleIds??entry?.ruleIds
  const fields=[
    ['反馈版本',[issue.version??data.version,shortRev(issue.revision??data.revision)].join(' · ')],
    ['运行编号',runId||issue.runId],['关联设计',issue.designId],['关联规则',rules?.join('、')],['实现文件',issue.file],
    ...['related','steps','actual','expected','log'].map(key=>[labels[key],issue[key]])]
  return h(Fragment,null,
    h('b',null,issue.title),
    h('dl',{className:'tw-list'},fields.filter(([,value])=>value).map(([title,value])=>h(Fragment,{key:title},
      h('dt',null,title),h('dd',null,value)))),
    attachments(issue.attachments))
}

export function Retest({data,issue,answers,edit,act}){
  const stale=issue.status==='待复测'&&(issue.staleFix||issue.fixedRev!==data.revision)
  if(issue.status==='已关闭')return row(btn('确认问题复发，重新打开',()=>act('reopen'),'tiny'))
  if(issue.status==='待修复'||stale)return h(Fragment,null,
    stale&&note('工程已变化，旧修订的实测不能关闭当前问题。请先核对当前版本的修复。',true),
    row(btn('确认当前版已修复，转为待复测',()=>act('fixed'),'tiny')))
  return h('section',{className:'batch-section'},
    h('b',{title:issue.fixedRev},'复测当前修订 · '+shortRev(issue.fixedRev)),
    pair(field('normal',answers,edit,'记录正常操作及游戏结果'),field('boundary',answers,edit,'记录极限或异常条件下的结果')),
    row(btn('确认当前版两项游戏实测通过，关闭问题',()=>act('close'),'tiny accent',
      {disabled:!present(answers.normal)||!present(answers.boundary)})))
}

const empty=()=>({attachments:[]})
const tabs={form:'手动反馈',deploy:'辅助测试',debug:'深度调试',issues:'问题与复测'}
export function TestWorkflow({ctx,seed}){
  const [open,show]=useState(null)
  const key=JSON.stringify([ctx.state.root,ctx.state.project?.modId])
  const dialog=open===key&&h(TestDialog,{ctx,key,seed,close:()=>show(null)})
  const root=typeof document!=='undefined'&&document.getElementById('studio')
  return h(Fragment,null,
    btn(seed?'转为测试反馈':'游戏测试与反馈',()=>show(key),'tiny',
      {disabled:!!ctx.busy||!!ctx.compiling||!ctx.state.project?.modId||!ctx.state.root}),
    dialog&&root?createPortal(dialog,root):dialog)
}

function TestDialog({ctx,seed,close}){
  const projectRoot=ctx.state.root,modId=ctx.state.project.modId
  const panel=useRef(null),active=useRef(false),running=useRef(false)
  const [data,load]=useState(null),[tab,change]=useState('form'),[draft,write]=useState(()=>({...empty(),...seed}))
  const [selected,select]=useState(''),[answers,answer]=useState({})
  const [preview,review]=useState(null),[confirmed,approve]=useState(false),[submission,prepare]=useState(null)
  const [busy,lock]=useState(false),[error,warn]=useState(''),[message,tell]=useState(''),[leaving,leave]=useState(null)
  const item=data?.issues.find(i=>i.id===selected)||data?.issues[0]
  const answerId=retestKey(data,item)
  const disabled=busy||!!ctx.busy||!!ctx.compiling
  const current=()=>active.current&&ctx.isCurrentProject?.()!==false
  const call=(action,body)=>ctx.api('entry-test-'+action,{projectRoot,modId,...body})
  const stale=data&&staleFeedback(data,draft)
  const edit=patch=>write(prev=>staleFeedback(data,prev)?prev:bindFeedback(data,{...prev,...patch}))
  function applyScenario(fields){
    try{write(mergeScenario(data,draft,fields))}
    catch(error){warn(error.message);tell('');return}
    switchTab('form')
    tell('已保留原有反馈并加入复现步骤，请核对预期，填写实测结果。')
  }
  useLayoutEffect(()=>{
    active.current=true
    const backdrop=panel.current?.closest('.ms2-modalBackdrop')
    const focus=panel.current?.ownerDocument.activeElement
    const siblings=backdrop?[...backdrop.parentElement.children].filter(n=>n!==backdrop&&!n.inert):[]
    for(const n of siblings)n.inert=true
    panel.current?.focus({preventScroll:true})
    return ()=>{
      active.current=false
      for(const n of siblings)n.inert=false
      if(focus?.isConnected)focus.focus({preventScroll:true})
    }
  },[])
  useLayoutEffect(()=>{
    const body=panel.current?.querySelector('.impl-content')
    if(body)body.scrollTop=0
  },[tab,submission,item?.id])
  useEffect(()=>{
    const timer=setTimeout(()=>refresh(true),0)
    return ()=>clearTimeout(timer)
  },[])
  async function work(fn){
    if(running.current||!current())return
    running.current=true;lock(true);warn('');tell('');leave(null)
    try{await fn()}
    catch(e){if(current())warn(e.message)}
    finally{running.current=false;if(active.current)lock(false)}
  }
  function reset(next){
    load(next);review(null);approve(false);prepare(null)
    if(!next.restricted)write(prev=>prev.source?prev:bindFeedback(next,prev))
    if(data){
      const valid=new Set(next.issues.filter(i=>i.status==='待复测'&&!i.staleFix&&i.fixedRev===next.revision).map(i=>retestKey(next,i)))
      answer(prev=>Object.fromEntries(Object.entries(prev).filter(([key])=>valid.has(key))))
    }
    if(next.message)tell(next.message)
  }
  function refresh(first=false){
    return work(async()=>{
      const next=await call('read',{})
      if(!current())return
      reset(next)
      if(first&&!seed&&pending(next.run))change('deploy')
    })
  }
  function switchTab(to){
    change(to);warn('');tell('');review(null);approve(false);leave(null)
  }
  function dismiss(link){
    if(running.current||!current())return
    const go=()=>{close();if(link)ctx.navigate(link.page,link.args)}
    const dirty=hasFeedback(draft)||
      Object.values(answers).some(value=>value.normal||value.boundary)
    if(dirty)leave(()=>go)
    else go()
  }
  function inspect(){
    work(async()=>{
      review(null);approve(false)
      const result=await call('preview',{})
      if(!current())return
      if(result.state!=='manual')deploymentRequest(data,result,true)
      review(result)
    })
  }
  function mutate(action,body){
    work(async()=>{
      review(null);approve(false)
      try{
        const result=await call(action,body())
        if(!current())return
        reset(result)
        if(action==='save'){
          write(empty());change('issues')
          select(result.issues.find(i=>!data.issues.some(old=>old.id===i.id))?.id||'')
          tell('反馈已保存在本机。')
        }
      }catch(e){
        if(!current())return
        if(action==='deploy'||action==='restore'){
          try{const next=await call('read',{});if(current())reset(next)}
          catch{throw Error(e.message+' 请重新读取并核对测试文件状态。')}
        }
        throw e
      }
    })
  }
  function importFiles(files){
    work(async()=>{
      if((draft.attachments?.length||0)+files.length>4)throw Error('最多附 4 份截图或文本。')
      const added=await Promise.all(files.map(importAttachment))
      if(current())edit({attachments:reviewAttachments([...(draft.attachments||[]),...added])})
    })
  }
  function readLog(){
    work(async()=>{
      const runId=currentRun(data)
      if(!runId)throw Error('缺少对应当前版本的运行记录。')
      const result=await call('log',{runId})
      if(!current())return
      if(result.text){
        const log=[draft.log,result.text].filter(Boolean).join('\n')
        edit({log,runId})
        if(log.length>limits.log)warn('日志已追加，请在预览前删减至 32000 字以内。')
      }
      tell(result.message||(result.text?'已追加到日志框，请删去无关内容。':'本次运行暂无日志。'))
    })
  }
  function issues(){
    if(!item)return hint('尚无问题。实测后可以在「手动反馈」中保存第一条记录。')
    const values=answers[answerId]||{}
    return h(Fragment,null,
      label('选择问题',h('select',{'aria-label':'选择问题',value:item.id,onChange:e=>{select(e.target.value);tell('');warn('')}},
        data.issues.map(i=>h('option',{key:i.id,value:i.id},i.status+' · '+i.title)))),
      row(h('b',null,item.status),...issueLinks(item).map(link=>btn(link.text,()=>dismiss(link),'tiny',{key:link.text}))),
      h(FeedbackSummary,{data,issue:item}),
      h(Retest,{data,issue:item,answers:values,edit:patch=>answer({...answers,[answerId]:{...values,...patch}}),
        act:action=>mutate(action,()=>issueRequest(data,item,action,values))}),
      !!item.history?.length&&h('details',{className:'impl-material',key:'history-'+item.id},
        h('summary',null,'处理与复测历史 · '+item.history.length),
        h('ol',null,item.history.map((record,index)=>h('li',{key:index},record.status,' · ',new Date(record.at).toLocaleString(),' · ',record.revision,
          record.normal&&h('p',null,'正常情境 · ',record.normal),record.boundary&&h('p',null,'边界情境 · ',record.boundary))))),
      h(FeedbackAI,{key:item.id,ctx,issue:item,revision:data.revision,onChange:()=>refresh(),onNavigate:link=>dismiss(link)}))
  }
  const command=(name,fn,accent=false)=>btn(name,fn,accent?'accent':'',{disabled})
  return h(ctx.Modal,{title:'游戏测试与反馈 · '+modId+(data?.version?' · '+data.version:''),wide:true,onClose:()=>dismiss()},
    h('div',{className:'impl-panel batch-panel fs-panel tw-panel',ref:panel,tabIndex:-1},
      data&&!submission&&!data.restricted&&h('div',{className:'fs-tabs',role:'group','aria-label':'游戏测试'},
        Object.entries(tabs).map(([key,text])=>btn(text,()=>switchTab(key),'tiny',{key,disabled,'aria-pressed':key===tab})),
        hint('当前修订 · '+shortRev(data.revision))),
      h('div',{className:'impl-content'},!data?hint(error?'无法读取本地记录。':'正在读取本地记录…'):
        h('fieldset',{disabled:disabled||!!leaving},
          data.restricted?h(Fragment,null,note(data.message,true),paths(data.run),
            pending(data.run)&&btn('确认恢复测试前的文件',()=>mutate('restore',()=>({runId:data.run.runId,confirm:true})),'tiny')):
          submission?h(Fragment,null,note('确认后仅保存到本机。请先检查截图和日志，移除无关或敏感内容。'),
            h(FeedbackSummary,{data,...submission})):
          tab==='form'?h(Fragment,null,
            stale&&h('div',{className:'impl-alert',role:'alert'},
              h('p',null,'反馈草稿来自 '+draft.source.version+' · '+shortRev(draft.source.revision)+'，当前为 '+data.version+' · '+shortRev(data.revision)+'。'),
              h('p',null,'请核对步骤、实际表现、日志和附件是否适用于当前修订。移入时保留内容并解除旧运行关联。'),
              btn('已核对，移至当前修订',()=>{write(moveFeedback(data,draft));warn('');tell('请按当前修订复测后再保存。')},'tiny')),
            h('fieldset',{disabled:stale},h(FeedbackForm,{data,draft,edit,importFiles,readLog}))):
          tab==='debug'?h(DebugScenario,{ctx,data,onFeedback:applyScenario,blocked:stale}):
          tab==='deploy'?h(TestDeployment,{data,preview,inspect,confirmed,approve,feedback:()=>switchTab('form'),
            deploy:()=>mutate('deploy',()=>deploymentRequest(data,preview,confirmed)),
            restore:()=>mutate('restore',()=>({runId:data.run.runId,confirm:true}))}):issues())),
      error&&h('div',{className:'impl-alert',role:'alert'},error),
      h('div',{className:'impl-footer'},
        leaving?h(Fragment,null,h('span',{role:'status'},'离开后会丢弃未保存的反馈或复测内容。'),
          command('继续编辑',()=>leave(null)),command('丢弃并离开',leaving)):
        h(Fragment,null,
          h('span',{role:'status'},busy?'处理中…':message),
          command('关闭',()=>dismiss()),
          !submission&&command('重新读取',()=>refresh()),
          submission&&command('返回修改',()=>{prepare(null);warn('')}),
          submission&&command('确认保存反馈',()=>mutate('save',()=>submission),true),
          data&&!data.restricted&&!submission&&tab==='form'&&btn('预览反馈',()=>work(async()=>{
            const request=feedbackRequest(data,draft)
            await checkScreenshots(request.issue.attachments.filter(a=>a.data))
            if(current())prepare(request)
          }),'accent',{disabled:disabled||stale})))))
}
