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
  function openAIDraft(text){
   const ui=clientCtx&&clientCtx.get('uiWorkspace')
   if(!ui||typeof ui.startSession!=='function')throw Error('DSH 会话服务不可用，请复制内容到对话。')
   ui.startSession(undefined,{prompt:text,whenDraftExists:'append'})
   return {accepted:true,draft:true}
  }
  // 面板里的「打开目录窗口」改用 DSH 内置的系统目录选择窗口。
  function openDirectoryPicker(){
   const ui=clientCtx&&clientCtx.get('uiWorkspace')
   if(!ui||typeof ui.pickDirectory!=='function')throw Error('DSH 目录窗口不可用，请使用面板内浏览。')
   return ui.pickDirectory()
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
     w.__studioAI={send:text=>openAIDraft(String(text||''))}
     w.__studioPickDirectory=()=>openDirectoryPicker()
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
