import {useState,useEffect,useRef} from 'react'
import {h,row,btn,select,input,hint,check} from './design-ui.mjs'
import {pictureKinds,categories,isPicture} from './media-model.mjs'
import {WorkButton,promptText} from './work-button.mjs'

const empty=(category,title='')=>({category:pictureKinds.includes(category)?category:'cards',title,prompt:'',negative:'',refs:[]})
const url=r=>'data:image/'+r.mime+';base64,'+r.content
const initial={base:'',model:'',size:'auto'}
const templates={
 cards:'卡牌插画，横向构图。主体位于画面中央，保留顶部标题和下方卡框的安全区域。',
 frames:'卡牌外框，竖向构图。中间插画区透明，边缘细节与标题、费用和说明区分开。',
 portraits:'角色全身立绘，4∶5 竖构图，透明背景。保持头部和武器完整。',
 effects:'战斗特效序列图，等宽分帧，中心锚点一致，透明背景。'
}
async function encode(file,max){
 if(!file||file.size>16*1048576||!['image/png','image/jpeg','image/webp'].includes(file.type))throw Error('仅限 16 MiB 以内的 PNG、JPEG、WebP。')
 const bitmap=await createImageBitmap(file).catch(()=>null)
 if(!bitmap)throw Error('无法解码图片。')
 try{
  if(bitmap.width*bitmap.height>33554432)throw Error('图片像素过多，请先缩小原图。')
  const c=document.createElement('canvas'),g=c.getContext('2d')
  for(let n=0;n<8;n++){
   const scale=Math.min(1,max/Math.max(bitmap.width,bitmap.height))*Math.pow(.8,n)
   c.width=Math.max(1,Math.round(bitmap.width*scale));c.height=Math.max(1,Math.round(bitmap.height*scale))
   g.drawImage(bitmap,0,0,c.width,c.height)
   const content=c.toDataURL('image/png').split(',')[1]
   if(atob(content).length<=1048576)return {content,mime:'png',width:c.width,height:c.height}
  }
  throw Error('图片仍超过 1 MiB。')
 }finally{bitmap.close()}
}
const fromData=async src=>{
 const [header,body]=src.split(',')
 const type=/^data:(image\/(?:png|jpeg|webp));base64$/.exec(header)?.[1]
 if(!type||!body)throw Error('无法读取图片。')
 return encode(new Blob([Uint8Array.from(atob(body),c=>c.charCodeAt(0))],{type}),1536)
}
export function ArtBrief({ctx,close,source,files,category,onImport}){
 const root=ctx.state.root
 const [data,load]=useState(),[form,edit]=useState(()=>empty(category,source&&isPicture(source.path)?source.path.split('/').at(-1):'')),[id,setId]=useState('')
 const [config,configure]=useState(initial),[secret,key]=useState(''),[useRefs,send]=useState(false)
 const [plan,checkPlan]=useState(),[job,track]=useState(''),[output,result]=useState(),[busy,lock]=useState(false)
 const [error,warn]=useState(''),[msg,say]=useState(''),[dirty,mark]=useState(false),[decision,ask]=useState()
 const [pick,setPick]=useState(isPicture(source?.path||'')?source.path:''),[name,rename]=useState('generated.png')
 const [pending,preview]=useState()
 const live=useRef(true)
 const call=(op,args={})=>ctx.api('b2-art-'+op,{projectRoot:root,...args})
 const run=async fn=>{
  if(busy||ctx.isCurrentProject?.()===false)return
  lock(true);warn('');say('')
  try{await fn()}catch(e){warn(e.message)}finally{lock(false)}
 }
 useEffect(()=>{
  live.current=true
  run(async()=>{const d=await call('read');if(live.current){load(d);configure(d.config)}})
  return ()=>{live.current=false}
 },[root])
 useEffect(()=>{
  if(!job)return
  let active=true,timer
  async function poll(){
   try{
    const d=await call('poll',{id:job})
    if(!active)return
    if(d.status==='running'){timer=setTimeout(poll,1800);return}
    track('')
    if(d.status!=='done')throw Error(d.error||'生成已取消。')
    result(d);say('已收到图片。可以下载原件或预览导入副本。')
   }catch(e){if(active){warn(e.message);track('')}}
  }
  timer=setTimeout(poll,500)
  return ()=>{active=false;clearTimeout(timer)}
 },[job])
 const patch=values=>{if(values.refs)send(false);edit({...form,...values});mark(true);checkPlan(null);ask(null)}
 function switchTo(next){
  if(next==='close')return close()
  const note=data.notes.find(n=>n.id===next)
  edit(note||empty(category));setId(note?.id||'');mark(false);configure(data.config)
  ask(null);warn('');say('');checkPlan(null);key('');send(false);result(null)
 }
 function leave(next){
  if(job||busy)return
  if(pending){preview(null);return}
  if(plan){cancelPlan();return}
  if(next==='remove'||dirty||output)ask(next)
  else switchTo(next)
 }
 async function save(remove=false){
  const d=await call('save',{revision:data.revision,id,form,config,remove,confirm:remove})
  load(d);mark(false);ask(null);checkPlan(null)
  if(remove){edit(empty(category));setId('');configure(d.config);key('');send(false)}
  else{setId(d.notes[0].id);edit(d.notes[0]);configure(d.config)}
  say(remove?'已移除本机记录。':'已保存到本机当前工程。')
 }
 async function add(sources){
  if(sources.length+form.refs.length>4)throw Error('最多放入 4 张参考图。')
  const refs=[...form.refs]
  for(const src of sources){
   const data=await encode(src,1536)
   refs.push({...data,title:src.name.slice(0,145),purpose:''})
  }
  patch({refs})
 }
 const update=(i,p)=>patch({refs:form.refs.map((v,n)=>n===i?{...v,...p}:v)})
 const desired=files.filter(x=>isPicture(x.path)&&!!x.digest&&x.size<=1048576)
 const field=(title,control)=>h('label',{className:'ab-field'},h('span',null,title),control)
 const searchRef=async()=>{
  const current=desired.find(x=>x.path===pick)
  if(!current)throw Error('请选择工程内可用的图片。')
  const list=await ctx.api('b2-resource-list',{projectRoot:root})
  if(!list.files.some(x=>x.path===pick&&x.digest===current.digest))throw Error('工程图片已变化，请先重新扫描。')
  const detail=await ctx.api('b2-resource-detail',{projectRoot:root,revision:list.revision,path:pick})
  if(!detail.preview)throw Error('无法预览当前图片。')
  const encoded=await fromData(detail.preview)
  patch({refs:[...form.refs,{...encoded,title:pick.split('/').at(-1).slice(0,145),purpose:''}]})
 }
 const setup=(k,v)=>{configure({...config,[k]:v});mark(true);checkPlan(null);if(k==='base')key('')}
 const cancelPlan=()=>{
  const token=plan.token
  checkPlan(null);key('');send(false)
  call('discard',{token}).catch(()=>{})
 }
 const stop=()=>run(async()=>{await call('cancel',{id:job});track('');say('已停止等待。第三方可能已经接收并计费。')})
 const submit=async()=>{
  const token=plan.token;checkPlan(null);key('');send(false)
  const next=await call('start',{token,secret,confirm:true})
  track(next.id);checkPlan(null);key('');result(null)
 }
 const confirm=decision!=null
 return h(ctx.Modal,{title:'提示词与参考图',wide:true,onClose:()=>leave('close')},
  h('div',{className:'art-brief',onPaste:e=>{
   const images=Array.from(e.clipboardData?.files||[]).filter(f=>f.type.startsWith('image/'))
   if(images.length&&!busy&&!job&&!plan&&!confirm&&!pending){e.preventDefault();run(()=>add(images))}
  }},
   !data&&!error&&hint('正在读取本机提示库…'),
   data&&!plan&&!job&&!pending&&h('fieldset',{disabled:busy||confirm},
    h('div',{className:'ab-tools'},
     select('本机提示库',id,['',...data.notes.map(x=>x.id)],k=>leave(k),k=>data.notes.find(x=>x.id===k)?.title||'新提示'),
     btn('新建',()=>leave('')),btn('保存到本机',()=>run(()=>save()),true),id&&btn('删除',()=>leave('remove'))),
    h('div',{className:'ab-columns'},
     h('section',null,
      row(input('提示名称',form.title,v=>patch({title:v}),{maxLength:100}),select('素材用途',form.category,pictureKinds,v=>patch({category:v}),k=>categories[k])),
      field('正向提示词',input('描述主体、构图、风格和色彩',form.prompt,v=>patch({prompt:v}),{rows:6,maxLength:10000})),
      field('避免出现（选填）',input('例如文字、水印、遮挡主体',form.negative,v=>patch({negative:v}),{rows:2,maxLength:2000})),
      row(templates[form.category]&&btn('追加构图建议',()=>patch({prompt:[form.prompt,templates[form.category]].filter(Boolean).join('\n')})),
       h(WorkButton,{ctx,category:'media',title:'美术提示词建议',label:'分配提示词…',disabled:dirty||!form.prompt.trim()||busy||confirm,
         note:dirty?'请先保存到本机。':'仅发送当前提示文字与参考图用途，不含图片、服务配置或密钥。',text:()=>promptText(form)}),
       btn('复制提示词',()=>run(async()=>{await navigator.clipboard.writeText([form.prompt,form.negative&&'避免出现：'+form.negative,...form.refs.map((x,i)=>x.purpose?'参考图 '+(i+1)+' · '+x.purpose:'')].filter(Boolean).join('\n'));say('提示词已复制。')}),false,!form.prompt.trim()))),
     h('section',null,
      row(h('strong',null,'示意图 / 参考图 · '+form.refs.length+' / 4'),h('label',{className:'ab-add',tabIndex:0,onKeyDown:e=>{if(['Enter',' '].includes(e.key)){e.preventDefault();e.currentTarget.querySelector('input').click()}}},'从本机添加',h('input',{type:'file','aria-label':'上传参考图',hidden:true,multiple:true,accept:'image/png,image/jpeg,image/webp',disabled:form.refs.length>=4,onChange:e=>{const v=Array.from(e.target.files);e.target.value='';if(v.length)run(()=>add(v))}}))),
      row(select('工程参考图',pick,['',...desired.map(x=>x.path)],setPick,v=>v||'选择工程图片'),btn('加入',()=>run(searchRef),false,!pick||form.refs.length>=4)),
      !form.refs.length&&h('div',{className:'ab-empty'},'可以粘贴图片，也可选择工程素材。',hint('只保存预览副本。单张最长边 1536 像素、最大 1 MiB。')),
      ...form.refs.map((v,i)=>h('div',{className:'ab-ref',key:i},
       h('img',{src:url(v),alt:v.title}),h('div',null,h('small',null,v.title),input('参考用途 '+(i+1),v.purpose,purpose=>update(i,{purpose}),{placeholder:'构图、姿态、光影…',maxLength:160})),
       btn('移除',()=>patch({refs:form.refs.filter((_,n)=>i!==n)})))))),
    h('details',{className:'ab-api'},h('summary',null,'第三方生图 API · 可选'),
     hint('使用兼容 Images 的 HTTPS 服务。填写包含版本的根地址，要求返回 data[0].b64_json。接口通过所选宿主发出，密钥仅用于本次请求，不写入提示库。'),
     field('接口根地址',input('https://服务地址/v1',config.base,v=>setup('base',v),{autoComplete:'off'})),
     row(input('模型名称',config.model,v=>setup('model',v)),select('生成尺寸',config.size,['auto','1024x1024','1536x1024','1024x1536'],v=>setup('size',v)),input('本次 API 密钥',secret,key,{type:'password',autoComplete:'off'})),
     row(check('本次发送全部参考图',useRefs,send),btn('核对发送内容',()=>run(async()=>{if(!secret.trim())throw Error('请填写本次 API 密钥。');checkPlan(await call('plan',{form,config,useRefs}))}),true,!!output))),
    hint('提示库按工程和宿主分别保存在本机。不会把参考图加入 Mod，也不会自动发送。')),
   confirm&&h('div',{className:'ab-question'},decision==='remove'?'删除本机这份提示及参考副本？':'离开会放弃未保存的输入或结果。',
    row(btn('返回编辑',()=>ask(null)),btn(decision==='remove'?'确认删除':'确认放弃',()=>decision==='remove'?run(()=>save(true)):switchTo(decision),true))),
   plan&&h('div',{className:'ab-question'},h('strong',null,'即将发送给第三方，服务可能计费'),
    h('code',{dir:'ltr',style:{unicodeBidi:'isolate'}},plan.url),hint('模型 '+plan.model+' · '+plan.size+' · 参考图 '+plan.sent+' 张'),h('pre',null,plan.prompt),
    plan.sent>0&&row(...form.refs.map(r=>h('img',{src:url(r),alt:r.title}))),
    row(btn('取消发送',cancelPlan,false,busy),btn('确认发送一次',()=>run(submit),true,busy))),
   job&&row(hint('等待第三方返回图片…'),btn('停止等待',stop,false,busy)),
   pending&&h('div',{className:'ab-question media-confirm'},
    h('strong',null,'导入预览 · 新增 '+pending.file),
    h('img',{className:'ab-result',src:pending.url,alt:'即将写入的 PNG 副本'}),
    hint('只导入这张 PNG，保留原有绑定。本机只保留最近一批的撤销副本。'),
    row(btn('取消',()=>preview(null),false,busy),btn('确认复制，不覆盖',()=>run(async()=>{
     await pending.commit()
     preview(null);say('已导入 '+pending.file+'。'+(dirty?'提示或设置尚未保存。':''))
    }),true,busy))),
   output&&!confirm&&!pending&&h('div',{className:'ab-question'},h('img',{src:url(output),alt:'生成结果',className:'ab-result'}),
    row(h('a',{href:url(output),download:'result.'+output.mime},'下载原图'),input('导入文件名',name,rename),
     btn('预览导入副本',()=>run(async()=>{
      const image=await fromData(url(output))
      if(!/\.png$/i.test(name))throw Error('请填写 PNG 文件名。')
      preview(await onImport({filename:name,category:form.category,content:image.content}))
     }),true,busy),btn('清除结果',()=>result(null),false,busy)),
     hint('导入时转换为 PNG 并按素材上限缩小。原始结果请先下载。')),
   error&&h('p',{role:'alert'},error),msg&&h('p',{role:'status'},msg),
   !job&&!plan&&!confirm&&!pending&&row(btn('关闭',()=>leave('close'),false,busy))))
}
