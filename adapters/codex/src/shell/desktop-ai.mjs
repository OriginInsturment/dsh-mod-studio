import {studioElement as h,app} from '../client-bridge.mjs'
import {useState,useRef,useEffect,useLayoutEffect} from 'react'
import {settingsTitle} from './desktop-settings.mjs'
import {normalizeDesktopSettings} from './recognition-options.mjs'

const opened=new Set()
const isSingleChat=task=>task?.launchMode==='dispatch'&&task.singleChat===true
const alreadyOpened=task=>task.opened||opened.has(task.id)
async function bounded(promise,message){
  let timer
  try{
    return await Promise.race([promise,new Promise((_,reject)=>{
      timer=setTimeout(()=>reject(Error(message)),8000)
    })])
  }finally{clearTimeout(timer)}
}
async function recordAttempt(ctx,scope,task,copyOnly=false){
  if(task.kind!=='recognition'||task.launchMode!=='dispatch')return
  const ack=await bounded(ctx.api('desktop-ai-opened',{...scope,id:task.id,...(copyOnly?{copyOnly:true}:{})}),'核对任务超时，请刷新状态。')
  if(!ack?.ok)throw Error('无法核对任务状态，请刷新后再试。')
  check(ctx,scope)
}
const scopeFor=(ctx,jobId)=>({projectRoot:ctx.state.root,modId:ctx.state.project.modId,jobId})
function check(ctx,scope){
  if(!ctx.desktopAI||ctx.isCurrentProject?.()===false||ctx.state.root!==scope.projectRoot||ctx.state.project?.modId!==scope.modId)
    throw Error('工程已切换，请重新核对任务。')
}
async function nextTask(ctx,scope){
  check(ctx,scope)
  const {handoff}=await bounded(ctx.api('desktop-ai-next',scope),'读取聊天状态超时，请核对进度。')
  check(ctx,scope)
  if(handoff&&Object.hasOwn(handoff,'launchMode')&&!['manual','dispatch'].includes(handoff.launchMode))
    throw Error('缺少可信桌面回执，自动交接不可用。')
  return handoff
}
function handoffSettings(task){
  if(task?.launchMode!=='dispatch'||typeof task.id!=='string'||!task.id||typeof task.area!=='string'||!task.area||
    !task.settings?.model||!task.settings.effort)return
  try{return normalizeDesktopSettings(task.settings)}catch{return}
}
function releaseSettings(task){
  if(task?.requested===true&&task.released===false)return handoffSettings(task)
}
export async function releaseDesktopTask(ctx,scope,task){
  check(ctx,scope)
  const settings=releaseSettings(task)
  if(!settings)throw Error('任务尚未请求材料或设置无效，请重新核对。')
  const result=await ctx.api('desktop-ai-release',{...scope,id:task.id,settings,confirm:true,...(task.projectId?{projectId:task.projectId}:{}),...(task.threadId?{threadId:task.threadId}:{})})
  check(ctx,scope)
  if(result?.ok!==true||result.released!==true)throw Error('未确认材料已放行，请核对任务状态。')
}
export async function openDesktopTask(ctx,jobId,{again=false,manual=false,isLive=()=>true}={}){
  if(!ctx.desktopAI||!jobId)return
  const scope=scopeFor(ctx,jobId)
  for(let i=0;i<40;i++){
    const handoff=await nextTask(ctx,scope)
    if(!isLive())return
    if(handoff){
      if(handoff.paused||handoff.automatic||handoff.launchMode==='dispatch'&&(handoff.legacyDispatch||handoff.threadId||handoff.requested||handoff.released))return
      if(isSingleChat(handoff)&&!handoffSettings(handoff))throw Error('任务设置不完整，请停止等待并重新核对。')
      if(handoff.priorChat)throw Error('本次已选原聊天，请使用续办指令。')
      if(!manual&&(isSingleChat(handoff)?alreadyOpened(handoff):opened.has(handoff.id)&&!again))return
      const url=new URL(handoff.url)
      if(url.protocol!=='codex:'||url.host!=='threads'||url.pathname!=='/new'||!url.searchParams.get('prompt'))throw Error('桌面新聊天地址无效。')
      await recordAttempt(ctx,scope,handoff,manual)
      if(!isLive())return
      if(manual)return {prompt:url.searchParams.get('prompt'),area:handoff.area||(url.searchParams.get('path')?.endsWith('实现区')?'实现区':'识别区'),id:handoff.id}
      const uncertain='未确认是否已打开聊天，请查看桌面，勿重复发送。'
      const reply=await bounded(app.openLink({url:handoff.url}).catch(()=>{throw Error(uncertain)}),uncertain)
      if(reply?.isError)throw Error('桌面未能打开新聊天，请使用下方手动入口。')
      opened.add(handoff.id)
      return
    }
    await new Promise(r=>setTimeout(r,100))
  }
  throw Error('桌面任务尚未准备好，请稍后点“打开桌面新聊天”。不要重复发起 AI 任务。')
}
const threadIdPattern=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
// Never place the task command on the existing chat's URL. This navigates
// only after a user click, with a selectable fallback when clipboard fails.
export async function copyAndVisit(ctx,scope,shown,isLive,clipboard){
  const live=await nextTask(ctx,scope)
  if(!isLive())return
  const thread=live?.priorChat?.threadId
  if(!threadIdPattern.test(thread)||!isSingleChat(live)||live.kind!=='recognition'||!live.command||
     live.id!==shown.id||thread!==shown.priorChat?.threadId||live.command!==shown.command||
     live.paused||live.threadId||live.requested||live.released||live.automatic||!handoffSettings(live))
    throw Error('识别任务已变化，请核对当前进度。')
  await recordAttempt(ctx,scope,live,true)
  if(!isLive())return
  const prompt={id:live.id,prompt:live.command,repeat:true}
  try{
    await bounded((clipboard??navigator.clipboard).writeText(live.command),'复制超时')
  }catch{return {...prompt,manual:true}}
  if(!isLive())return
  const current=await nextTask(ctx,scope)
  if(!isLive()||current?.command!==live.command||current?.priorChat?.threadId!==thread||current.threadId||current.paused)return
  try{
    const reply=await bounded(app.openLink({url:'codex://threads/'+thread}),'打开超时')
    if(reply?.isError)return {...prompt,failed:true}
  }catch{return {...prompt,failed:true}}
  return prompt
}
export function DesktopTaskButton({ctx,jobId,onError}){
  if(!ctx.desktopAI||!jobId)return null
  const scope=scopeFor(ctx,jobId)
  return h(DesktopSession,{key:JSON.stringify(scope),ctx,scope,onError})
}
function DesktopSession({ctx,scope,onError}){
  const [handoff,show]=useState(null),[fallback,setFallback]=useState(null)
  const [message,setMessage]=useState(''),[busy,lock]=useState(false)
  const [pollError,report]=useState('')
  const current=useRef(ctx),active=useRef(false),pending=useRef(false),revision=useRef(0)
  current.current=ctx
  useLayoutEffect(()=>()=>{active.current=false},[])
  useEffect(()=>{
    let stopped=false,timer
    active.current=true
    async function poll(){
      const tick=revision.current
      if(!pending.current)try{
        const task=await nextTask(current.current,scope)
        if(!stopped&&tick===revision.current){
          show(task);report('')
          if(task?.launchMode==='dispatch'&&(task.threadId||task.requested||task.released)){
            setFallback(null)
            if(task.released)setMessage('')
          }
        }
      }catch(e){
        if(!stopped&&tick===revision.current){show(null);report(e.message)}
      }
      if(!stopped)timer=setTimeout(poll,1200)
    }
    poll()
    return()=>{stopped=true;active.current=false;clearTimeout(timer)}
  },[])
  async function act(action){
    if(!active.current||pending.current)return
    pending.current=true;revision.current++;lock(true);setMessage('')
    try{
      check(ctx,scope)
      if(action==='release'){
        await releaseDesktopTask(ctx,scope,handoff)
        if(active.current)show({...handoff,released:true})
      }else if(action==='repeat'){
        const result=await copyAndVisit(ctx,scope,handoff,()=>active.current)
        if(result&&active.current)setFallback(result)
      }else if(action==='target'){
        const task=await nextTask(ctx,scope)
        if(active.current&&task?.id===handoff.id&&task.manualTarget&&!task.threadId){
          await recordAttempt(ctx,scope,task)
          if(!active.current)return
          show(task);setFallback({id:task.id,target:true})
        }
      }else{
        const draft=await openDesktopTask(ctx,scope.jobId,{again:true,manual:action==='manual',isLive:()=>active.current})
        if(active.current)setFallback(draft)
      }
    }catch(e){if(active.current){setMessage(e.message);onError?.(e.message)}}
    finally{pending.current=false;if(active.current)lock(false)}
  }
  return h(DesktopHandoffView,{handoff,fallback,message:pollError||message,busy,act})
}

