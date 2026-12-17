import {randomUUID} from 'node:crypto'
import {imageType} from './resource-batch.mjs'
import {revision,stale,withWorkspaceLock} from './review-store.mjs'

function string(s,limit){
 if(typeof s!=='string'||s.length>limit||s.includes('\0'))throw Error('请检查文字长度及格式。')
 return s.trim()
}
function decode(content,max){
 if(typeof content!=='string'||content.length>Math.ceil(max/3)*4)throw Error('图片过大或格式错误。')
 const bytes=Buffer.from(content,'base64'),mime=imageType(bytes)
 if(bytes.length>max||bytes.toString('base64')!==content||!mime)throw Error('仅支持完整 PNG、JPEG 或 WebP 图片。')
 return {bytes,mime}
}
function checkedForm(x){
 if(!Array.isArray(x?.refs)||x.refs.length>4)throw Error('每份提示最多四张参考图。')
 const refs=x.refs.map(r=>{
  const {mime}=decode(r.content,1048576)
  return {title:string(r.title,150),purpose:string(r.purpose,160),content:r.content,mime}
 })
 const title=string(x.title,100)
 if(!title)throw Error('请填写名称。')
 return {title,prompt:string(x.prompt,10000),negative:string(x.negative||'',2000),category:string(x.category,32),refs}
}
function checkedConfig(c={}){
 let base=string(c.base||'',512).replace(/\/+$/,'')
 const model=string(c.model||'',128),size=string(c.size||'auto',32)
 if(base){
  let url
  try{url=new URL(base)}catch{}
  if(!url||!/^https:\/\/[^/]/i.test(base)||url.protocol!=='https:'||url.username||url.password||url.search||url.hash||/[\\?#\s]/.test(base))throw Error('请使用 HTTPS 接口根地址，不带密钥、查询参数或片段。')
  base=url.href.replace(/\/+$/,'')
 }
 if(!['auto','1024x1024','1536x1024','1024x1536'].includes(size))throw Error('图片尺寸无效。')
 return {base,model,size}
}
async function receive(response){
 if(!response.ok)throw Error('生图服务请求失败 · HTTP '+response.status)
 const chunks=[]
 let n=0
 for await(const chunk of response.body){
  n+=chunk.length
  if(n>18*1048576)throw Error('接口返回数据过大。')
  chunks.push(chunk)
 }
 let result
 try{result=JSON.parse(Buffer.concat(chunks).toString('utf8'))}catch{throw Error('需要 JSON 格式的图片结果。')}
 const content=result?.data?.[0]?.b64_json
 if(!content)throw Error('服务未返回 data[0].b64_json，未访问任何外部图片链接。')
 const {mime}=decode(content,12*1048576)
 return {mime,content}
}
function request(plan,signal){
 const {form,config,secret,prompt,send}=plan
 const headers={Authorization:'Bearer '+secret}
 const params={model:config.model,prompt,n:1,...(config.size==='auto'?{}:{size:config.size})}
 let body
 if(send){
  body=new FormData()
  for(const [k,v] of Object.entries(params))body.set(k,String(v))
  form.refs.forEach((r,i)=>body.append('image[]',new Blob([Buffer.from(r.content,'base64')],{type:'image/'+r.mime}),'ref-'+(i+1)+'.'+r.mime))
 }else{
  headers['Content-Type']='application/json'
  body=JSON.stringify(params)
 }
 return {method:'POST',headers,body,signal,redirect:'error'}
}
// Plans stay in this host process. A one-use token identifies immutable,
// explicitly previewed material. No background sends on retries or panel load.
export function createArtBrief(sendRequest=fetch){
 const plans=new Map(),jobs=new Map()
 const prune=()=>{
  for(const map of [plans,jobs])for(const [k,v] of map)if(v.expires<Date.now()){v.controller?.abort();map.delete(k)}
 }
 return async function artBrief({root,modId,args,local,guard}){
  prune()
  await guard()
  const identity=JSON.stringify([root,modId]),key='art-brief:'+modId
  const load=async()=>{
   const raw=await local.projectOps.get(root,key)??{root,modId,notes:[],config:checkedConfig()}
   if(raw.root!==root||raw.modId!==modId||!Array.isArray(raw.notes))stale()
   return {notes:raw.notes,config:raw.config,revision:revision(root,raw)}
  }
  const {action}=args
  if(action==='b2-art-read')return load()
  if(action==='b2-art-save')return withWorkspaceLock(root,async()=>{
   const state=await load()
   if(args.revision!==state.revision)stale('另一窗口已修改提示库，请先保留输入。')
   const prior=state.notes.find(n=>n.id===args.id)
   if(args.id&&!prior)stale()
   const notes=state.notes.filter(n=>n!==prior)
   if(args.remove===true){
    if(!prior||args.confirm!==true)stale()
   }else{
    const form=checkedForm(args.form)
    if(notes.some(n=>n.title===form.title))throw Error('已有同名提示，请换名或打开原记录。')
    notes.unshift({...form,id:prior?.id||randomUUID(),at:new Date().toISOString()})
   }
   const config=args.remove?state.config:checkedConfig(args.config)
   if(notes.length>40||Buffer.byteLength(JSON.stringify(notes))>24*1048576)throw Error('本机提示库超过 40 份或 24 MiB，请减少参考图。')
   await guard()
   await local.projectOps.save(root,key,{root,modId,notes,config})
   return load()
  })
  if(action==='b2-art-plan'){
   const form=checkedForm(args.form),config=checkedConfig(args.config)
   if(!config.base||!config.model||!form.prompt)throw Error('请填写接口地址、模型和提示词。')
   const send=args.useRefs===true
   if(!send)form.refs=[]
   if(send&&!form.refs.length)throw Error('请先添加参考图。')
   const prompt=[form.prompt,form.negative&&'避免出现：'+form.negative,send&&form.refs.map((r,i)=>r.purpose?'参考图 '+(i+1)+' · '+r.purpose:'').filter(Boolean).join('\n')].filter(Boolean).join('\n')
   const url=config.base+(send?'/images/edits':'/images/generations')
   const token=randomUUID()
   for(const [k,p] of plans)if(p.identity===identity)plans.delete(k)
   plans.set(token,{identity,form,config,prompt,url,send,expires:Date.now()+120000})
   setTimeout(()=>plans.delete(token),120000).unref?.()
   return {token,url,model:config.model,size:config.size,prompt,sent:send?form.refs.length:0}
  }
  if(action==='b2-art-discard'){
   if(plans.get(args.token)?.identity===identity)plans.delete(args.token)
   return {discarded:true}
  }
  if(action==='b2-art-start'){
   const plan=plans.get(args.token)
   if(args.confirm!==true||plan?.identity!==identity)stale('发送预览已过期，请重新核对。')
   plans.delete(args.token)
   const secret=string(args.secret||'',1024)
   if(!secret||!/^[!-~]+$/.test(secret))throw Error('请核对本次密钥。')
   if([...jobs.values()].some(j=>j.identity===identity&&j.status==='running'))throw Error('此工程有生图请求正在运行。')
   for(const [k,v] of jobs)if(v.identity===identity&&v.status!=='running')jobs.delete(k)
   const controller=new AbortController(),id=randomUUID()
   const job={identity,controller,status:'running',expires:Date.now()+600000}
   jobs.set(id,job)
   setTimeout(()=>jobs.delete(id),600000).unref?.()
   const timer=setTimeout(()=>{controller.abort();if(job.status==='running')Object.assign(job,{status:'failed',error:'请求超时，服务端可能已计费。'})},180000)
   const fail=message=>{if(job.status==='running')Object.assign(job,{status:'failed',error:message})}
   try{
    Promise.resolve(sendRequest(plan.url,request({...plan,secret},controller.signal))).then(async response=>{
     try{
      const image=await receive(response)
      if(job.status==='running'&&!controller.signal.aborted)Object.assign(job,{status:'done',...image})
      else fail('请求已结束，请检查服务状态。')
     }catch(e){fail(/^(生图服务请求失败|接口返回数据过大|需要 JSON|服务未返回|图片过大|仅支持完整)/.test(e.message)?e.message:'无法读取图片结果。')}
    },()=>fail(controller.signal.aborted?'请求超时，服务端可能已计费。':'连接失败，未自动重试。')).finally(()=>clearTimeout(timer))
   }catch{clearTimeout(timer);fail('无法发起请求。')}
   return {id}
  }
  const job=jobs.get(args.id)
  if(job?.identity!==identity)stale('当前工程没有此生图任务。')
  if(action==='b2-art-cancel'){job.status='cancelled';job.controller.abort();jobs.delete(args.id);return {status:'cancelled'}}
  if(action!=='b2-art-poll')throw Error('未知的提示库操作。')
  return {status:job.status,error:job.error,content:job.content,mime:job.mime}
 }
}
