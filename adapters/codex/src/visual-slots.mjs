import {createHash} from 'node:crypto'
import {readableProjectPart} from '../../../design.js'
import {readRecord,writeRecord} from './project-data.mjs'
import {revision,stale,withWorkspaceLock} from './review-store.mjs'
import {imageType} from './resource-batch.mjs'

const key=v=>JSON.stringify([v.role,v.subject,v.event.normalize('NFC').toLowerCase()])
const integer=(n,max)=>Number.isInteger(n)&&n>0&&n<=max
const text=(s,max)=>typeof s==='string'&&s.trim()===s&&s.length<=max&&!/[\x00-\x1f\x7f]/.test(s)
function validate(slot){
 const {role,subject,event,path,digest,frames,columns,fps,scale,anchor,repeat}=slot||{}
 if(!['portrait','effect'].includes(role)||!text(subject,256)||!text(event,80)||!event||role==='portrait'&&!subject||
    !text(path,512)||!path.split('/').every(readableProjectPart)||!/\.(png|jpe?g|webp)$/i.test(path)||!/^[a-f0-9]{64}$/.test(digest))
  throw Error('请核对对象、状态及工程图片路径。')
 const base={role,subject,event,path,digest}
 if(role==='portrait')return base
 if(!integer(frames,128)||!integer(columns,frames)||!integer(fps,60)||!integer(repeat,10)||!Number.isFinite(scale)||scale<.25||scale>3||
    !['施放者','目标','全屏'].includes(anchor))throw Error('特效帧数、列数、帧率、循环次数、缩放或位置无效。')
 return {...base,frames,columns,fps,scale,anchor,repeat}
}
async function read(root,modId){
 const raw=await readRecord(root,'design','visual-slots',{version:1,modId,slots:[]})
 if(raw?.version!==1||raw.modId!==modId||!Array.isArray(raw.slots)||new Set(raw.slots.map(s=>key(validate(s)))).size!==raw.slots.length)
  throw Error('立绘和特效绑定不兼容，请先核对原记录。')
 return raw
}
export async function visualRefs(root,modId){
 return (await read(root,modId)).slots.map(s=>({path:s.path,file:(s.role==='portrait'?'角色立绘 · '+s.subject:'战斗特效')+' · '+s.event,
  itemId:s.role==='effect'?s.subject:'',digest:s.digest,version:revision(root,s)}))
}
export async function visualSlots({root,modId,current,reads,guard,args,local}){
 async function load(){
  const raw=await read(root,modId)
  const lib=await readRecord(root,'design','mechanism-library')
  const items=lib?.modId===modId?lib.library.items.map(({id,name,kind})=>({id,name,kind,kindName:lib.library.types?.find(t=>t.id===kind)?.name||kind})):[]
  const d=await local.review.drafts(root)??current.drafts??{}
  const heroes=[]
  for(const hero of [d.character,...d.characters||[],...current.project.characters||[]]){
   if(!hero?.className||heroes.some(h=>h.id===hero.className))continue
   heroes.push({id:hero.className,name:hero.title||hero.className})
  }
  return {items,heroes,slots:raw.slots,revision:revision(root,[raw,heroes,items])}
 }
 if(args.action==='b2-visual-list')return load()
 if(args.action!=='b2-visual-save')throw Error('无效的视觉资源操作。')
 async function run(){
  await guard()
  if(await readRecord(root,'records','resource-pending'))stale('请先处理上次中断的素材操作。')
  const state=await load()
  if(args.revision!==state.revision)stale()
  const slot=validate(args.slot),id=key(slot)
  const before=state.slots.find(x=>key(x)===id)||null,after=args.remove===true?null:slot
  if(!after){
   if(!before||revision(root,validate(before))!==revision(root,slot))stale()
  }else{
   const options=slot.role==='portrait'?state.heroes:state.items
   if(slot.subject&&!options.some(x=>x.id===slot.subject))stale('所选对象已变更。')
   const bytes=await reads.bytes(slot.path,1048576)
   const format=imageType(bytes)
   if(!format||format!==slot.path.split('.').at(-1).toLowerCase().replace(/^jpg$/,'jpeg')||createHash('sha256').update(bytes).digest('hex')!==slot.digest)stale('图片已变更，请重新扫描。')
   if(slot.frames>1){
    const rows=Math.ceil(slot.frames/slot.columns)
    if(format!=='png'||bytes.readUInt32BE(16)%slot.columns||bytes.readUInt32BE(20)%rows)throw Error('多帧特效请使用宽高可整除网格的 PNG。')
   }
  }
  const stamp=revision(root,[state.revision,before,after])
  if(args.confirm!==true)return {before,after,stamp}
  if(args.stamp!==stamp)stale()
  const slots=state.slots.filter(x=>key(x)!==id)
  if(after)slots.unshift(after)
  await guard()
  if((await load()).revision!==state.revision)stale()
  await writeRecord(root,'design','visual-slots',{version:1,modId,slots})
  return {...await load(),saved:true}
 }
 return args.confirm===true?withWorkspaceLock(root,run):run()
}
