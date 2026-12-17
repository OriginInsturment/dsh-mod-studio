import {FrameStudio,VisualStudio} from './visual-studio.mjs'
import {SpineStudio} from './spine-studio.mjs'
import {MediaIntegrity} from './media-integrity.mjs'
import {SoundOutput} from './sound-output.mjs'
import {ArtBrief} from './art-brief.mjs'
import {WorkButton} from './work-button.mjs'
import {mediaItemName} from './media-model.mjs'
import {CardStudio,mediaRelations} from './card-studio.mjs'
import {PortraitStudio} from './portrait-studio.mjs'
import {SoundCues} from './sound-cues.mjs'
import {useState,useEffect,useRef,Fragment,useMemo} from 'react'
import {h,btn,row,input,hint,select,check} from './design-ui.mjs'
import {titles} from './content-model.mjs'
import {categories,pictureKinds,audioKinds,categoryOf,mediaRows,sizeOf,cleanPath,isAudio,isPicture} from './media-model.mjs'

const label=file=>file.missing?'缺失':file.unknown?'待核对':file.duplicate?'重复内容':file.type
const audioLimit=12*1024*1024,imageLimit=1048576
const plain=(s)=>s.split('/').at(-1)
const codes={music:'M6 17V5l13-3v13 M6 8l13-3 M6 17a3 2.5 0 1 1-6 0a3 2.5 0 1 1 6 0 M19 15a3 2.5 0 1 1-6 0a3 2.5 0 1 1 6 0',audio:'M3 10v4 M7 6v12 M12 3v18 M17 8v8 M21 10v4',image:'M3 4h18v16H3z M3 17l6-6 4 4 3-3 5 5 M17 8a1 1 0 1 0-2 0 1 1 0 1 0 2 0',file:'M5 3h9l5 5v13H5z M14 3v6h5 M9 13h6 M9 17h5'}
function icon(k){
 return h('svg',{'aria-hidden':true,viewBox:'-1 0 25 24',width:24,height:24,fill:'none',stroke:'currentColor',strokeWidth:1.6,strokeLinecap:'round',strokeLinejoin:'round'},h('path',{d:codes[k]}))
}
function MediaTile({x,ctx,selected,pick,asList,locked}){
 const role=categoryOf(x),sound=isAudio(x.path)
 const [bad,broken]=useState(false)
 const image=!bad&&!x.missing&&!x.unknown&&isPicture(x.path)&&ctx.contentTools?.assetUrl
 return h('button',{type:'button',className:'media-tile'+(asList?' media-row':'')+(sound?' sound':''),
  title:x.path,'aria-pressed':selected,'aria-label':x.path,disabled:locked,onClick:()=>pick(x.path)},
  h('span',{className:'media-thumb'},image?h('img',{src:ctx.contentTools.assetUrl(x.path),alt:'',loading:'lazy',onError:()=>broken(true)}):icon(sound?role==='music'?'music':'audio':isPicture(x.path)?'image':'file')),
  h('span',{className:'media-name'},h('b',null,plain(x.path)),h('small',null,x.path.split('/').slice(0,-1).join('/')||'工程根目录')),
  h('span',{className:'media-size'},h('span',null,x.unknown||x.duplicate||x.missing?label(x):categories[role]||x.type),h('small',null,sizeOf(x.size))))
}
function LocalAudio({player,src,...props}){
 const local=useRef(null),ref=player||local
 useEffect(()=>{
  const element=ref.current
  return ()=>{
   if(!element)return
   element.pause()
   element.removeAttribute('src')
   element.load()
  }
 },[ref])
 return h('audio',{...props,ref,src})
}
function Player({info,direct,path,call,ctx,file,onSaved,locked}){
 const player=useRef(null)
 const [audio,set]=useState(direct||''),[progress,loading]=useState(0),[err,warn]=useState('')
 const run=useRef(0)
 useEffect(()=>()=>{run.current++},[])
 async function load(){
  const current=++run.current
  loading(1);warn('')
  try{
   let offset=0,parts=[]
   while(offset<info.size){
    const r=await call('chunk',{path,digest:info.digest,offset})
    if(current!==run.current)return
    if(!Number.isSafeInteger(r.next)||r.next<=offset||r.next>info.size||r.done!==(r.next===info.size))throw Error('音频分段不完整，请刷新。')
    parts.push(r.content);offset=r.next;loading(Math.max(1,Math.round(offset*100/info.size)))
   }
   set('data:'+info.mime+';base64,'+parts.join(''))
  }catch(e){if(current===run.current)warn(e.message)}
  finally{if(current===run.current)loading(0)}
 }
 return h('div',{className:'media-player'},
  h('div',{className:'media-track'},icon('audio'),h('strong',null,plain(path).split('.').pop().toUpperCase()),hint(file.missing?'文件缺失':sizeOf(file.size))),
  audio?h(LocalAudio,{player,controls:true,src:audio,preload:'metadata',onError:()=>warn('当前宿主无法解码或播放该文件。')}):
   !info?null:progress?btn('取消加载 · '+progress+'%',()=>{run.current++;loading(0)}):btn('载入试听 · '+sizeOf(info.size),load),
  err&&h('p',{role:'alert'},err),
  h(SoundCues,{ctx,file,player,loaded:!!audio,onSaved,locked}))
}
export function ResourcePage({ctx,standalone=false,selectImage,initialCategory}){
 const projectRoot=ctx.state.root,mod=ctx.state.project.modId
 const origin=standalone?ctx.focus||{}:{}
 const saved=selectImage?null:ctx.view?.media
 const start=initialCategory||origin.category||saved?.category||(selectImage?'images':'all')
 const [category,change]=useState(start),[max,count]=useState(36),[list,format]=useState(saved?.list??false)
 const [data,set]=useState(),[error,warn]=useState(''),[path,pick]=useState(cleanPath(origin.file||(!origin.category&&saved?.path)||'')),[query,filter]=useState(origin.category?'':saved?.query||''),[kind,limit]=useState('全部')
 const [detail,show]=useState(),[busy,wait]=useState(false),[upload,stage]=useState(),[item,choose]=useState(origin.itemId||''),[purpose,use]=useState(''),[preview,review]=useState(null)
 const call=(action,args)=>ctx.api('b2-resource-'+action,{projectRoot,revision:data?.revision,...args})
 const [approved,approve]=useState(false),[msg,notice]=useState('')
 const panel=useRef(),selection=useRef(false)
 const [studio,openStudio]=useState(''),[brief,showBrief]=useState(false)
 async function reload(){
  const result=await call('list')
  if(!selection.current&&origin.file){
   const exact=result.files.find(f=>f.path===cleanPath(origin.file))
   if(exact)change(categoryOf(exact))
   else notice('未找到当前条目记录的路径 · '+origin.file)
  }
  selection.current=true
  set(result);review(null);stage(null);approve(false)
 }
 async function run(fn){if(busy)return;wait(true);warn('');try{await fn()}catch(e){warn(e.message)}finally{wait(false)}}
 useEffect(()=>{run(reload)},[projectRoot])
 const pool=(data?.files||[]).filter(x=>!selectImage||isPicture(x.path))
 const files=mediaRows(pool,category,query,kind)
 const file=files.find(x=>x.path===path)||files[0]
 const audio=isAudio(file?.path||'')
 const supported=file?.digest&&(audio&&file.size<=audioLimit||isPicture(file.path)&&file.size<=imageLimit)
 const locked=busy||!!upload||!!preview||!!studio||brief
 const visibleDetail=detail?.path===file?.path&&detail?.digest===file?.digest?detail:null
 const related=useMemo(()=>{
  if(!file)return []
  const matches=mediaRelations(ctx.drafts,ctx.state.project,file.path)
  for(const r of visibleDetail?.uses||[])if(r.tab&&r.id&&!matches.some(v=>v.tab===r.tab&&v.id===r.id)){
   matches.push({tab:r.tab,id:r.id,title:r.title,kind:titles[r.tab],via:'已保存预设'})
  }
  return matches
 },[file?.path,ctx.drafts,ctx.state.project,visibleDetail])
 useEffect(()=>{if(!selectImage&&ctx.view&&data)ctx.view.media={category,path:file?.path,list,query}},[category,file?.path,list,query,data])
 useEffect(()=>{
   let live=true
   show(prev=>prev?.path===file?.path&&prev?.digest===file?.digest&&studio?prev:null);review(null);warn('')
   const role=file&&categoryOf(file)
   use(role&&!['images','audio','scene','other'].includes(role)?categories[role]:'')
   if(!upload&&panel.current)panel.current.scrollTop=0
   if(file)call('detail',{path:file.path}).then(x=>{if(live)show({...x,path:file.path,digest:file.digest})},e=>{if(live)warn(e.message)})
   return ()=>{live=false}
 },[file?.path,data])
 const links=data?.links.filter(x=>x.path===file?.path)||[]
 const name=id=>mediaItemName(data?.items,id)
 const bind=(id,key,remove=false)=>{
   const old=data.links.find(l=>l.itemId===id&&l.purpose===key.trim())
   review({itemId:id,purpose:key,remove,path:file.path,before:old?.path||'无绑定'})
 }
 const examine=async(payload,urls=[])=>{
   stage(null);approve(false)
   const result=await call('preview',payload)
   stage({...result,payload,urls})
   if(panel.current)panel.current.scrollTop=0
 }
 async function copyImage({filename,content,category}){
   if(!/\.png$/i.test(filename)||!filename.trim()||atob(content).length>imageLimit)throw Error('请使用 1 MiB 以内的 PNG 副本和有效的文件名。')
   if(ctx.isCurrentProject?.()===false)throw Error('工程已切换。')
   const source={path:file.path,digest:file.digest}
   await examine({files:[{filename,content,category}],copyOnly:true,source},['data:image/png;base64,'+content])
   openStudio('')
 }
 const open=(e,target,bindingId,sound)=>{
   const sources=Array.from(e.target.files)
   e.target.value=''
   if(!sources.length)return
   run(async()=>{
    stage(null)
    const total=sources.reduce((n,x)=>n+x.size,0)
    if(sources.length>16||sources.some(x=>x.size>(sound?audioLimit:imageLimit))||total>(sound?audioLimit:4*imageLimit))throw Error(sound?'每批最多 16 个音频，共 12 MiB。':'每批限 16 张、合计 4 MiB，单张限 1 MiB。')
    for(const src of sources){
     if(sound?!isAudio(src.name):!isPicture(src.name))throw Error('请检查文件格式 · '+src.name)
     if(sound)continue
     const bitmap=await createImageBitmap(src).catch(()=>null)
     if(!bitmap)throw Error('不能解码图片 · '+src.name)
     try{if(!bitmap.width||!bitmap.height||bitmap.width*bitmap.height>33554432)throw Error('图片尺寸无效或超过 3200 万像素 · '+src.name)}
     finally{bitmap.close()}
    }
    const urls=await Promise.all(sources.map(src=>new Promise((resolve,reject)=>{
     const reader=new FileReader()
     reader.onload=()=>resolve(reader.result)
     reader.onerror=()=>reject(Error('读取失败 '+src.name))
     reader.readAsDataURL(src)
    })))
    const dest=sound?category==='sfx'?'sfx':'music':pictureKinds.includes(category)?category:'images'
    await examine({bindingId,files:sources.map((src,i)=>({filename:src.name,content:urls[i].split(',')[1],target,category:dest}))},urls)
   })
 }
 const picker=(target,bindingId,sound=false)=>{
  const text=bindingId?'仅此绑定另存':target?'同路径替换':sound?(category==='sfx'?'导入音效':'导入音乐'):({cards:'导入卡面',frames:'导入卡框',effects:'导入特效',portraits:'导入立绘'})[category]||'导入图片'
  return h('label',{className:'btn sm media-picker'+(!target&&!bindingId?' main-picker':''),tabIndex:locked?-1:0,
    onKeyDown:e=>{if(['Enter',' '].includes(e.key)){e.preventDefault();e.currentTarget.querySelector('input').click()}}},
    text,h('input',{type:'file','aria-label':text,multiple:!target&&!bindingId,accept:sound?'.wav,.mp3,.ogg':'.png,.jpg,.jpeg,.webp',hidden:true,onChange:e=>open(e,target,bindingId,sound),disabled:locked||!data||data.blocked||data.undo?.pending}))
 }
 const retain=upload?.payload.retain
 const undo=upload?.payload.undo
 const replacing=!retain&&upload?.impact.some(x=>!!x.before)
 const commit=()=>run(async()=>{
   const result=await call(retain?'retain':undo?'undo':'import',{...upload.payload,stamp:upload.stamp,confirm:true,replace:approved})
   stage(null);limit('全部');filter('');pick(result.file||'')
   if(result.file&&!undo)change(categoryOf({path:result.file}))
   await reload()
   notice(retain?'已核对并保留完整批次，未修改文件。':undo?'已恢复上批素材。':'已写入 · '+result.file)
 })
 const switchRole=v=>{change(v);limit('全部');filter('');count(36);pick('');notice('')}
 const sound=audioKinds.includes(category),visual=pictureKinds.includes(category)
 const tabs=selectImage?pictureKinds:['all',...pictureKinds,...audioKinds,'scene','other']
 const gallery=files.slice(0,max)
 if(file&&!gallery.includes(file))gallery.unshift(file)
 const close=()=>openStudio('')
 const frames=(data?.files||[]).filter(x=>x.digest&&categoryOf(x)==='frames'&&isPicture(x.path)).map(x=>x.path)
 const framePicker=selectImage&&initialCategory==='frames'
 const frameProblem=framePicker&&file&&!/^[A-Za-z0-9_./-]+$/.test(file.path)
 const linked=visibleDetail?.uses?.filter(x=>x.cue||x.visual)||[]
 const primary=categoryOf(file||{path:''})
 const buttons=[['card','卡面取景'],['frame','卡框对照'],['portrait','立绘预览'],['states','角色状态'],['effect','特效配置']]
 const highlight=({cards:'card',frames:'frame',portraits:'portrait',effects:'effect'})[primary]||'card'
 const top=h('div',{className:'media-head'},
   h('div',null,h('h2',null,framePicker?'选择卡框':selectImage?'选择工程图片':'素材资源'),h('small',null,origin.sourceName?'来自 '+origin.sourceName:mod+' · '+pool.length+' 项')),
   h('div',{className:'media-actions'},
    origin.section==='content'&&btn('返回内容',()=>ctx.back(),false,locked),
    origin.section==='mechanism'&&btn('返回机制',()=>ctx.navigate('mechanisms',{id:origin.itemId,restoreView:true}),false,locked),btn('重新扫描',()=>run(reload),false,locked),
    !selectImage&&btn('提示词与参考图',()=>showBrief(true),false,locked),
    !selectImage&&btn('素材检查',()=>openStudio('check'),false,locked),
    !selectImage&&sound&&btn('音频代码',()=>openStudio('sound'),false,locked),
    !selectImage&&data?.undo?.pending&&btn('核对保留完整批次',()=>run(()=>examine({retain:true,batchId:data.undo.id})),false,locked),
    !selectImage&&data?.undo&&btn(data.undo.pending?'预览中断恢复':'预览撤销上批 · '+data.undo.files.length,()=>run(()=>examine({undo:true,batchId:data.undo.id})),false,locked),
    !sound&&!selectImage&&picker(),!visual&&!selectImage&&picker(undefined,undefined,true)))
 const left=h('div',{className:'media-nav'},...tabs.map(k=>h('button',{type:'button',key:k,'aria-pressed':category===k,disabled:locked,onClick:()=>switchRole(k),
  className:'media-section'+(['all','images','audio','scene'].includes(k)?' parent':'')},
  h('span',null,categories[k]),h('small',null,mediaRows(pool,k).length))))
 const center=h('section',{className:'media-center'},
  h('div',{className:'media-filter'},h('strong',null,categories[category]+' · '+files.length),
    btn(list?'网格':'列表',()=>format(!list),false,locked),
    input('搜索文件名或路径',query,v=>{filter(v);count(36)},{type:'search',disabled:locked}),
    select('资源分类',kind,['全部','图片','音频','场景','资源','本地化','Spine','字体','动画','着色器','缺失','重复内容','待核对'],v=>{if(!locked){limit(v);count(36)}})),
  msg&&h('div',{role:'status',className:'media-notice'},msg),
  error&&h('p',{role:'alert'},error),
  data?.blocked&&h('p',{role:'alert'},'资源操作尚未完成，请从原宿主恢复。'),
  h('div',{className:'media-grid'+(list||sound?' is-list':'')},
   ...gallery.map(x=>h(MediaTile,{key:x.path+x.digest,x,ctx,asList:list||sound,selected:x===file,locked,pick:v=>{pick(v);notice('')}}))),
  files.length>max&&btn('显示更多 · 还有 '+(files.length-max)+' 项',()=>count(max+36),false,locked),
  !file&&h('div',{className:'media-empty'},icon(sound?'audio':'image'),h('b',null,busy?'正在扫描…':'没有匹配的素材'),
   hint(query||kind!=='全部'?'可清除搜索或调整筛选条件。':sound?'导入 WAV、MP3 或 OGG 后可在右侧试听。':visual?'可从上方导入 PNG、JPEG 或 WebP。':'按工程路径归类，可切换到全部素材查看。')))
 const detailPane=h('section',{className:'media-detail',ref:panel},
   upload&&h('div',{className:'b2-note media-confirm'},h('h3',null,(retain?'保留完整批次':undo?'恢复':'导入')+'预览 · '+upload.impact.length),
    ...upload.impact.map((x,i)=>h('div',{key:x.file},
     h('strong',null,(retain?'已核对 · ':!x.after?'移除本批新增 · ':x.before?'全局替换 · ':'新增 · ')+x.file),
     upload.urls[i]&&isAudio(x.file)?h(LocalAudio,{controls:true,preload:'none',src:upload.urls[i]}):upload.urls[i]&&h('img',{src:upload.urls[i],alt:upload.payload.files[i].filename}),
     hint((x.before?.slice(0,12)||'无')+' → '+(x.after?.slice(0,12)||'无')+(x.duplicate?' · 发现重复内容':'')),
     hint('设计绑定 '+x.links.length+' · 候选引用 '+x.uses.length),
     ...x.links.map(l=>hint(name(l.itemId)+' · '+l.purpose)),
     ...x.uses.map(u=>hint(u.cue?u.file+' · '+u.volume+'% · '+u.range+(u.stale?' · 已过期':' · 替换后需复核'):u.line?u.file+' · L'+u.line:u.file)))),
    upload.unknown.length>0&&h('details',null,h('summary',null,'未核对 · '+upload.unknown.length),h('pre',null,upload.unknown.join('\n'))),
    upload.binding&&hint(name(upload.binding.before.itemId)+' · '+upload.binding.before.purpose+' · '+(undo?upload.binding.after.path:upload.binding.before.path)+' → '+(undo?upload.binding.before.path:upload.binding.after.path)),
    hint(retain?'所有文件与本批写入摘要一致，仅清除中断标记，保留普通撤销点。':upload.binding?'只改此设计绑定，不改其他使用者、场景或代码。请另行核对运行时引用。':'动态引用需手动核对。绑定、场景和源码保持原样。'),
    !undo&&hint('本机只保留最近一批的撤销副本。'),
    !undo&&replacing&&check('已核对所有使用者及可能失效的引用',approved,approve,{disabled:busy}),
    row(btn('取消',()=>stage(null),false,busy),btn(retain?'确认保留本批':undo?'确认恢复本批':replacing?'确认导入并替换':upload.binding?'确认复制并改绑':'确认复制，不覆盖',commit,true,busy||!undo&&replacing&&!approved))),
   !upload&&(file?h(Fragment,null,
    h('div',{className:'media-caption'},h('h3',null,plain(file.path)),h('span',null,label(file))),
    audio&&visibleDetail&&h(Player,{ctx,file,info:visibleDetail.audioInfo,direct:visibleDetail.audio,call,path:file.path,key:file.path+file.digest,onSaved:reload,locked}),
    visibleDetail?.preview&&h('div',{className:'media-art'},h('img',{src:visibleDetail.preview,alt:file.path})),
    !selectImage&&visibleDetail?.preview&&h('div',{className:'visual-actions'},
     ...buttons.map(([id,title])=>btn(title,()=>openStudio(id),highlight===id,locked,{key:id}))),
    !selectImage&&file.type==='Spine'&&file.digest&&btn('查看图集与骨骼',()=>openStudio('spine'),true,locked),
    !selectImage&&file.missing&&linked.some(x=>x.visual)&&row(btn('角色状态',()=>openStudio('states')),btn('特效配置',()=>openStudio('effect'))),
    framePicker&&hint(frameProblem?'当前路径含不支持的字符。请使用英文、数字、下划线或短横线。':'建议使用透明 PNG。实际写入取决于框架及卡牌生成方式。'),
    visibleDetail&&!visibleDetail.preview&&file.type==='图片'&&hint('当前格式或大小不支持预览。'),
    row(hint([file.width&&file.width+' × '+file.height,sizeOf(file.size)].filter(Boolean).join(' · '))),
    h('code',null,file.path),
    !selectImage&&row(btn('复制 res:// 路径',()=>run(async()=>{await navigator.clipboard.writeText('res://'+file.path);notice('资源路径已复制。')}),false,locked),
      h(WorkButton,{ctx,category:'media',title:'素材规格与用途',disabled:locked,note:'仅包含所选文件的路径、规格、状态和绑定用途，不含素材原件。',
        text:()=>[file.path,label(file),file.width&&file.width+' × '+file.height,sizeOf(file.size),
          file.missing?'文件缺失':file.unknown?'状态未知':'',...links.map(x=>'绑定用途 · '+x.purpose)].filter(Boolean).join('\n')}),
      !selectImage&&supported&&file.path.startsWith(mod+(audio?'/audio/':'/images/'))&&picker(file.path,undefined,audio)),
    ...(visibleDetail?.notes||[]).map((x,i)=>h('p',{key:i},x)),
    selectImage?btn(framePicker?'使用这个卡框':'使用这张图片',()=>selectImage(file.path),true,locked||!!frameProblem||!visibleDetail?.preview):
    h('div',null,
   h('div',{className:'art-relations'},
    h('h3',null,'使用关系 · '+(related.length+links.length+linked.length)),
    ...related.map(x=>btn(x.kind+' · '+x.title+' ↗',()=>ctx.navigate(x.tab,{id:x.id,...(x.file?{file:x.file}:{})}),false,locked,{key:x.tab+x.id,title:x.via})),
    ...links.map(l=>btn('机制 · '+name(l.itemId)+' ↗',()=>ctx.navigate('mechanisms',{id:l.itemId}),false,locked,{key:l.id,title:l.purpose})),
    ...linked.map(x=>x.itemId?btn(x.file.replace(' · '+x.itemId,'')+' · '+name(x.itemId)+' ↗',()=>ctx.navigate('mechanisms',{id:x.itemId}),false,locked):hint(x.file+(x.stale?' · 待复核':''))),
    !related.length&&!links.length&&!linked.length&&hint('未找到已匹配的内容或机制。仍需核对下方引用。')),
   file.digest&&h('details',null,h('summary',null,'内容摘要与相同文件'),h('code',null,file.digest),...data.files.filter(x=>x.digest===file.digest&&x.path!==file.path).map(x=>h('p',{key:x.path},x.path))),
   h('h3',null,'设计绑定 · '+links.length),
   ...links.map(x=>row(btn(name(x.itemId)+' · '+x.purpose,()=>ctx.navigate('mechanisms',{id:x.itemId})),hint(x.digest!==file.digest?'内容已变化或缺失':''),supported&&file.digest&&x.digest===file.digest&&picker(undefined,x.id,isAudio(file.path)),btn('解除',()=>bind(x.itemId,x.purpose,true)))),
   data.items.length?row(select('绑定对象',item,['',...data.items.map(x=>x.id)],choose,i=>i?name(i):'选择对象'),input('用途',purpose,use),btn('绑定预览',()=>bind(item,purpose),false,!file.digest||!item||!purpose.trim())):btn('前往机制管理创建对象',()=>ctx.navigate('mechanisms')),
   preview&&h('div',{className:'b2-note'},name(preview.itemId)+' · '+preview.purpose+'　'+preview.before+' → '+(preview.remove?'解除':preview.path),
    hint('只改设计记录，不会移动或删除文件、修改场景或源码。'),
    row(btn('返回',()=>review(null)),btn('确认',()=>run(async()=>{await call('bind',{...preview,confirm:true});await reload()}),true,busy))),
   h('h3',null,'候选引用 · '+(visibleDetail?.uses.filter(x=>!x.tab&&!x.cue&&!x.visual).length??'…')),
   hint('同时核对本机预设、暂存及工程文件。动态引用需另行核对。'),
   ...(visibleDetail?.uses||[]).filter(x=>!x.tab&&!x.cue&&!x.visual).map(x=>!x.line?hint(x.file):btn(x.file+' · L'+x.line,()=>ctx.navigate('code',{file:x.file,line:x.line,returnTo:standalone?'media':'resourceTab'}),false,false,{key:x.file})),
   visibleDetail?.unreadable.length>0&&h('details',null,h('summary',null,'未核对 · '+visibleDetail.unreadable.length),h('pre',null,visibleDetail.unreadable.join('\n'))))):hint('选择左侧素材查看详情。')),
  selectImage?hint('选择后只会修改草稿。导入新图片请使用侧栏素材资源。'):hint(sound?'WAV、MP3、OGG · 每批最多 16 个，共 12 MiB。':'PNG、JPEG、WebP · 单张 1 MiB，每批最多 16 张，共 4 MiB。'))
 return h(Fragment,null,h('div',{className:'b2-resource media-layout'},top,left,center,detailPane),
  studio==='check'&&h(MediaIntegrity,{ctx,close}),
  studio==='sound'&&h(ctx.Modal,{title:'生成音频播放接口',wide:true,onClose:close},h(SoundOutput,{ctx,close})),
  studio==='spine'&&file&&h(ctx.Modal,{title:'Spine · 图集与骨骼',wide:true,onClose:close},h(SpineStudio,{ctx,file,detail:visibleDetail,files:data.files,close})),
  file&&buttons.some(([key])=>key===studio)&&h(ctx.Modal,{title:buttons.find(([key])=>key===studio)[1]+' · '+plain(file.path),wide:true,onClose:close},
   h(({card:CardStudio,frame:FrameStudio,portrait:PortraitStudio,states:VisualStudio,effect:VisualStudio})[studio],
    {ctx,file,role:studio==='states'?'portrait':'effect',src:visibleDetail?.preview,onSaved:reload,onCopy:copyImage,close,frames,openBrief:()=>showBrief(true)})),
  brief&&h(ArtBrief,{ctx,files:data?.files||[],source:file,category:studio==='portrait'?'portraits':studio==='card'?'cards':category,close:()=>showBrief(false),
   onImport:async entry=>{
    const payload={generated:true,files:[entry]}
    const check=await call('preview',payload)
    return {file:check.impact[0].file,url:'data:image/png;base64,'+entry.content,commit:async()=>{
     await call('import',{...payload,stamp:check.stamp,confirm:true,replace:false})
     if(studio&&file)pick(file.path)
     try{await reload()}catch{warn('图片已导入，请重新扫描素材。')}
    }}
   }}))
}
