import {Fragment,useEffect,useLayoutEffect,useRef,useState} from 'react'
import {openDesktopTask,DesktopTaskButton} from './desktop-ai.mjs'
import {createPortal} from 'react-dom'
import {studioElement as h} from '../client-bridge.mjs'
import {recognitionModels,effortLabels,defaultOptions} from './recognition-options.mjs'
import {catalogIssue,modelChoices,useStudioModels} from './model-catalog.mjs'
import {DesktopSettings,useDesktopSettings} from './desktop-settings.mjs'
import {btn,hint,input} from './content-ui.mjs'

const directory='Scripts/Mechanisms'
const isSource=file=>typeof file==='string'&&/\.cs$/i.test(file)
const normal=file=>file?.replaceAll('\\','/').replace(/^\.\//,'')
const form={step:'edit'}
const note=text=>h('p',{className:'impl-note'},text)
const button=(label,handle,accent=false,disabled=false)=>btn(label,handle,accent?'accent':'',{disabled})
const field=(label,body)=>h('label',{className:'impl-field'},h('span',null,label),body)
const modelName=id=>recognitionModels.find(m=>m.id===id)?.label||id

// Freeze the identity of the entry, project and local preview. An old response
// can never become a confirmation for the next entry selected by the author.
export function ImplementationAction({ctx,target,disabled,label='AI 辅助写入',onChanged,requiresInstruction}){
  const [open,show]=useState(null)
  if(!ctx.implementationEnabled||!target||target.mode!=='mechanism'&&!isSource(target.file))return null
  const key=JSON.stringify([ctx.state.root,ctx.state.project.modId,ctx.renderedEpoch,target])
  const dialog=open===key&&h(ImplementationDialog,{key,ctx,target,onChanged,requiresInstruction,close:()=>show(null)})
  const root=typeof document!=='undefined'&&document.getElementById('studio')
  const allowed=target.mode==='mechanism'||/^Scripts\/.+\.cs$/.test(normal(target.file))&&
    !/^Scripts\/(?:.*\/)?(?:Pools\/|Characters\/.*Pool\.cs$)/i.test(normal(target.file))
  return h(Fragment,null,
    btn(label,()=>show(key),'impl-open',{disabled:!!(disabled||ctx.busy||!allowed),
      title:allowed?'查看待发送材料，AI 只提议代码。核对差异后才写入。':'仅支持当前 Mod 的 Scripts 目录中的 C# 文件，池文件由本地管理。'}),
    dialog&&root?createPortal(dialog,root):dialog)
}

function Materials({plan,desktop}){
  return h(Fragment,null,
    h('div',{className:'impl-info'},h('b',null,modelName(plan.model)+' · '+effortLabels[plan.effort]),
      h('span',null,'共 '+plan.materials.length+' 份材料')),
    ...plan.materials.map(({label,text},i)=>h('details',{className:'impl-material',key:i,open:label==='本次实现要求'},
      h('summary',null,label,h('small',null,' · '+Array.from(text).length+' 字')),h('pre',null,text))))
}

export function ImplementationDiff({proposal}){
  const [view,choose]=useState('diff')
  const {diff,summary,notes,creating,before,after}=proposal
  const added=diff.filter(d=>d.kind==='add').length,removed=diff.filter(d=>d.kind==='remove').length
  let old=0,next=0
  return h(Fragment,null,
    h('div',{className:'impl-summary'},h('b',null,'修改说明'),h('p',null,summary),
      ...notes.map((n,i)=>h('p',{key:i,className:'impl-note'},n))),
    h('div',{className:'impl-switch',role:'group','aria-label':'代码对照'},
      ...[['diff','完整差异'],['before','写入前'],['after','写入后']].map(([id,label])=>
        btn(label,()=>choose(id),'tiny',{key:id,'aria-pressed':view===id,disabled:creating&&id==='before'})),
      h('span',{className:'impl-count'},h('b',null,'+ '+added),h('b',null,'− '+removed))),
    view==='diff'?h('div',{className:'impl-lines',tabIndex:0,'aria-label':'完整代码差异'},
      diff.map(({kind,text},i)=>h('div',{key:i,className:'impl-line '+kind},
        h('span',{'aria-hidden':true},kind==='add'?'':++old),
        h('span',{'aria-hidden':true},kind==='remove'?'':++next),
        h('b',null,kind==='add'?'+':kind==='remove'?'−':' '),
        h('code',null,text)))):h('pre',{className:'impl-code',tabIndex:0},view==='after'?after:before))
}

function validateProposal(proposal,plan){
  if(!proposal?.token||proposal.file!==plan.file||proposal.creating!==plan.creating||
    typeof proposal.after!=='string'||!proposal.after.trim()||!proposal.creating&&typeof proposal.before!=='string'||
    !Array.isArray(proposal.diff)||!proposal.diff.length||
    !proposal.diff.every(line=>['add','remove','same'].includes(line?.kind)&&typeof line.text==='string')||
    !Array.isArray(proposal.notes)||!proposal.notes.every(n=>typeof n==='string')||typeof proposal.summary!=='string')
    throw Error('未收到当前文件的有效差异，不能写入。请重新核对。')
  // The approval control must not coexist with a partial or mismatched diff.
  const normalize=s=>s.replace(/^\uFEFF/,'').replaceAll('\r\n','\n')
  const reconstruct=exclude=>proposal.diff.filter(d=>d.kind!==exclude).map(d=>d.text).join('\n')
  if(reconstruct('remove')!==normalize(proposal.after)||
     reconstruct('add')!==normalize(proposal.before??''))throw Error('代码差异与实际内容不符，已阻止写入。')
}

export function ImplementationDialog({ctx,target,onChanged,requiresInstruction,close}){
  const [settings,configure]=useState(defaultOptions)
  const desktopSettings=useDesktopSettings(ctx)
  const catalog=useStudioModels(ctx)
  const [instruction,instruct]=useState(''),[context,describe]=useState(target.context||'')
  const [className,rename]=useState(''),[namespace,qualify]=useState(ctx.state.project.namespace||ctx.state.project.modId)
  const [skeleton,preview]=useState(null),[stage,set]=useState(form),[busy,lock]=useState(''),[error,warn]=useState('')
  const active=useRef(false),guard=useRef(false),sequence=useRef(0),panel=useRef(null)
  const root=ctx.state.root,modId=ctx.state.project.modId
  const {step,plan,jobId,proposal,written}=stage
  const mechanism=target.mode==='mechanism'
  const waiting=step==='running'||step==='offline'
  const current=()=>active.current&&ctx.isCurrentProject?.()!==false
  const live=id=>id===sequence.current&&current()
  const call=async (action,body)=>{
    if(!current())throw Error('工程已切换，请重新核对。')
    return ctx.api('entry-impl-'+action,{projectRoot:root,modId,...body})
  }
  useLayoutEffect(()=>{
    active.current=true
    // A keyboard action behind this dialog must not confirm a local write.
    const backdrop=panel.current?.closest('.ms2-modalBackdrop')
    const anchor=panel.current?.ownerDocument.activeElement
    const siblings=backdrop?[...backdrop.parentElement.children].filter(node=>node!==backdrop&&!node.inert):[]
    for(const node of siblings)node.inert=true
    panel.current?.focus({preventScroll:true})
    return ()=>{
      active.current=false;sequence.current++
      for(const node of siblings)node.inert=false
      if(anchor?.isConnected)anchor.focus({preventScroll:true})
    }
  },[])
  useLayoutEffect(()=>{
    const body=panel.current?.querySelector('.impl-content')
    if(body)body.scrollTop=0
  },[step])
  useEffect(()=>{
    if(ctx.desktopAI&&!desktopSettings.loading)
      configure({...desktopSettings.settings,instruction:''})
  },[ctx.desktopAI,root,modId,desktopSettings.loading,desktopSettings.settings.model,desktopSettings.settings.effort])
  async function perform(label,fn){
    if(guard.current||!current())return
    const id=++sequence.current
    guard.current=true
    lock(label);warn('')
    try{await fn(id)}
    catch(e){if(live(id))warn(e.message)}
    finally{if(live(id)){lock('');guard.current=false}}
  }
  const mechanismTarget=()=>({...target,className:className.trim(),namespace:namespace.trim(),directory})
  const previewSkeleton=()=>perform('正在生成本地骨架…',async id=>{
    const {mode,...args}=mechanismTarget()
    const result=await ctx.api('mechanism-plan',{...args,projectRoot:root})
    if(!live(id))return
    if(result.exists)throw Error('已存在同名文件，请修改类名，或关联已有文件后编辑。')
    if(!isSource(result.path)||!result.content)throw Error('未生成可核对的本地骨架。')
    preview(result)
  })
  const prepare=()=>perform('正在核对发送材料…',async id=>{
    await ctx.beforeChange?.()
    if(!live(id))return
    const selected=mechanism?mechanismTarget():{...target,file:normal(target.file),...(target.mode==='source'?{context}:{})}
    const result=await call('plan',{target:selected,instruction:instruction.trim(),settings})
    if(!live(id))return
    if(!result.planId||!isSource(result.file)||normal(result.file)!==normal(mechanism?skeleton.path:target.file)||
       typeof result.creating!=='boolean'||result.model!==settings.model||result.effort!==settings.effort||
       !Array.isArray(result.materials)||!result.materials.length||
       !result.materials.every(m=>typeof m?.text==='string'&&typeof m.label==='string'))
      throw Error('未能核对本次目标或材料，未发送。')
    set({step:'confirm',plan:result})
  })
  const send=()=>perform('正在启动实现聊天…',async id=>{
    let result
    try{result=await call('start',{planId:plan.planId,confirm:true})}
    catch(e){
      if(live(id))set({step:'error',message:'请先核对「实现区」的任务状态。不会自动重发。'})
      throw e
    }
    if(!live(id))return
    if(!result?.jobId||result.status!=='running'){
      set(form)
      throw Error('未收到任务编号，请先检查实现区。请求可能已发送，不会自动重试。')
    }
    set({...stage,step:'running',jobId:result.jobId})
    if(ctx.desktopAI)try{await openDesktopTask(ctx,result.jobId)}catch(e){if(live(id))warn(e.message)}
  })
  function receive(result){
    if(result?.jobId!==jobId||!['ready','running','error','cancelled','stale'].includes(result?.status))
      throw Error('还不能确认本次任务状态。请重试读取或停止等待。')
    if(result.status==='ready')validateProposal(result.proposal,plan)
    set({...stage,step:result.status,message:result.message,proposal:result.proposal})
  }
  useEffect(()=>{
    if(step!=='running')return
    const id=sequence.current
    let timer,stopped=false
    async function poll(){
      if(stopped||!live(id))return
      try{
        const result=await call('read',{jobId})
        if(stopped||!live(id))return
        if(result?.jobId===jobId&&result.status==='running')timer=setTimeout(poll,1000)
        else receive(result)
      }catch(e){
        if(!stopped&&live(id)){warn(e.message);set({...stage,step:'offline'})}
      }
    }
    timer=setTimeout(poll,400)
    return ()=>{stopped=true;clearTimeout(timer)}
  },[stage])
  const cancel=()=>perform('正在停止等待…',async id=>{
    try{
      const result=await call('cancel',{jobId})
      if(live(id))receive(result)
    }catch(e){
      if(live(id)){set({...stage,step:'offline'});warn(e.message)}
    }
  })
  const apply=()=>perform('正在核对原件并写入…',async id=>{
    try{
      await ctx.beforeChange?.()
      if(!live(id))return
      const result=await call('apply',{jobId,token:proposal.token,confirm:true})
      if(!live(id))return
      if(!result?.undoId||result.file!==plan.file||result.creating!==plan.creating)throw Error('未能确认写入结果，请先检查实际文件。')
      set({step:'saved',plan,written:result})
    }catch(e){
      if(live(id)){warn(e.message);set({step:'invalid',plan})}
    }
  })
  const undo=()=>perform('正在撤销…',async id=>{
    await ctx.beforeChange?.()
    if(!live(id))return
    const result=await call('undo',{undoId:written.undoId,confirm:true})
    if(!live(id))return
    if(result?.file!==plan.file)throw Error('未能核实撤销结果，请检查文件。')
    set({step:'undone',plan})
  })
  const reset=()=>{warn('');set(form)}
  function dismiss(){
    if(guard.current||waiting)return
    const changed=['saved','undone','invalid'].includes(step)
    close()
    // Keep undo available until leaving the confirmation. A scan may replace
    // the very row or preview that opened this dialog.
    if(changed&&ctx.isCurrentProject?.()!==false){
      ctx.refreshPending?.(n=>n+1)
      onChanged?.(written)
      ctx.rescan?.()
    }
  }
  const {models,efforts}=modelChoices(catalog,settings)
  const modelProblem=catalogIssue(catalog,settings)
  const options=rows=>rows.map(({id,label,disabled})=>h('option',{key:id,value:id,disabled},label))
  function modelChange(model){
    const next=catalog.models.find(m=>m.id===model)
    if(next)configure({...settings,model,effort:next.efforts.includes(settings.effort)?settings.effort:next.efforts[0]})
  }
  const required=requiresInstruction||target.mode==='source'&&!context.trim()
  const settingsProblem=ctx.desktopAI&&(desktopSettings.loading||
    settings.model!==desktopSettings.settings.model||settings.effort!==desktopSettings.settings.effort)
  const missing=!!modelProblem||!!settingsProblem||required&&!instruction.trim()
  const tooLong=context.length>12000||instruction.length>4000
  const file=plan?.file||target.file||skeleton?.path
  const editing=step==='edit'
  const guide=['填写要求','核对发送','审查差异','写入结果']
  const status=editing?0:step==='ready'?2:['saved','undone','invalid'].includes(step)?3:1
  return h(ctx.Modal,{title:'AI 辅助写入 · '+modId,onClose:dismiss,wide:true},
    h('div',{className:'impl-panel',ref:panel,tabIndex:-1},
      h('div',{className:'impl-steps'},guide.map((label,n)=>h('span',{key:n,'aria-current':status===n?'step':undefined},
        h('b',null,n+1),label))),
      h('div',{className:'impl-path'},h('strong',null,plan?.creating||mechanism?'新建':'目标'),h('code',null,file||directory+'/…')),
      h('div',{className:'impl-content'},
        editing&&h('fieldset',{disabled:!!busy},
          mechanism&&h(Fragment,null,
            h('div',{className:'impl-controls'},
              field('机制类名',input(className,v=>{rename(v);preview(null)},{maxLength:80,placeholder:'例如：TideCycle'})),
              field('命名空间',input(namespace,v=>{qualify(v);preview(null)},{maxLength:160}))),
            h('details',{className:'impl-material'},h('summary',null,'机制设计 · '+target.mechanism.name),h('pre',null,target.mechanism.excerpt)),
            skeleton&&h('details',{className:'impl-material',open:true},h('summary',null,'本地骨架预览 · 尚未写入'),h('pre',null,skeleton.content))),
          (!mechanism||skeleton)&&h(Fragment,null,
            ctx.desktopAI?h(Fragment,null,
              h(DesktopSettings,{settings,onChange:next=>{
                const previous=settings
                configure(next)
                if(next.model!==previous.model||next.effort!==previous.effort)
                  desktopSettings.update(next)
              },disabled:!!busy||desktopSettings.loading,label:'实现模型设置'}),
              desktopSettings.error&&note(desktopSettings.error)):
              h('div',{className:'impl-controls'},
              field('模型',h('select',{'aria-label':'实现模型',className:'ms2-select se2',value:settings.model,disabled:catalog.loading,onChange:e=>modelChange(e.target.value)},...options(models))),
              field('推理强度',h('select',{'aria-label':'实现推理强度',className:'ms2-select se2',value:settings.effort,disabled:catalog.loading,onChange:e=>configure({...settings,effort:e.target.value})},...options(efforts)))),
            modelProblem&&note(modelProblem),
            catalog.refresh&&!catalog.loading&&button('刷新模型',catalog.refresh),
            target.context&&field('参考内容 · 可删改',h('textarea',{className:'ms2-input',rows:5,value:context,onChange:e=>describe(e.target.value)})),
            field('实现要求'+(required?' · 必填':' · 选填'),h('textarea',{
              className:'ms2-input',rows:4,maxLength:4000,value:instruction,onChange:e=>instruct(e.target.value),
              placeholder:'例如：保留原有升级逻辑，在每回合首次使用时触发一次额外效果。'})),
            tooLong&&note('参考内容不得超过 12000 字，实现要求不得超过 4000 字。')),
          hint('每次只处理一个 C# 文件。普通数值仍可直接用本地预览写入。下一步只核对材料，不会发送。')),
        step==='confirm'&&h(Fragment,null,
          h(Materials,{plan,desktop:ctx.desktopAI}),
          note(ctx.desktopAI?'请展开核对材料。请发送「实现区」调度草稿，核对任务聊天模型和强度后回此放行材料。AI 建议回到此处展示差异，确认写入前不会改动文件。':'请核对材料。不会自动改动文件。')),
        waiting&&h(Fragment,null,
          ctx.desktopAI&&plan&&hint('本次预选 '+modelName(plan.model)+' · '+effortLabels[plan.effort]),
          h(DesktopTaskButton,{ctx,jobId,onError:warn}),
          h('p',{role:'status'},step==='offline'?'暂时无法确认进度。':'正在等待「实现区」返回代码建议…'),
          hint('停止等待不会写入文件，已发出的请求可能已计费。')),
        step==='ready'&&h(ImplementationDiff,{proposal}),
        step==='saved'&&h(Fragment,null,
          h('b',{role:'status'},written.creating?'已新建文件。':'已写入本次确认的代码。'),
          hint('原工程预览已失效。需要撤销请在关闭前操作，关闭后请检查最新变更并编译。'),
          written.creating&&hint('撤销将移除本次新建、之后未经修改的文件。'),
          mechanism&&hint('在「代码结构 → 管理关联」中关联此文件。'),
          target.context&&hint('本次只改代码，原有设计和修改稿保持不变。')),
        step==='undone'&&h('b',{role:'status'},'已撤销本次 AI 写入。'),
        step==='invalid'&&note('本次确认已失效。请检查工程文件，再重新预览。'),
        ['stale','cancelled','error'].includes(step)&&note(stage.message||({stale:'文件或预设已变化，请重新核对。',cancelled:'已停止等待，未写入文件。',error:'未生成可写入的代码。'})[step])),
      error&&h('div',{role:'alert',className:'impl-alert'},error),
      step==='ready'&&note('建议尚未编译或测试。请先检查差异。确认后按手写代码保护，后续生成遇到冲突会跳过；其他文件和本地预设不变。'),
      h('div',{className:'impl-footer'},
        busy&&h('span',{role:'status'},busy),
        !waiting&&button(step==='saved'||step==='undone'?'完成':step==='ready'?'放弃本次建议':'关闭',dismiss,false,!!busy),
        waiting&&button('停止等待',cancel,false,!!busy),
        step==='offline'&&button('重试读取',()=>{warn('');set({...stage,step:'running'})},true,!!busy),
        step==='offline'&&button('离开，不写入',close,false,!!busy),
        editing&&(mechanism&&!skeleton?button('预览骨架',previewSkeleton,true,!!busy||!className.trim()||!namespace.trim()):
          button('核对发送范围',prepare,true,!!busy||missing||tooLong)),
        ['confirm','ready','error','cancelled','stale'].includes(step)&&button('返回修改',reset,false,!!busy),
        step==='confirm'&&button('确认发送',send,true,!!busy),
        step==='ready'&&button('确认写入此文件',apply,true,!!busy),
        step==='saved'&&button('撤销本次写入',undo,false,!!busy))))
}
