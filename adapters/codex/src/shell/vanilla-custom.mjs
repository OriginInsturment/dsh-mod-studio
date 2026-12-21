import {createContext,Fragment,useState,useContext,useEffect,useRef} from 'react'
import {studioElement as h} from '../client-bridge.mjs'
import {colors,labels,hex,defaults,validateVanilla,checkedSwatches,keywordNames,pinKey} from './vanilla-prefs.mjs'

const cssKey='studio:reference-refresh'
const btn=(label,onClick,cls='',disabled=false,attrs={})=>h('button',{type:'button',className:'vr-btn '+cls,onClick,disabled,...attrs},label)
const panel=(...children)=>h('div',{className:'vr-section'},...children)
const row=(...children)=>h('div',{className:'vr-row'},...children)
const title=s=>h('h3',null,s)
const para=s=>h('p',null,s)
const config=ctx=>({projectRoot:ctx.state?.root,modId:ctx.state?.project?.modId})
const Pref=createContext(null)
export const useVanillaPreferences=()=>useContext(Pref)
function luminance(hexValue){
 const rgb=hexValue.slice(1).match(/../g).map(s=>parseInt(s,16)/255)
 const [r,g,b]=rgb.map(n=>n<=0.04045?n/12.92:((n+0.055)/1.055)**2.4)
 return 0.2126*r+0.7152*g+0.0722*b
}
function hardToRead(color){
 if(!hex(color))return false
 const bg=luminance('#30282a')+0.05,fg=luminance(color)+0.05
 return Math.max(bg,fg)/Math.min(bg,fg)<3
}
export function Preferences({ctx,children}){
 const [data,set]=useState(null),[err,fail]=useState(''),[saving,pending]=useState(false),[revision,refresh]=useState(0)
 const live=useRef(false)
 const {projectRoot,modId}=config(ctx)
 const view=ctx.view||{}
 const [,bump]=useState(0)
 const cached=view.vanillaEdit?.modId===modId?view.vanillaEdit:null
 function cache(value,base){
  if(value)view.vanillaEdit={modId,value,base}
  else delete view.vanillaEdit
  if(live.current)bump(v=>v+1)
  ctx.publishSave?.('vanilla-settings',value?'dirty':'idle')
 }
 function notify(value){
  window.dispatchEvent(new CustomEvent(cssKey,{detail:{projectRoot,modId,value}}))
 }
 useEffect(()=>{
  live.current=true
  let valid=true
  async function read(){
   try{
    await view.vanillaWriting?.catch(()=>{})
    if(!valid)return
    const v=await ctx.api('b2-vanilla-read',{projectRoot,modId})
    if(valid){set(v);fail('');notify(v.value)}
   }catch(e){if(valid)fail(e.message)}
  }
  read()
  return()=>{live.current=false;valid=false}
 },[projectRoot,modId,revision])
 const value=data?.value||defaults()
 async function save(next){
  if(!data||saving||view.vanillaWriting||cached&&cached.base!==data.revision)return false
  pending(true)
  try{
   const checked=validateVanilla(next)
   const request=ctx.api('b2-vanilla-save',{projectRoot,modId,revision:data.revision,value:checked,confirm:true})
   view.vanillaWriting=request
   const v=await request
   if(cached&&view.vanillaEdit===cached)cache(null)
   notify(v.value)
   if(!live.current)return false
   set(v);fail('')
   return true
  }catch(e){if(live.current)fail(e.message);return false}
  finally{delete view.vanillaWriting;if(live.current)pending(false)}
 }
 return h(Pref.Provider,{value:{value,save,cache,cached,ready:!!data&&!saving,error:err,reload:()=>{cache(null);set(null);fail('');refresh(x=>x+1)},revision:data?.revision}},children)
}
export function ProjectPalette({ctx}){
 const {projectRoot,modId}=config(ctx)
 useEffect(()=>{
  if(!projectRoot||!modId||!ctx.api)return
  let current=true
  const root=document.getElementById('studio')
  function apply(prefs){
   if(!root)return
   if(prefs?.swatches?.length)root.dataset.vrSwatches=JSON.stringify(prefs.swatches)
   else delete root.dataset.vrSwatches
   for(const k of Object.keys(keywordNames)){
    const v=prefs?.keywords?.[k]
    if(hex(v))root.style.setProperty('--vr-key-'+k,v)
    else root.style.removeProperty('--vr-key-'+k)
   }
   for(const k of Object.keys(colors)){
    const v=prefs?.colors?.[k]
    if(hex(v))root.style.setProperty('--vr-'+k,v)
    else root.style.removeProperty('--vr-'+k)
   }
  }
  function receive(e){
   if(e.detail?.projectRoot===projectRoot&&e.detail.modId===modId){current=false;apply(e.detail.value)}
  }
  apply(null)
  window.addEventListener(cssKey,receive)
  ctx.api('b2-vanilla-read',{projectRoot,modId}).then(x=>{if(current)apply(x.value)}).catch(()=>{})
  return()=>{current=false;window.removeEventListener(cssKey,receive);apply(null)}
 },[projectRoot,modId])
 return null
}
export function Pin({item,section,version,scope}){
 const pref=useContext(Pref)
 const [feedback,tell]=useState('')
 const {pins}=pref.value
 const pinned=pins.some(p=>p.id===item.id&&p.scope===scope&&p.version===version)
 return row(btn(pinned?'已收藏':'收藏到工程',async()=>{
  if(pinned)return
  const ok=await pref.save({...pref.value,pins:[...pins,{id:item.id,name:item.name,group:item.group,note:'',section,version,scope}]})
  tell(ok?'已保存，可在「我的设置」备注与排序':'保存失败')
 },'',!pref.ready||!!pref.cached||pinned||pins.length>=60,{title:'仅保存引用与标识，不复制原版文件。最多 60 项。'}),
 pref.cached&&h('small',null,'请先保存或放弃「我的设置」中的修改'),feedback&&h('small',null,feedback),pref.error&&para(pref.error))
}
function Editor({pref,open,version,scope}){
 const draft=pref.cached?.value||pref.value
 const stale=pref.cached&&pref.cached.base!==pref.revision
 const changed=JSON.stringify(draft)!==JSON.stringify(pref.value)
 const palette={...colors,...draft.colors}
 const patch=v=>{const next={...draft,...v};pref.cache(JSON.stringify(next)===JSON.stringify(pref.value)?null:next,pref.cached?.base||pref.revision)}
 function color(key,v){
  const next={...draft.colors}
  if(v===null)delete next[key]
  else next[key]=v
  patch({colors:next})
 }
 function change(index,move,note){
  const pins=draft.pins.slice()
  if(note!==undefined)pins[index]={...pins[index],note}
  else if(move===0)pins.splice(index,1)
  else pins.splice(index+move,0,...pins.splice(index,1))
  patch({pins})
 }
 function changeSwatch(index,delta){
  const swatches=draft.swatches.slice()
  if(!delta)swatches.splice(index,1)
  else swatches[index]={...swatches[index],...delta}
  patch({swatches})
 }
 let problem=''
 try{checkedSwatches(draft.swatches)}catch(e){problem=e.message}
 const valid=!problem&&Object.values(palette).every(hex)&&Object.values(draft.keywords).every(hex)
 const keywordColor=k=>draft.keywords[k]??palette.gold
 function keyword(k,v){
  const keywords={...draft.keywords}
  if(v===null)delete keywords[k]
  else keywords[k]=v.toUpperCase()
  patch({keywords})
 }
 const dim=[...Object.keys(palette).filter(k=>hardToRead(palette[k])).map(k=>labels[k].split(' / ')[0]),
  ...Object.keys(draft.keywords).filter(k=>hardToRead(draft.keywords[k])).map(k=>keywordNames[k]),
  ...draft.swatches.filter(s=>hardToRead(s.color)).map(s=>s.name||'未命名色')]
 const sample=(key,text)=>h('span',{style:{color:hex(palette[key])?palette[key]:colors[key]}},text)
 return h(Fragment,null,
  row(btn('保存到当前工程',()=>pref.save(draft),'primary',!pref.ready||!!stale||!valid||!changed),
   btn('还原原版配色',()=>patch({colors:{},keywords:{}})),btn('放弃本页修改',()=>pref.cache(null),'',!changed&&!stale),
   h('small',{role:'status'},stale?'其他窗口已修改设置。请先复制需保留的修改，再放弃本页修改。':!valid?problem||'颜色需为 #RRGGBB':changed?'尚未保存 · 切换页面保留，关闭面板前请保存':'已与当前工程同步')),
  h('div',{className:'vr-overview'},h('div',{className:'vr-columns'},
   panel(title('工程预览配色'),para('影响本工程的创作台卡面预览。原版图鉴保留来源色。实际游戏内的局部颜色需在内容描述中插入颜色标签。'),
    h('div',{className:'vr-rich',style:{fontSize:draft.font,lineHeight:draft.space}},h('span',{style:{color:hex(keywordColor('Retain'))?keywordColor('Retain'):colors.gold}},'保留'),sample('cream','。获得'),sample('blue',' 5 '),sample('cream','点'),sample('gold','格挡'),sample('cream','。'),h('br'),sample('green','升级 +3'),sample('red','　降低 −2'),sample('purple','　附魔'),sample('aqua','　灵力'),sample('pink','　印记'),sample('orange','　警告'),
     h('div',{className:'vr-sample-terms'},...Object.entries(keywordNames).map(([k,name])=>h('span',{key:k,style:{color:hex(keywordColor(k))?keywordColor(k):colors.gold}},name)))),
    dim.length>0&&h('small',{className:'vr-contrast',role:'status'},'在样例底色上较难辨认 · '+dim.join('、')) ,
    h('details',{className:'vr-kw'},
     h('summary',null,'按关键词单独配色 · '+Object.keys(draft.keywords).length+' / 7'),
     para('默认跟随金色。单独设色只影响自动生成的关键词行，正文中的同名词仍按文字标签显示。'),
     ...Object.entries(keywordNames).map(([k,label])=>h('div',{key:k,className:'vr-color-row'},
      h('label',{htmlFor:'vr-key-'+k},label),
      h('input',{type:'color',id:'vr-key-'+k,value:hex(keywordColor(k))?keywordColor(k):colors.gold,onChange:e=>keyword(k,e.target.value)}),
      h('input',{'aria-label':label+' 色值',maxLength:7,value:keywordColor(k),'aria-invalid':!hex(keywordColor(k)),onChange:e=>keyword(k,e.target.value)}),
      btn('跟随',()=>keyword(k,null),'link',!Object.hasOwn(draft.keywords,k),{'aria-label':'跟随金色 '+label})))),
    ...Object.keys(colors).map(k=>h('div',{key:k,className:'vr-color-row'},h('label',{htmlFor:'vr-'+k},labels[k]),
     h('input',{type:'color',id:'vr-'+k,value:hex(palette[k])?palette[k]:colors[k],onChange:e=>color(k,e.target.value.toUpperCase())}),
     h('input',{'aria-label':k+' 色值',value:palette[k],'aria-invalid':!hex(palette[k]),maxLength:7,onChange:e=>color(k,e.target.value.toUpperCase())}),
     btn('默认',()=>color(k,null),'link',!Object.hasOwn(draft.colors,k),{'aria-label':'重置 '+k}))),
    row(title('原版图鉴 · 富文本排版'),btn('还原排版',()=>patch({font:16,space:1.8}),'link',draft.font===16&&draft.space===1.8)),row('字号',h('input',{type:'range',min:12,max:28,value:draft.font,'aria-label':'图鉴字号',onChange:e=>patch({font:+e.target.value})}),draft.font+' px'),
    row('行距',h('select',{'aria-label':'图鉴行距',value:draft.space,onChange:e=>patch({space:+e.target.value})},...[1.4,1.6,1.8,2,2.2].map(n=>h('option',{value:n,key:n},n+' 倍'))))),
   panel(row(title('常用色 · '+draft.swatches.length+' / 24'),btn('新增颜色',()=>changeSwatch(draft.swatches.length,{name:'',color:'#FF66CA'}),'',draft.swatches.length>=24)),
    para('在描述里选中文字，展开「文字样式」可插入常用色。写入的是固定色值，修改色板不会改动已有文本。'),
    ...draft.swatches.map(({name,color},i)=>h('div',{className:'vr-color-row',key:i},
     h('input',{'aria-label':'常用色名称 '+(i+1),placeholder:'例如 灯火',maxLength:16,value:name,onChange:e=>changeSwatch(i,{name:e.target.value})}),
     h('input',{type:'color','aria-label':'取色 '+(i+1),value:hex(color)?color:'#000000',onChange:e=>changeSwatch(i,{color:e.target.value.toUpperCase()})}),
     h('input',{'aria-label':'常用色值 '+(i+1),maxLength:7,value:color,'aria-invalid':!hex(color),onChange:e=>changeSwatch(i,{color:e.target.value.toUpperCase()})}),
     btn('移除',()=>changeSwatch(i,null),'link',false,{'aria-label':'移除颜色 '+(i+1)}))),
    title('我的对照清单 · '+draft.pins.length+' / 60'),para('在内容、Hook 或场景详情点击「收藏到工程」。上下移动调整核对顺序，备注记录你要检查的触发条件。不会改变游戏里的 Hook 调度。'),
    ...draft.pins.map((p,i)=>h('div',{className:'vr-pin',key:pinKey(p)},
     row(h('strong',null,(i+1)+'　'+p.name),h('small',null,p.group),(!scope||scope!==p.scope||p.version!==version)&&h('small',null,!scope?'需先索引来源':!p.scope?'旧收藏 · 请重新收藏':'来源不同 · '+p.version)),
     h('textarea',{rows:2,maxLength:1000,value:p.note,'aria-label':'备注 '+p.name,placeholder:'写下要核对的时机、对象或变更…',onChange:e=>change(i,0,e.target.value)}),
     row(btn('查看',()=>open(p),'link',changed||!scope||scope!==p.scope||!version||p.version!==version),btn('上移',()=>change(i,-1),'',!i),btn('下移',()=>change(i,1),'',i===draft.pins.length-1),btn('移除',()=>change(i,0)))))))))
}
export function CustomPage({open,version,scope}){
 const pref=useContext(Pref)
 return h(Fragment,null,pref.error&&row(para(pref.error),btn(pref.cached?'放弃修改并重新读取':'重新读取',pref.reload)),pref.revision?h('div',{className:'vr-edit-wrap',inert:!pref.ready},h(Editor,{pref,open,version,scope,key:pref.revision})):!pref.error&&para('正在读取工程设置…'))
}
export function PaletteView({children}){
 const pref=useContext(Pref)
 return h('div',{className:'vr-typeset',style:{'--vr-size':pref.value.font+'px','--vr-space':pref.value.space}},children)
}