export function DesktopHandoffView({handoff,fallback,message,busy,act}){
  const button=(text,action)=>h('button',{type:'button',className:'btn',disabled:busy,onClick:()=>act(action)},text)
  const dispatch=handoff?.launchMode==='dispatch',settings=releaseSettings(handoff)
  const draft=handoff&&(!dispatch||!handoff.legacyDispatch&&!handoff.threadId&&!handoff.requested&&!handoff.released)
  const single=isSingleChat(handoff)
  const previous=single&&handoff.priorChat
  if(single&&draft&&!handoffSettings(handoff))return h('p',{role:'alert'},'任务设置不完整，请停止等待并重新核对。')
  const tried=single&&(alreadyOpened(handoff)||fallback?.id===handoff.id)
  const summary=value=>h('strong',{style:{overflowWrap:'anywhere',display:'block'}},'「'+handoff.area.split(/[\\/]/).at(-1)+'」 · '+settingsTitle(value)+' · '+handoff.id.slice(0,8))
  return h('div',{className:'impl-note'},
    !handoff&&h('p',{role:'status'},'正在核对桌面任务…'),
    dispatch&&handoff.legacyDispatch&&!handoff.requested&&h('p',{role:'status'},'旧版任务请等待原聊天请求材料。若原聊天未启动，请停止等待并重新核对。'),
    draft&&single&&summary(handoff.settings),
    draft&&previous&&h('div',null,
      h('p',null,'原聊天 · '+previous.firstLine),
      h('p',null,tried?'正文未放行。已发送请勿重复发送。若原聊天不可用，停止等待后改用新聊天。':'请在原聊天选择以上模型和强度，粘贴发送一次，再回这里放行。'),
      !tried&&button('复制指令并打开原聊天','repeat'),
      tried&&fallback?.repeat&&!fallback.manual&&h('p',{role:'status'},fallback.failed?'已复制，请从识别区手动进入原聊天。':'已复制，若没有跳转请从识别区打开原聊天。'),
      tried&&h('details',{open:fallback?.manual||undefined},
        h('summary',null,fallback?.manual?'无法自动复制，请手动复制':'尚未发送？查看本轮指令'),
        h('p',null,'仅粘贴到上方指定的原聊天，不要分享。'),
        h('textarea',{className:'ms2-input','aria-label':'本轮续办指令',readOnly:true,rows:3,value:handoff.command,onFocus:e=>e.target.select()}))),
    draft&&single&&!previous&&h('p',null,tried?
      '尚未绑定，正文未放行。已发送请勿重复发送。若聊天提示停止，请点「停止等待」。未发送时请核对模型、强度和首行编号后发送一次。':
      '只开一个新聊天。请手动选择模型和推理强度，核对草稿首行编号后发送一次，再回这里核对放行。'),
    draft&&!single&&h('p',null,dispatch&&handoff.kind==='recognition'?
      (alreadyOpened(handoff)?'请确认已在聊天中发送。若创建被拒，请停止等待，勿重复发送。':'打开聊天后请发送调度草稿。收到材料请求后，回到这里核对放行。'):
      dispatch?'请发送调度草稿。先创建空白任务聊天，核对项目和模型后再向它发送一次任务请求。已发送请勿重复打开。':'请在新聊天中手动核对模型和推理强度，再发送草稿。'),
    dispatch&&handoff.threadId&&!handoff.requested&&h('p',{role:'status'},single?'等待原聊天请求材料，请勿重复发送。':'调度已回报目标聊天，等待材料请求。若发送被拒，请停止等待。'),
    draft&&!previous&&!tried&&button('打开桌面新聊天','open'),
    draft&&!previous&&button('手动打开新聊天','manual'),
    draft&&!single&&handoff.manualTarget&&h('details',null,
      h('summary',null,'调度未创建任务聊天？'),
      h('p',null,'先确认调度已停止且未创建聊天。若审批拒绝，请先核实原因。仅在明确允许后手动新建空白聊天，勿重复发送。'),
      h('p',{style:{overflowWrap:'anywhere'}},handoff.area,' · ',settingsTitle(handoff.settings)),
      h('label',null,'新聊天标题',h('input',{'aria-label':'备用任务聊天标题',className:'ms2-input',value:handoff.manualTarget.title,readOnly:true,onFocus:e=>e.target.select()})),
      button('已有空白任务聊天，查看交接文本','target'),
      fallback?.id===handoff.id&&fallback.target&&h('div',null,
        h('p',null,'只粘贴到刚核对的同名空白聊天，发送一次。不要分享此文本。'),
        h('textarea',{'aria-label':'备用任务交接文本',className:'ms2-input',rows:4,readOnly:true,value:handoff.manualTarget.prompt,onFocus:e=>e.target.select()}))),
    draft&&!previous&&fallback?.id===handoff.id&&!fallback.target&&h('div',null,
      h('p',null,single?'仅在草稿未载入且尚未发送时使用。请粘贴到「'+fallback.area+'」中本任务的新聊天，未打开时再新建。':
        '在「'+fallback.area+'」新建聊天，粘贴下方'+(dispatch?'调度草稿':'任务文本')+'并发送一次。'),
      h('textarea',{'aria-label':'新聊天任务文本',className:'ms2-input',rows:4,readOnly:true,value:fallback.prompt,onFocus:e=>e.target.select()})),
    settings&&h('p',null,previous?'原聊天已请求材料。请核对本轮指令编号、项目、模型和推理强度。上轮放行不沿用。':single?'已收到材料请求。聊天标题可能自动生成，请核对已发送草稿的首行编号、项目、模型和推理强度。无法核实时请停止等待。':
      '已收到材料请求。请核对任务聊天标题末尾的编号、项目、模型和推理强度。无法核实时请停止等待。'),
    settings&&summary(settings),
    settings&&h('details',null,h('summary',null,'核对项目路径'),h('small',{style:{overflowWrap:'anywhere'}},handoff.area,
      handoff.projectId&&h('div',null,'项目 ID · '+handoff.projectId),handoff.threadId&&h('div',null,(single?'聊天 ID · ':'调度回报的聊天 ID · ')+handoff.threadId))),
    settings&&button('核对无误，放行材料','release'),
    settings&&handoff.waitLimit&&h('p',{role:'status'},'自动等待即将或已经结束。若聊天暂停，请放行后在原任务聊天发送“继续”。'),
    dispatch&&handoff.requested&&!handoff.released&&!settings&&h('p',{role:'alert'},'任务设置不完整，无法放行材料。'),
    dispatch&&handoff.released&&h('p',{role:'status'},'材料已放行。若任务聊天已暂停，请在原任务聊天发送“继续”。'),
    dispatch&&handoff.released&&handoff.stage&&h('strong',null,({understand:'1 / 3　全文理解',extract:'2 / 3　分类提取',audit:'3 / 3　交叉核对'})[handoff.stage]),
    message&&h('p',{role:'alert'},message))
}
