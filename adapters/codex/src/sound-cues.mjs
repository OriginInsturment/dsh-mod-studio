import {createHash} from 'node:crypto'
import {readableProjectPart} from '../../../design.js'
import {readRecord,writeRecord} from './project-data.mjs'
import {revision,stale,withWorkspaceLock} from './review-store.mjs'
import {audioType} from './resource-audio.mjs'

const key=c=>JSON.stringify([c.kind,c.itemId,c.target.normalize('NFC').toLowerCase()])
const validText=s=>typeof s==='string'&&!/[\x00-\x1f\x7f]/.test(s)&&s===s.trim()
const validTime=s=>Number.isFinite(s)&&s>=0&&s<=86400
function checked(c){
 if(!['music','sfx'].includes(c?.kind)||!validText(c.target)||!c.target||c.target.length>80||
    !validText(c.itemId)||c.itemId.length>256)throw Error('请选择用途并填写场景或技能触发时机，限 80 字。')
 if(typeof c.path!=='string'||c.path.length>1024||!c.path.split('/').every(readableProjectPart)||
    !/\.(wav|ogg|mp3)$/i.test(c.path)||typeof c.digest!=='string'||!/^[a-f0-9]{64}$/.test(c.digest))
  throw Error('请重新选择工程中的音频文件。')
 if(!Number.isInteger(c.volume)||c.volume<0||c.volume>100)throw Error('音量应为 0 至 100 的整数。')
 if(typeof c.loop!=='boolean'||!validTime(c.start)||c.end!==null&&(!validTime(c.end)||c.end<=c.start)||
    !c.loop&&(c.start!==0||c.end!==null))throw Error('循环起点不能小于 0，终点须晚于起点。')
 const {kind,itemId,target,path,digest,volume,loop,start,end}=c
 return {kind,itemId,target,path,digest,volume,loop,start,end}
}
export async function readCues(root,modId){
 const raw=await readRecord(root,'design','sound-cues',{version:1,modId,cues:[]})
 if(raw?.version!==1||raw.modId!==modId||!Array.isArray(raw.cues)||
    new Set(raw.cues.map(c=>key(checked(c)))).size!==raw.cues.length)throw Error('音频绑定记录与工程不匹配或存在重复，未覆盖。')
 return raw
}
export async function soundCueRefs(root,modId){
 const {cues}=await readCues(root,modId)
 return cues.map(c=>({path:c.path,version:revision(root,c),digest:c.digest,volume:c.volume,range:c.loop?c.start+'–'+(c.end??'末尾')+' 秒循环':'单次',itemId:c.itemId,file:(c.kind==='music'?'场景音乐':'技能音效')+' · '+c.target+(c.itemId?' · '+c.itemId:'')}))
}

export async function soundCues({root,modId,reads,args,guard}){
 const load=async()=>{
  const raw=await readCues(root,modId)
  const lib=await readRecord(root,'design','mechanism-library')
  const items=lib?.modId===modId?lib.library.items.map(({id,name,kind})=>({id,name,kind,kindName:lib.library.types?.find(t=>t.id===kind)?.name||kind})):[]
  const result={items,cues:raw.cues,revision:revision(root,[raw,items])}
  return {raw,result}
 }
 if(args.action==='b2-cues-list')return (await load()).result
 if(args.action!=='b2-cues-save')throw Error('未知音频操作。')
 async function plan(){
  if(await readRecord(root,'records','resource-pending'))stale('请先恢复未完成的素材操作。')
  const {raw,result}=await load()
  if(args.revision!==result.revision)stale()
  const cue=checked(args.cue)
  const index=raw.cues.findIndex(c=>key(c)===key(cue))
  const before=raw.cues[index]??null,after=args.remove===true?null:cue
  if(!after){
   if(!before||revision(root,checked(before))!==revision(root,cue))stale('原音频绑定已变化。')
  }else{
   if(cue.itemId&&!result.items.some(item=>item.id===cue.itemId))stale('关联对象失效，请重新选择。')
   const bytes=await reads.bytes(cue.path,16*1024*1024)
   const meta={},format=audioType(bytes,meta)
   if(!format||format!==cue.path.split('.').at(-1).toLowerCase()||
      createHash('sha256').update(bytes).digest('hex')!==cue.digest)stale('音频已变化或格式不受支持，请重新扫描。')
   if(cue.loop){
    const length=meta.duration
    if(!Number.isFinite(length)||cue.start>=length||cue.end!==null&&cue.end>length)throw Error('循环范围超出音频时长。')
   }
  }
  const stamp=revision(root,[result.revision,before,after])
  if(args.confirm!==true)return {before,after,stamp}
  if(args.stamp!==stamp)stale('音频绑定已变化，请重新预览。')
  if(index!==-1)raw.cues.splice(index,1)
  if(after)raw.cues.unshift(after)
  await guard()
  await writeRecord(root,'design','sound-cues',raw)
  return {saved:true,items:result.items,cues:raw.cues,revision:revision(root,[raw,result.items])}
 }
 return args.confirm===true?withWorkspaceLock(root,plan):plan()
}
