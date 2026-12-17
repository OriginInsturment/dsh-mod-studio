import {useState,useEffect,useRef} from 'react'
import {StudioConsole} from './studio-console.mjs'
import {TestWorkflow} from './test-workflow.mjs'
import {issueContext,serialize,codePath,checkIssues,imagesOf} from './design-model.mjs'
import {h,el,box,space,clickable,row,hint,btn,input,check,stamp,record,request,uid} from './design-ui.mjs'
import {WorkButton,issueText} from './work-button.mjs'

const labels={version:'版本信息',relatedData:'相关内容的预设和代码',design:'设计原文',recent:'最近的编译和写入记录',logs:'操作记录（当前工程）'}
export function missingContext(selection,values){
  const available={
    version:Object.values(values.version||{}).some(Boolean),
    relatedData:values.relatedData?.presets?.length||values.relatedData?.code?.length,
    design:values.design?.length,recent:values.recent?.compile||values.recent?.lastSync,logs:values.logs?.length,
  }
  return Object.keys(labels).filter(k=>selection[k]&&!available[k]).map(k=>labels[k])
}
export function canAcceptAnalysis(issue,result){
  return !!(result?.analysis?.trim()&&result.issueId===issue.id&&result.id?.trim()&&result.id!==issue.batch&&!issue.batches?.includes(result.id))
}
function blank(version){
  return {id:uid(),title:'',steps:'',actual:'',related:'',frequency:'每次都出现',version,status:'待分析',
    context:{version:true,relatedData:true,design:true,recent:true,logs:false},attachments:[]}
}
async function attachment(file){
  if(file.size>4*1024*1024)throw Error('单个附件过大，请先裁剪到 4 MiB 以内。')
  if(/^image\/(png|jpeg|webp)$/i.test(file.type)){
    const data=await new Promise((resolve,reject)=>{
      const reader=new FileReader()
      reader.onerror=()=>reject(Error('无法读取截图。'))
      reader.onload=()=>resolve(reader.result)
      reader.readAsDataURL(file)
    })
    return {name:file.name,data}
  }
  if(!/\.(txt|log|json)$/i.test(file.name)&&!file.type.startsWith('text/'))throw Error('请选择日志、文本或 PNG、JPEG、WebP 截图。')
  return {name:file.name,text:await file.text()}
}
export async function context(ctx,w,issue,notify=()=>{}){
  const {project,root,lastSync,scan}=ctx.state
  const values={},skippedFiles=[]
  if(issue.context.version)values.version={mod:issue.version,game:project.gameVersion,library:project.library}
  if(issue.context.logs)values.logs=ctx.readConsoleLogs().slice(0,20)
  if(issue.context.recent){
    const record=(await ctx.api('compile-record',{projectRoot:root})).record
    values.recent={lastSync,compile:record?.projectRoot===root?record:null}
  }
  const term=(issue.related||'').trim().toLowerCase()
  const matches=x=>term&&[x.name,x.title,x.className,x.file].some(v=>v&&String(v).toLowerCase().includes(term))
  const entries=w.items.filter(matches)
  if(issue.context.design)values.design=w.docs.filter(d=>d.category==='设计'&&term&&(d.content.toLowerCase().includes(term)||entries.some(i=>i.docId===d.id))).map(d=>({title:d.title,content:d.content}))
  if(issue.context.relatedData){
    const presets=['cards','characters','powers','relics','potions','events','enchantments'].flatMap(k=>(ctx.drafts[k]||[]).filter(matches))
    const paths=new Set([...(scan?.items||[]).filter(matches).map(x=>x.file),...entries.flatMap(i=>i.files||[])])
    const code=[]
    let skipped=0
    for(const path of paths){
      if(!codePath(path)){skipped++;skippedFiles.push(path);continue}
      try{code.push(await ctx.api('ai-code-read',{projectRoot:root,path}))}catch{skipped++;skippedFiles.push(path)}
    }
    if(skipped)notify('已跳过 '+skipped+' 个文件，只传入允许读取的非隐藏 .cs 和 .gd 源码。')
    values.relatedData={presets,code,skipped}
  }
  const missing=missingContext(issue.context,values)
  const selected=Object.keys(labels).filter(k=>issue.context[k]&&!missing.includes(labels[k])).map(k=>labels[k])
  const attachments=(issue.attachments||[]).map(x=>x.name)
  return {已选资料:selected,缺少未发送:missing,跳过文件:skippedFiles,附件清单:attachments,...issueContext(issue,values)}
}