export function SaveColor({color,initial}){
 const pref=useContext(Pref)
 const [name,rename]=useState(initial),[open,show]=useState(false)
 const rgb=color.slice(0,7).toUpperCase()
 const {swatches}=pref.value
 const match=swatches.find(s=>s.color.toUpperCase()===rgb)
 if(color.length===9&&color.slice(-2).toUpperCase()!=='FF')return h('small',null,'含透明度 · 仅供参考')
 if(match)return h('small',null,'已收录 · '+match.name)
 if(pref.cached)return h('small',null,'请先处理我的设置中的未保存修改')
 if(swatches.length>=24)return h('small',null,'常用色已满')
 if(!open)return btn('加入常用色',()=>show(true),'',!pref.ready,{'aria-label':'加入常用色 '+initial})
 const next=[...swatches,{name,color:rgb}]
 let issue=''
 try{checkedSwatches(next)}catch(e){issue=e.message}
 return row(h('input',{'aria-label':'颜色名称',value:name,maxLength:16,disabled:!pref.ready,onChange:e=>rename(e.target.value)}),
  btn('确认加入',()=>pref.save({...pref.value,swatches:next}),'primary',!pref.ready||!!issue),
  btn('取消',()=>show(false),'link',!pref.ready),issue&&h('small',null,issue),pref.error&&para(pref.error))
}
