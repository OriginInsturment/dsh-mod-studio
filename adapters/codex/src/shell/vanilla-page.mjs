import {useEffect,useRef,useState,useLayoutEffect,Fragment} from 'react'
import {colors as fallback,keywordNames as kw} from './vanilla-prefs.mjs'
import {initialCombat} from './combat-model.mjs'
import {CombatPage} from './combat-page.mjs'
import {Profile} from './vanilla-profile.mjs'
import {CustomPage,PaletteView,Pin,Preferences} from './vanilla-custom.mjs'
import {studioElement as h} from '../client-bridge.mjs'

const sections={overview:'核对总览',models:'游戏内容',combat:'战斗试算',hooks:'Hook 时序',scenes:'Godot 场景与资源',locale:'本地化',code:'C# 文件',style:'关键词与颜色',custom:'我的设置'}
const kinds={model:'内容与数据类',enum:'枚举',abstract:'抽象类',mock:'测试模型',locale:'仅文本'}

const fmt=n=>Number(n||0).toLocaleString('zh-CN')
const el=(cls,...kids)=>h('div',{className:'vr-'+cls},...kids)
const row=(...kids)=>el('row',...kids)
const small=x=>h('small',null,x)
const para=x=>h('p',null,x)
const title=x=>h('h3',null,x)
const fill=()=>el('spacer')
const btn=(label,go,cls='',extra={})=>h('button',{type:'button',className:'vr-btn '+cls.replace(/^(line|item|metric)\b/,'vr-$1'),onClick:go,...extra},label)
function Tabs({options,value,select}){
 const ref=useRef()
 useLayoutEffect(()=>{
  const bar=ref.current,active=bar?.querySelector('.chosen')
  if(!active)return
  const reveal=()=>{
   const container=bar.getBoundingClientRect(),item=active.getBoundingClientRect()
   if(item.left<container.left||item.right>container.right)
    bar.scrollLeft+=item.left-container.left-(container.width-item.width)/2
  }
  reveal()
  const observer=new ResizeObserver(reveal)
  observer.observe(bar)
  return()=>observer.disconnect()
 },[value,options])
 return h('div',{ref,className:'vr-tabs'},...Object.entries(options).map(([k,t])=>btn(t,()=>select(k),value===k?'chosen':'',{key:k,'aria-pressed':value===k})))
}
const tabs=(options,value,select)=>h(Tabs,{options,value,select})
const input=(label,value,set,extra={})=>h('input',{type:'search','aria-label':label,placeholder:label,value,onChange:e=>set(e.target.value),maxLength:150,...extra})
const select=(label,value,options,change)=>h('select',{'aria-label':label,value,onChange:e=>change(e.target.value)},options.map(([k,t])=>h('option',{key:k,value:k},t)))
const pageButtons=(data,go)=>!data||data.total<=data.per?null:row(btn('上一页',()=>go(data.page-1),'',{disabled:!data.page}),small((data.page+1)+' / '+Math.ceil(data.total/data.per)),btn('下一页',()=>go(data.page+1),'',{disabled:(data.page+1)*data.per>=data.total}))
const tagClass=k=>k==='model'?'':kinds[k]
function rich(text,palette){
 const out=[],stack=[]
 // Only render colors and emphasis. Resource tokens remain visible text.
 for(const t of String(text||'').split(/(\[color=#[0-9a-f]{6}\]|\[\/color\]|\[\/?(?:gold|blue|red|green|aqua|purple|orange|pink|b|i|center)\])/gi)){
  if(!t)continue
  if(/^\[color=#[0-9a-f]{6}\]$/i.test(t)){stack.push(t.slice(7,-1));continue}
  if(t.toLowerCase()==='[/color]'){const i=stack.findLastIndex(k=>k.startsWith('#'));if(i>=0)stack.splice(i,1);continue}
  if(/^\[\/?(?:gold|blue|red|green|aqua|purple|orange|pink|b|i|center)\]$/i.test(t)){
   const tag=t.slice(t[1]==='/'?2:1,-1).toLowerCase()
   if(t[1]!=='/')stack.push(tag)
   else {const i=stack.lastIndexOf(tag);if(i>=0)stack.splice(i,1)}
   continue
  }
  const colors=stack.filter(k=>Object.hasOwn(palette,k))
  const tone=colors.at(-1)==='gold'&&colors.includes('green')?'green':colors.at(-1)
  out.push(h('span',{key:out.length,style:{color:stack.findLast(k=>k.startsWith('#'))||palette[tone]||palette.cream,fontWeight:stack.includes('b')?700:undefined,fontStyle:stack.includes('i')?'italic':undefined}},t))
 }
 return h('div',{className:'vr-rich'},out)
}
function useReply(api,args,wait=0){
 const [data,set]=useState(null),k=JSON.stringify(args)
 useEffect(()=>{
  if(!args)return
  let live=true
  const timer=setTimeout(()=>{api(args).then(r=>{if(live)set({k,r})},e=>{if(live)set({k,error:e.message})})},wait)
  return()=>{live=false;clearTimeout(timer)}
 },[k])
 return data?.k===k?data:args?.op==='detail'&&data?.r?.row?.id===args.id?{previous:data.r.row}:{}
}
const alert=msg=>msg&&h('p',{className:'vr-error',role:'alert'},msg)
function Readers({file,api,close,jump}){
 const [start,move]=useState(file.line||1),[query,search]=useState(''),[match,setMatch]=useState(0)
 const {r,error}=useReply(api,{op:'read',path:file.path,line:start,term:query,match},query?165:0)
 const pane=useRef()
 useEffect(()=>{
  const box=pane.current,selected=box?.querySelector('.hit')
  if(selected)box.scrollTop=Math.max(0,selected.offsetTop-box.clientHeight*.34)
 },[r])
 const go=line=>{move(line);search('');setMatch(0)}
 return h('section',{className:'vr-reader'},row(btn('← 返回条目',close),h('code',null,file.path),fill(),small('只读快照')),
  alert(error),r?.related?.length?el('related',...r.related.map(v=>btn(v.group+' · '+v.name,()=>jump(v),'link',{key:v.id,title:v.detail}))):null,
  r?.binary?para('此项为二进制资产或未纳入文本索引。可从关联条目查看引用位置。'):h(Fragment,null,
   row(input('文件内查找',query,v=>{search(v);setMatch(0)}),query&&small((r?.totalMatches?match+1:0)+' / '+(r?.totalMatches||0)),
    query&&btn('上一个',()=>setMatch(match-1),'',{disabled:!match}),
    query&&btn('下一个',()=>setMatch(match+1),'',{disabled:match+1>=(r?.totalMatches||0)}),
    fill(),btn('上一段',()=>go(r.start-1),'',{disabled:!r||r.start===1}),small(r?r.start+'–'+r.end+' / '+r.length:''),btn('下一段',()=>go(r.end+1),'',{disabled:!r||r.end>=r.length})),
   h('div',{className:'vr-source',ref:pane,tabIndex:0},r?.lines?.map((l,i)=>h('div',{key:i,className:r.start+i===r.line?'hit':''},h('i',null,r.start+i),h('code',null,l||' '))))))
}
function links(list,read,follow){
 return el('links',...list.map((x,i)=>h('div',{key:i,className:'vr-link-pair'},
  btn(h(Fragment,null,h('span',null,x.label),small(x.path.split('/').at(-1)+' · L'+x.line)),()=>read(x),'line',{title:x.path}),
  x.jump&&follow&&btn('查看分发',()=>follow(x.jump),'link',{'aria-label':'查看分发 '+x.jump.name}))))
}
function Preview({item,palette,go,follow}){
 const [mode,setMode]=useState('normal')
 const {values={},upgrades={},tips=[]}=item.preview||{}
 const raw=item.description||''
 const resolve=(name,token)=>{
  if(mode==='raw'||!Object.hasOwn(values,name))return token
  if(mode==='up'&&Object.hasOwn(upgrades,name)){
   // DynamicVar.ToHighlightedString compares WasJustUpgraded as +1 even for inverseDiff.
   const value=String(Math.trunc(upgrades[name]))
   return token.includes(':')?'[green]'+value+'[/green]':value
  }
  return String(Math.trunc(values[name]))
 }
 let depth=0,hasValue=false,hasUpgrade=false
 const description=raw.replace(/\{(\w+)(?::(?:inverseDiff|diff)\(\))?\}|[{}]/g,(token,name)=>{
  if(!name){depth=Math.max(0,depth+(token==='{'?1:-1));return token}
  if(depth||!Object.hasOwn(values,name))return token
  hasValue=true
  if(Object.hasOwn(upgrades,name))hasUpgrade=true
  return resolve(name,token)
 })
 const words=item.keywords||[]
 const terms=(list)=>list.filter(k=>words.includes(k)).map(k=>'[gold]'+kw[k]+'[/gold]。')
 const body=[...terms(Object.keys(kw).slice(0,5)),description,...terms(['Exhaust','Eternal'])].filter(Boolean).join('\n')
 return body?h(Fragment,null,hasValue&&tabs(hasUpgrade?{normal:'基础数值',up:'升级数值',raw:'变量'}:{normal:'基础数值',raw:'变量'},mode,setMode),
  rich(body,palette),row(small(hasValue?'仅替换源码中明确的数值，保留条件与未解析变量。':'静态文案 · 保留变量与条件标记'),fill(),...words.map(k=>btn(kw[k]||k,()=>go('models','关键词',kw[k]||k),'link',{key:k}))),
  tips.length>0&&el('tips',small('静态提示 · 展开查看'),...tips.map(t=>h('details',{key:t.id},
   h('summary',{title:t.description},t.name),t.description&&rich(t.description,palette),btn('查看'+t.group+' · '+t.name,()=>follow(t),'link')))),
  item.description&&h('details',null,h('summary',null,'原始本地化文本'),h('pre',null,item.description))):null
}
function Explorer({view,change,api,read,go,follow,report,palette,tryCard}){
 const {section,group='',q='',kind='',trait='',page=0,id,linkPage=0,filter=''}=view
 const {r:data,error}=useReply(api,{op:'list',section,group,kind,trait,term:q,page},q?140:0)
 const current=id||data?.rows[0]?.id
 const {r:d,error:problem,previous}=useReply(api,current?{op:'detail',id:current,page:linkPage,term:filter}:null,filter?120:0)
 const reset=obj=>change({...view,id:null,profileTab:null,page:0,linkPage:0,filter:'',...obj})
 const target=d?.row||previous
 const options=section==='models'&&({角色:[['playable','可玩角色']],能力:[['decrement','自身递减'],['remove','自身移除']],卡牌:[['distinct','跨池显示']]})[group]
 const count=report.sections[section]
 return el('explorer',
  el('list',
   el('search',input('名称、类名、路径或正文',q,v=>reset({q:v})),
    select('分类',group,[['','全部分类 · '+fmt(count.total)],...count.groups.map(([k,n])=>[k,k+' · '+fmt(n)])],v=>reset({group:v,trait:''})),
    section==='models'&&select('条目范围',kind,[['','全部条目'],...Object.entries(kinds)],v=>reset({kind:v,trait:''}))),
   options&&row(...options.map(([key,label])=>btn(label,()=>reset({trait:trait===key?'':key,kind:'model'}),trait===key?'chosen':'',{key,'aria-pressed':trait===key}))),
   alert(error),row(small(data?fmt(data.total)+' 条结果':'读取中…'),fill(),btn('清除筛选',()=>reset({q:'',group:'',kind:'',trait:''}),'link')),
   h('div',{className:'vr-scroll',key:[q,kind,group,page].join(':')},
    data?.rows.map(r=>btn(h(Fragment,null,h('strong',null,r.name),small(r.group+' · '+(r.className||r.detail))),()=>change({...view,id:r.id,profileTab:null,linkPage:0,filter:''}),r.id===current?'item chosen':'item',{key:r.id,'aria-pressed':r.id===current,title:r.path})),
    data&&!data.rows.length&&para('没有命中。可清除分类或缩短搜索词。')),
   pageButtons(data,p=>reset({page:p}))),
  h('section',{className:'vr-detail',key:current||''},alert(problem),target&&h(Fragment,null,
   row(h('h2',null,target.name),h('span',{className:'vr-tag'},target.group),small(tagClass(target.kind)),fill(),h(Pin,{item:target,section,scope:report.scope,version:report.version||report.source}),btn('定位原文',()=>read(target),'primary')),
   target.english&&small(target.english+' · '+(target.key||'')),para(target.detail),
   h('code',{className:'vr-path'},target.path+' · L'+target.line),
   h(Preview,{item:target,palette,go,follow}),
   target.preview?.trial&&row(btn('试算基础值',()=>tryCard(target,false)),target.preview.trial.upgraded!==undefined&&btn('试算升级值',()=>tryCard(target,true)),
    small('仅带入明确的基础数值与次数。')) ,
   target.profile&&h(Profile,{item:target,read,follow,tab:view.profileTab,select:profileTab=>change({...view,profileTab})}),
   section==='hooks'&&el('note','按源码位置排列。条件、循环、暂停、提前返回和补丁可能改变实际执行顺序。覆盖候选仅按方法名匹配。'),
   section==='scenes'&&el('note','点击节点、引用或资源路径查看原文。动态加载与继承场景需进 Godot 核对。'),
   row(title(section==='hooks'?'调用与监听':section==='scenes'?'节点与引用':'关联依据'),small(d?fmt(d.total)+' 项':'筛选中…'),fill(),input('筛选关联位置',filter,v=>change({...view,filter:v,linkPage:0}))),
   d&&links(d.links,read,follow),pageButtons(d,n=>change({...view,linkPage:n})),
   d&&!d.links.length&&para(filter?'没有匹配的关联位置。':'未发现静态关联。'))))
}
function StylePage({palette,evidence,read,go}){
 const [text,set]=useState('[gold]保留[/gold]。\n获得[blue]{Block:diff()}[/blue]点[gold]格挡[/gold]。\n[gold]消耗[/gold]。')
 return el('overview',el('columns',
  el('section',title('卡面色彩与关键词'),h('textarea',{rows:5,value:text,maxLength:5000,onChange:e=>set(e.target.value),'aria-label':'富文本试写'}),
   rich(text,palette),small('可输入标记试写。仅预览颜色与强调，未计算动态变量或执行脚本。'),
   el('swatches',...Object.entries(palette).map(([key,v])=>h('div',{key},h('i',{style:{backgroundColor:v}}),key,small(v)))),
   para('v0.111.1 · 前置逐项插入首行，最终依次为不能被打出、固有、保留、奇巧、虚无。后置依次为消耗、永恒。保留和奇巧还取决于回合状态。'),
   para('正文金色不等同于自动获得关键词或悬浮提示。虚无还会附加消耗提示。diff 使用预览值和附魔值，inverseDiff 反向比较。'),
   row(btn('原版关键词',()=>go('models','关键词')),btn('悬浮提示',()=>go('models','悬浮提示')),btn('卡面场景',()=>go('scenes','场景','card.tscn')))),
  el('section',title('源码与场景依据'),links(evidence,read))))
}
function Overview({report:r,go,audit,read}){
 const {models:m,hooks:k,scenes:s,locale:l}=r
 const metric=(n,t,sec,group)=>btn(h(Fragment,null,h('strong',null,fmt(n)),small(t)),()=>go(sec,group),'metric')
 const block=(name,items)=>el('section',title(name),...items)
 const list=(key,heading)=>h('details',null,h('summary',null,heading+' · '+audit[key].length),links(audit[key].map(a=>({...a,label:a.group+' · '+a.name})),read))
 return el('overview',
  row(title('原版静态索引'),small((r.version||'版本未标识')+'　·　'+r.source+'　·　'+fmt(r.textFiles)+' 份文本')),
  el('metrics',metric(m.registered,'子类清单命中','models'),metric(k.definitions,'Hook 定义','hooks','Hook 分发'),metric(s.scenes,'场景','scenes','场景'),metric(s.nodes,'场景节点','scenes','场景'),metric(l.tables,'语言表','locale'),metric(r.sections.code.total,'C# 文件','code')),
  r.profiles&&row(btn('角色与开局',()=>go('models','角色','','model','playable')),btn('状态与回调',()=>go('models','能力','','model')),btn('卡池与外观',()=>go('models','卡牌池','','model')),btn('跨池卡牌 · '+r.profiles.distinct,()=>go('models','卡牌','','model','distinct')),
   small(r.profiles.playable+' 名可玩角色 · '+r.profiles.counters+' 个表盘 · '+r.profiles.dispatch+' 处重写可定位分发')),
  el('columns',
   block('内容与数据类',[para('按实际声明统计，不含测试模型、抽象类与未关联的本地化文本。'),el('groups',...r.modelGroups.map(([g,n])=>btn(g+' '+n,()=>go('models',g,'','model'),'',{key:g}))),
    title('枚举与提示'),el('groups',...r.enumGroups.map(([g,n])=>btn(g+' '+n,()=>go('models',g,'','enum'),'',{key:g}))),
    para('内容与数据类 '+m.models+' · 测试 '+m.mocks+' · 抽象 '+m.abstracts+' · 枚举 '+m.enums),
    list('unmatched','未匹配文本'),list('onlyText','未关联源码'),list('noCardText','无中文正文的卡牌')]),
   block('检查原版行为',[row(btn('打牌顺序',()=>go('hooks','常用流程','OnPlayWrapper')),btn('伤害结算',()=>go('hooks','常用流程','CreatureCmd.Damage')),btn('监听器',()=>go('hooks','监听器顺序'))),
    para(k.calls+' 处显式调用 · '+k.flows+' 组流程 · '+k.dispatches+' 处分发 · '+k.unresolved+' 处调用未定位定义'),
    row(btn('卡面排版',()=>go('style')),btn('场景与资源',()=>go('scenes')),btn('缺失引用',()=>go('scenes','','缺失'))),
    para(s.resolvedExternals+' / '+s.externals+' 条外部声明可定位 · '+s.subresources+' 个内嵌资源 · '+s.dynamic+' 条动态路径或前缀'),
    title('本地化核对'),para(Object.keys(l.languages).length+' 种语言 · '+fmt(l.keys)+' 个键记录。正文检索限中英两种语言。'),
    h('details',null,h('summary',null,'与英文键集合有差异的语言表 · '+l.differences),...audit.locale.map(a=>para(a.language+' / '+a.table+' · 缺 '+a.missing+' · 多 '+a.extra+' · '+a.example))),
    ...r.warnings.map(w=>el('note',w))])))
}
function Library({ctx,start,sourceRoot,onFiles}){
 const [status,setStatus]=useState(null),[err,fail]=useState(''),[nonce,poll]=useState(0)
 const [view,setView]=useState(()=>({section:start.section||'overview',group:start.refGroup||'',q:start.query||''}))
 const [trial,setTrial]=useState(()=>start.trial&&ctx.view?.trialOrigin!==start.trial?{...start.trial,selected:0,group:start.trial.params.mode==='block'?'block':'damage'}:ctx.view?.trial)
 useEffect(()=>{if(ctx.view&&start.trial){ctx.view.trialOrigin=start.trial;ctx.view.trial=trial}},[start.trial])
 const editTrial=next=>{if(ctx.view)ctx.view.trial=next;setTrial(next)}
 const [stack,setStack]=useState([]),[file,open]=useState(null)
 const raw=args=>ctx.api('vanilla-library',{...args,sourceRoot})
 const api=args=>raw({...args,token:status?.token})
 useEffect(()=>{
  let live=true,timer
  const run=async()=>{
   try{
    const s=await raw({op:'status'})
    if(!live)return
    setStatus(s)
    if(s.status==='building')timer=setTimeout(run,700)
   }catch(e){if(live)fail(e.message)}
  }
  if(sourceRoot)run()
  return()=>{live=false;clearTimeout(timer)}
 },[sourceRoot,nonce])
 const load=async sibling=>{
  fail('');setStatus(null);open(null);setStack([]);setView(v=>({...v,id:null,profileTab:null,trait:'',linkPage:0,filter:'',page:0}))
  try{setStatus(await raw({op:'start',sibling}));poll(x=>x+1)}catch(e){fail(e.message)}
 }
 const {r,error}=useReply(api,status?.status==='ready'?{op:'report',token:status.token}:null)
 const go=(section,group='',q='',kind='',trait='')=>{setView({section,group,q,kind,trait});open(null);setStack([])}
 const follow=ref=>{
  setStack(xs=>[...xs,{view,file}].slice(-20));open(null);setView({section:ref.section,id:ref.id,group:ref.group,q:ref.name})
 }
 function back(){
  if(file){open(null);return}
  const prev=stack.at(-1)
  if(prev){setView(prev.view);open(prev.file);setStack(xs=>xs.slice(0,-1))}
 }
 const nav=tabs(!sourceRoot?{combat:'战斗试算',custom:'我的设置'}:r?sections:{overview:'原版索引',combat:'战斗试算',custom:'我的设置'},view.section,key=>go(key))
 function tryCard(item,up){
  const trial=item.preview.trial,amount=up?trial.upgraded:trial.base
  const block=trial.field==='Block'
  editTrial({name:item.name+(up?' · 升级':' · 基础'),params:{...initialCombat(),...(block?{mode:'block',gain:amount,block:0}:{damage:amount,hits:trial.hits})},selected:0,group:block?'block':'damage'})
  follow({section:'combat'})
 }
 const issue=err||error||status?.message
 return h('main',{className:'ms2-page vr-page'},
  row(h('h2',null,sourceRoot?'原版图鉴':'工程工具'),r&&small(r.report.version||r.report.source),fill(),
   ctx.focus?.origin&&btn('返回来源页',()=>ctx.back()),
   btn('源码文件',onFiles),r&&status?.canPair&&btn(r.report.source==='project'?'切换到配套源码':'仅索引当前工程',()=>load(r.report.source==='project'),'link'),r&&btn('重新索引',()=>load(r.report.source==='code + project'))),
  alert(issue),nav,
  !sourceRoot&&view.section!=='combat'&&el('note','尚未挂载游戏源码。要查看原版内容，请从「源码文件」选择游戏参考目录。配色可独立使用。'),
  view.section==='combat'&&!file&&stack.length>0&&row(btn('← 返回上一项',back,'link')),
  view.section==='combat'&&!file?h(CombatPage,{state:trial,set:editTrial,report:r?.report,read:open,follow}):
  view.section==='custom'||!sourceRoot?h(CustomPage,{scope:r?.report.scope,version:r?.report.version||r?.report.source,open:follow}):!r&&el('welcome',title('本机只读 · 游戏内容与 Godot 资源'),h('code',null,sourceRoot),
   status?.status==='building'?h(Fragment,null,para(status.progress?.stage||'正在索引…'),h('progress',{value:status.progress?.done||undefined,max:status.progress?.total||1}),small((status.progress?.done||0)+' / '+(status.progress?.total||'…'))):
   status&&h(Fragment,null,para('按当前挂载生成本地内存索引，不运行游戏、不写文件、不发送给 AI。首次索引可能需要数秒。'),
    status.canPair&&para('配套模式同时读取 project 同级 code 中的 C# 与 release_info.json，并校验目录结构。适合本机原版快照。'),
    row(status.canPair&&btn('索引原版源码与场景',()=>load(true),'primary'),btn('仅索引当前工程',()=>load(false),status.canPair?'':'primary'))),
   issue&&btn('重新检查挂载',()=>{fail('');poll(x=>x+1)})),
  r&&view.section!=='custom'&&(view.section!=='combat'||file)&&h(PaletteView,null,
   stack.length>0&&!file&&row(btn('← 返回上一项',back,'link')),
   file?h(Readers,{file,api,close:back,jump:follow,key:file.path+file.line}):
   view.section==='overview'?h(Overview,{...r,go,read:open}):
   view.section==='style'?h(StylePage,{evidence:r.evidence,palette:{...fallback,...r.report.palette},go,read:open}):
   h(Explorer,{key:status.token,tryCard,view,change:setView,api,go,follow,read:open,report:r.report,palette:{...fallback,...r.report.palette}})))
}
export function VanillaPage({ctx}){
 const [visible,set]=useState(()=>ctx.focus?.section&&Object.hasOwn(sections,ctx.focus.section)?ctx.focus.section:'')
 if(!visible)return h('div',{className:'vr-files'},el('launch',btn(ctx.source?.root?'原版图鉴 · 模型 / Hook / Godot':'我的设置 · 配色与收藏',()=>set(ctx.source?.root?'overview':'custom'),'primary'),btn('战斗试算',()=>set('combat')),small(ctx.source?.root?'按当前挂载只读索引':'工程配色无需挂载源码')),ctx.legacy())
 return h(Preferences,{ctx,key:JSON.stringify([ctx.state.root,ctx.state.project?.modId,ctx.source?.root])},h(Library,{ctx,sourceRoot:ctx.source?.root,start:{...ctx.focus,section:visible},onFiles:()=>set(false)}))
}