export function Analysis({ctx,w,result,notify,tools,loading}){
  const root=ctx.state.root,version=ctx.state.project.modJson?.version||ctx.state.project.version||''
  const [view]=useState(()=>ctx.view||{})
  const drafts=view.issueDrafts??=new Map()
  const [issues,list]=useState(null),[issue,edit]=useState(()=>drafts.get(view.issueId)?.value||blank(version)),[busy,lock]=useState(false)
  const [consoleOpen,toggle]=useState(false),[editing,form]=useState(true)
  const active=useRef(true),pending=useRef(null),failure=useRef(null),running=useRef(false)
  useEffect(()=>ctx.beforeProjectChange?.('issues',async()=>{
    if(pending.current)await pending.current
    if(failure.current)throw failure.current
  }),[root])
  useEffect(()=>{
    active.current=true
    let live=true
    serialize(root,'issues',()=>record(ctx.api,root,'issues')).then(value=>{
      if(!live)return
      if(value!=null&&(value.version!==1||!Array.isArray(value.issues)||value.issues.some(i=>!i?.id||typeof i.title!=='string'||!i.context||!Array.isArray(i.attachments))))throw Error('问题记录格式不兼容，未覆盖原文件。')
      const rows=value?.issues||[]
      list(rows)
      const current=drafts.get(view.issueId)?.value||rows.find(i=>i.id===view.issueId)
      if(current)openIssue(current)
      if(drafts.size)ctx.publishSave?.('issues','dirty')
    }).catch(e=>{if(live)notify(e.message)})
    return ()=>{live=false;active.current=false}
  },[root])
  function openIssue(next){
    view.issueId=next.id
    edit(next);form(drafts.has(next.id)||!next.analysis)
  }
  function patch(changes){
    const value={...issue,...changes}
    const base=drafts.has(issue.id)?drafts.get(issue.id).base:issues?.find(i=>i.id===issue.id)??null
    drafts.set(issue.id,{base,value})
    view.issueId=issue.id
    ctx.publishSave?.('issues','dirty')
    edit(value)
  }
  function discard(){
    drafts.delete(issue.id);failure.current=null
    openIssue(issues.find(i=>i.id===issue.id)||blank(version))
    ctx.publishSave?.('issues',drafts.size?'dirty':'idle')
  }
  async function run(fn){
    if(running.current)return
    running.current=true;lock(true)
    try{await fn()}catch(e){if(active.current)notify(e.message)}finally{running.current=false;lock(false)}
  }
  async function store(changes={}){
    const next={...issue,...changes,at:new Date().toISOString()}
    const submitted=drafts.get(next.id)
    const base=submitted?submitted.base:issues.find(i=>i.id===next.id)??null
    ctx.publishSave?.('issues','saving')
    failure.current=null
    try{
      pending.current=serialize(root,'issues',async()=>{
        const {value:disk,revision}=await ctx.api('project-record-read',{projectRoot:root,kind:'design',name:'issues'})
        if(disk!=null&&(disk.version!==1||!Array.isArray(disk.issues)||disk.issues.some(i=>!i?.id||typeof i.title!=='string'||!i.context||!Array.isArray(i.attachments))))throw Error('问题记录格式不兼容，未覆盖原文件。')
        const rows=disk?.issues||[]
        if(JSON.stringify(rows.find(i=>i.id===next.id)??null)!==JSON.stringify(base)){
          if(!drafts.has(next.id))drafts.set(next.id,{base,value:issue})
          if(active.current)list(rows)
          throw Error('该问题已在其他地方修改。请先复制需要保留的输入，再放弃当前草稿。')
        }
        const saved=[next,...rows.filter(i=>i.id!==next.id)]
        await ctx.api('project-design-save',{projectRoot:root,kind:'design',name:'issues',expectedRevision:revision,value:checkIssues(saved)})
        // A remounted editor can have typed ahead while the first request was in flight.
        const latest=drafts.get(next.id)
        if(latest===submitted)drafts.delete(next.id)
        else if(latest&&latest.base===base){
          const fields=Object.entries(latest.value).filter(([k,v])=>issue[k]!==v)
          drafts.set(next.id,{base:next,value:{...next,...Object.fromEntries(fields)}})
        }
        return saved
      })
      const saved=await pending.current
      ctx.publishSave?.('issues',drafts.size?'dirty':'saved')
      if(active.current){list(saved);edit(next);notify('已保存问题。')}
    }catch(error){
      failure.current=error
      ctx.publishSave?.('issues',!active.current&&drafts.get(next.id)!==submitted?'dirty':'error')
      throw error
    }finally{pending.current=null}
    return next
  }
  function analyze(){
    run(async()=>{
      const current=await store()
      const data=await context(ctx,w,current,notify)
      if(active.current)request(ctx,'请按可能性列出原因、具体预设或代码行、确认步骤、相关文件与知识库。返回 issueId 等于问题 id 及 Markdown 字符串 analysis',data,imagesOf(current))
    })
  }
  function attach(files){
    if(!files.length||busy||!issues)return
    const startingDraft=drafts.get(issue.id)
    run(async()=>{
      if(Array.from(files).reduce((sum,f)=>sum+f.size,0)>6*1024*1024)throw Error('附件总量超过 6 MiB，请先裁剪。')
      const additions=await Promise.all(Array.from(files,attachment))
      if(!active.current||ctx.isCurrentProject?.()===false||startingDraft!==drafts.get(issue.id))return
      const attachments=[...issue.attachments,...additions]
      const others=[...Array.from(drafts.values(),d=>d.value),...(issues||[]).filter(i=>!drafts.has(i.id))]
      checkIssues([{...issue,attachments},...others.filter(i=>i.id!==issue.id)])
      patch({attachments})
    })
  }
  function field(label,k,rows){
    return h('label',{className:k==='title'?'w':''},label,input(label,issue[k],v=>patch({[k]:v}),{rows,disabled:busy}))
  }
  const ready=issue.title.trim()&&issues&&!busy
  const assign=h(WorkButton,{ctx,category:'analysis',title:editing?'问题排查':'复核问题分析',label:'分配排查…',
    disabled:!ready||drafts.has(issue.id),text:()=>issueText(issue,!editing),
    note:drafts.has(issue.id)?'请先保存当前问题。':'只附当前问题文字'+(editing?'':'及已有分析')+'。不含附件、日志及其他勾选的上下文。'})
  const incoming=canAcceptAnalysis(issue,result)
  return h('section',{className:'wf-analysis'},
    box('ai-subnav',h('div',{className:'dd-seg small',role:'group','aria-label':'AI 分析子页面'},
      ...['问题分析','控制台'].map((name,index)=>h('button',{key:name,type:'button',className:'dd-seg-item'+(consoleOpen===!!index?' on':''),'aria-pressed':consoleOpen===!!index,onClick:()=>toggle(!!index)},h('b',null,name)))),
      !consoleOpen&&ctx.testWorkflow&&h(TestWorkflow,{ctx,seed:{title:issue.title,steps:issue.steps,actual:issue.actual,
        expected:issue.expected||'',related:issue.related||'',log:issue.log||'',attachments:issue.attachments||[]}}),
      !consoleOpen&&tools),
    consoleOpen?h(StudioConsole,{ctx,key:root}):!w?loading&&hint('正在读取工程记录…'):box('ag',
    h('div',null,box('dd-issues-head',h('b',null,'问题'),space(),btn('记录问题',()=>openIssue(blank(version)),true,busy)),
      box('panel il',...[...Array.from(drafts.values(),d=>d.value),...(issues||[]).filter(i=>!drafts.has(i.id))].map(i=>h('div',{key:i.id,className:'it2 dd-item'+(i.id===issue.id?' on':''),...clickable(()=>openIssue(i),busy)},
        h('span',{className:'st2 '+(i.status==='已分析'?'a':i.status==='已解决'?'d':'w')},drafts.has(i.id)?'未保存':i.status),h('b',null,i.title||'未命名问题'),h('small',null,[i.version,i.related,stamp(i.at)].filter(Boolean).join(' · '))))),
      !issues?hint('等待读取问题记录'):!issues.length&&!drafts.size&&hint('还没有问题。填写表单后可保存，稍后再分析。'),
      hint('草稿仅在本次会话保留。问题、日志和截图不会自动发送。'),
      drafts.has(issue.id)&&btn('放弃当前草稿',discard,false,busy||!issues),
      hint('已解决的问题可以记入发布页对应版本的核对记录。')),
    h('div',null,issue.analysis&&h('div',{className:'studio-tabs'},...['问题记录','分析结果'].map((name,i)=>btn(name,()=>form(!i),false,busy,{key:name,'aria-pressed':editing===!i}))),
      result?.analysis&&result.issueId!==issue.id&&issues?.some(i=>i.id===result.issueId)&&btn('查看返回结果对应的问题',()=>{openIssue(drafts.get(result.issueId)?.value||issues.find(i=>i.id===result.issueId));form(true)},false,busy),incoming&&el('message',h('strong',null,'收到 AI 分析结果'),h(ctx.Markdown,{text:result.analysis}),
      btn('保存分析结果',()=>run(async()=>{await store({analysis:result.analysis,status:'已分析',batch:result.id,batches:[...new Set([...(issue.batches||[]),issue.batch,result.id].filter(Boolean))]});form(false)}),true,!ready)),
    editing?h('div',{id:'new'},box('panel',box('fq',field('问题','title'),field('做了什么','steps',4),field('期望和实际','actual',4),field('相关内容','related'),
      h('label',null,'出现频率',h('select',{className:'ms2-input','aria-label':'出现频率',disabled:busy,value:issue.frequency,onChange:e=>patch({frequency:e.target.value})},
        ...['每次都出现','偶尔出现','只出现过一次'].map(value=>h('option',{key:value},value))))),
      h('div',{className:'drop dd-drop',tabIndex:0,onDragOver:e=>e.preventDefault(),onDrop:e=>{e.preventDefault();attach(e.dataTransfer.files)},
        onPaste:e=>{if(e.clipboardData.files.length){e.preventDefault();attach(e.clipboardData.files)}}},
        h('strong',null,'粘贴或拖入游戏日志、截图'),hint('游戏内控制台可用 log / getlogs 取日志。所有问题和附件合计上限 6 MiB。'),
        h('input',{type:'file','aria-label':'添加日志或截图',multiple:true,accept:'.log,.txt,.json,image/png,image/jpeg,image/webp',disabled:busy||!issues,onChange:e=>{attach(e.target.files);e.target.value=''}}),
        input('在这里粘贴日志',issue.log,text=>patch({log:text}),{rows:3,disabled:busy,spellCheck:false}),
        ...issue.attachments.map((a,i)=>h('details',{key:i},h('summary',null,a.name),a.text!=null?h('pre',null,a.text):/^data:image\/(png|jpeg|webp);base64,/i.test(a.data)&&h('img',{src:a.data,alt:a.name}),
          btn('移除附件',()=>patch({attachments:issue.attachments.filter((_,j)=>j!==i)}),false,busy)))),
      box('dd-ctx-title','一起交给 AI 的内容'),box('ctx',
        ...Object.entries(labels).map(([key,label])=>check(label+(key==='version'?' · '+(issue.version||'未登记'):key==='logs'?' · '+Math.min(20,ctx.readConsoleLogs().length)+' 条':''),!!issue.context[key],value=>patch({context:{...issue.context,[key]:value}}),{key,disabled:busy})),
        !issue.related?.trim()&&hint('填写相关内容名称后，才会匹配预设、文件和设计原文。')),
      box('dd-issue-actions',space(),btn('保存，稍后分析',()=>run(()=>store()),false,!ready),assign,btn('交给 AI 分析',analyze,true,!ready),issue.analysis&&btn('查看分析',()=>form(false))))):
    box('panel res',box('rs',h('h5',null,'问题'),box('qt',issue.title,hint(issue.status+' · '+issue.version+' · '+issue.frequency),h('p',null,issue.steps),h('p',null,issue.actual))),box('rs',h('h5',null,'分析结果'),
      h(ctx.Markdown,{text:issue.analysis}),hint('分析是推测，改完请重新在游戏里验证。'),assign),
      box('rs dd-row',btn('编辑问题',()=>form(true)),...['交给 AI 修改','继续追问'].map(action=>btn(action,()=>run(async()=>request(ctx,action,{...await context(ctx,w,issue,notify),analysis:issue.analysis},imagesOf(issue))),false,busy,{key:action})),space(),
      issue.status!=='已解决'?btn('标记已解决',()=>run(()=>store({status:'已解决'})),true,busy):
      btn(issue.recorded?'已记入核对记录':'记入发布核对记录',()=>run(async()=>{
        const {id,title,version,status}=issue
        const payload={projectRoot:root,kind:'records',name:'resolved-issues'}
        const previous=(await ctx.api('project-record-read',payload)).value?.entries||[]
        if(!previous.some(x=>x.id===id&&x.version===version&&x.status==='已解决'))
          await ctx.api('project-record-append',{...payload,entry:{id,title:title.replace(/[\0\s]+/g,' ').trim().slice(0,1000),version,status,at:new Date().toISOString()}})
        await store({recorded:true})
      }),false,busy||issue.recorded))) )))
}
