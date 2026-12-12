window.__ModuleLoader__.load({
 id:'dsh-mod-studio',
 factory(require){
  const React=require('react'), h=React.createElement
  const id='mod-studio', ns='modStudio'
  let clientCtx=null, panelWindow=null
  // DSH 主题以 theme 服务的 colorScheme 为准（system 时会解析成 light/dark）。
  function themeScheme(){
   try{
    const snapshot=clientCtx&&clientCtx.get('theme')&&clientCtx.get('theme').getTheme()
    const scheme=snapshot&&snapshot.active&&snapshot.active.colorScheme
    if(scheme==='light'||scheme==='dark')return scheme
   }catch{}
   return (typeof window!=='undefined'&&window.matchMedia('(prefers-color-scheme: dark)').matches)?'dark':'light'
  }
  function syncTheme(){
   if(!panelWindow)return
   try{panelWindow.document.documentElement.dataset.theme=themeScheme()}catch{}
  }
  // 把「交给 AI」的文本放进当前 DSH 工作区的新对话草稿；不代用户发送。
  async function openAIDraft(text){
   const ui=clientCtx&&clientCtx.get('uiWorkspace')
   if(!ui||typeof ui.startSession!=='function')throw Error('DSH 会话服务不可用，请复制内容到对话。')
   const result=await ui.startSession(undefined,{prompt:text,whenDraftExists:'append'})
   if(result===false||result?.accepted===false)throw Error('DSH 会话未接受草稿。')
   return {accepted:true,draft:true}
  }
  // startSession 无回执。提取仅在宿主保留的空白会话内初始化，不拼接草稿或附件。
  async function openExtractionDraft(text){
   const ui=clientCtx?.get('uiWorkspace'), sessions=clientCtx?.get('sessions')
   const input=clientCtx?.get('conversation')?.input
   if(typeof ui?.openWorkspace!=='function'||typeof sessions?.binding!=='function'||typeof input?.requestDraftInitialization!=='function')
    throw Error('DSH 无法安全创建提取草稿，请检查会话服务。')
   const items=clientCtx.get('workspaces')?.list?.getSnapshot()?.items
   const byId=sessions.list?.getSnapshot()?.byId
   const targets=!Array.isArray(items)?[]:items.length===1?items:items.filter(workspace=>
    workspace.sessionIds?.some(id=>byId?.[id]?.retainedBy?.mainView>0))
   if(targets.length!==1||!targets[0]?.workspaceId)
    throw Error('无法确定 DSH 工作区，请先打开目标工作区中的对话再重试。')
   let result
   await ui.openWorkspace(targets[0].workspaceId,sessionId=>{
    const binding=sessionId&&sessions.binding(sessionId)
    if(!binding||binding.sessionId!==sessionId)throw Error('DSH 会话未就绪，无法创建提取草稿。')
    result=input.requestDraftInitialization(binding,{prompt:text,whenDraftExists:'keep'})
   })
   if(result==='preserved')throw Error('DSH 已有草稿或附件，已保留原内容。请先处理原草稿再重试。')
   if(result===undefined)throw Error('DSH 未确认草稿，可能已切换对话或导航中断，请检查后重试。')
   if(result!=='applied')throw Error('DSH 未接受提取草稿，请在会话就绪后重试。')
   return {accepted:true,draft:true}
  }
  function mount(window){
   const {document,navigator,HTMLElement,HTMLInputElement,HTMLTextAreaElement,Element,Node,Event,KeyboardEvent,MouseEvent,CustomEvent,MutationObserver,ResizeObserver,DOMParser,FileReader,Blob,File,FormData,Image}=window
   ;/*BUNDLE*/
  }
  function Panel(){
   return h('div',{style:{width:'100%',height:'100%',display:'flex',flexDirection:'column',minHeight:0}},
    h('iframe',{title:'杀戮尖塔2创作台 · DSH 原生',style:{width:'100%',flex:1,minHeight:0,border:0},srcDoc:/*HTML*/,onLoad:e=>{
     const w=e.currentTarget.contentWindow
     if(!w)return
     panelWindow=w
     w.__studioLocale=document.documentElement.lang||navigator.language||'zh-CN'
     w.__studioTheme=themeScheme()
     w.__studioAI={send:text=>openAIDraft(String(text||'')),sendExtraction:openExtractionDraft}
     if(w.document.getElementById('studio')&&!w.__nativeMounted){w.__nativeMounted=true;mount(w);syncTheme()}
    }}))
  }
  function Icon(){return h('svg',{width:20,height:20,viewBox:'0 0 24 24',fill:'none',stroke:'currentColor',strokeWidth:1.6},h('path',{d:'M5 4h9l5 5v11H5z M14 4v5h5 M8 12h8 M8 15h6'}))}
  return {inject:['slots','locale'],apply(ctx){
   clientCtx=ctx
   const t=ctx.locale.bind(ns)
   ctx.effect(()=>ctx.locale.register(ns,{zh:{'panel.label':'杀戮尖塔2创作台'},en:{'panel.label':'Slay the Spire 2 Creation Studio'}}),'mod-studio: dictionaries')
   ctx.effect(()=>ctx.slots.inject('main',()=>ctx.slots.register({name:'main',key:id,locale:ns,inject:()=>({})},Panel)),'mod-studio: main')
   ctx.effect(()=>ctx.slots.inject('sidebar.panellist',()=>ctx.slots.register({name:'sidebar.panellist',id,order:17,locale:ns,label:()=>t('panel.label')},Icon)),'mod-studio: sidebar')
   ctx.effect(()=>ctx.on('theme/change',()=>syncTheme()),'mod-studio: theme')
  }}
 }
})
