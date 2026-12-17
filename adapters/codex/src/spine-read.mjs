import path from 'node:path'
import {readableProjectPart} from '../../../design.js'
import {fingerprint} from './entry-transaction.mjs'
import {imageType} from './resource-batch.mjs'
import {stale} from './review-store.mjs'

const sizeLimit=16*1024*1024, chunkSize=384*1024
const valid=p=>typeof p==='string'&&p.split('/').every(readableProjectPart)
const clean=bytes=>new TextDecoder('utf-8',{fatal:true}).decode(bytes)
const tuple=(s,n)=>{
 const values=s?.split(',').map(v=>v.trim())
 return values?.length===n&&values.every(v=>/^\d{1,6}$/.test(v))?values.map(Number):null
}
function region({name,fields}){
 const xy=tuple(fields.xy,2),size=tuple(fields.size,2)
 const bounds=tuple(fields.bounds,4)||(xy&&size?[...xy,...size]:null)
 const angle=({true:90,false:0,0:0,90:90,180:180,270:270})[fields.rotate??'false']
 if(!bounds||!bounds[2]||!bounds[3]||!Number.isInteger(angle))return {name}
 const [x,y,w,h]=bounds
 return {name,x,y,width:angle%180?h:w,height:angle%180?w:h,angle}
}
// Blank lines separate pages. A region may itself be named like a PNG file.
export function parseAtlas(file,text){
 const pages=[]
 let page,item,count=0
 for(const raw of text.split(/\r\n?|\n/)){
  const line=raw.trim()
  if(!line){page=item=null;continue}
  const colon=line.indexOf(':')
  if(!page){
   if(pages.length>=64||line.length>512)throw Error('图集超过 64 页或贴图路径过长。')
   const target=valid(line)&&/\.(png|jpe?g|webp)$/i.test(line)?path.posix.join(path.posix.dirname(file),line):null
   item=page={name:line,path:target,regions:[],fields:Object.create(null)}
   pages.push(page)
  }else if(colon>0){
   const key=line.slice(0,colon).trim()
   if(['size','rotate','xy','bounds'].includes(key))item.fields[key]=line.slice(colon+1).trim()
  }else{
   if(++count>2048||line.length>160)throw Error('图集超过 2048 个区域或区域名过长。')
   item={name:line,fields:Object.create(null)}
   page.regions.push(item)
  }
 }
 if(!pages.length)throw Error('未找到图集页。')
 return pages.map(({name,path,regions,fields})=>({name,path,size:tuple(fields.size,2),regions:regions.map(region)}))
}
async function skeletonInfo(file,bytes,reads){
 const stem=file.slice(0,file.lastIndexOf('.'))
 const candidates=[file,stem+'.spine-json',stem+'.json',stem+'.skel',stem+'.spine-binary']
 const notes=[]
 for(const p of new Set(candidates)){
  if(!valid(p)||/\.atlas$/i.test(p))continue
  let data
  try{data=p===file?bytes:await reads.bytes(p,sizeLimit)}
  catch(e){if(e.code!=='ENOENT')notes.push(p+' 无法读取或超过 16 MiB。');continue}
  if(/\.(skel|spine-binary)$/i.test(p)){
   notes.push(p+' 为二进制骨骼，未解析动画。')
   continue
  }
  try{
   const obj=JSON.parse(clean(data))
   if(!Array.isArray(obj?.bones)||!obj.bones.length||!obj.bones.every(b=>typeof b?.name==='string'))throw Error()
   const a=obj.animations??{}
   if(typeof a!=='object'||Array.isArray(a))throw Error()
   const names=Object.keys(a)
   const v=obj.skeleton?.spine
   return {notes,skeleton:{path:p,bones:obj.bones.length,slots:Array.isArray(obj.slots)?obj.slots.length:null,
    version:typeof v==='string'?v.slice(0,64):null,total:names.length,names:names.slice(0,512).map(n=>n.slice(0,160))}}
  }catch{notes.push(p+' 未识别为 Spine 骨骼 JSON。')}
 }
 return {notes:notes.length?notes:['未找到可读取的同名骨骼。']}
}
export async function spineRead({args,reads,guard}){
 const {path:file,digest,page,offset,pageDigest,atlasDigest}=args
 if(!valid(file)||!/\.(atlas|skel|spine-json|spine-binary)$/i.test(file))throw Error('请选择工程内的 Spine 文件。')
 const data=await reads.bytes(file,sizeLimit)
 if(fingerprint(data)!==digest)stale()
 const atlas=/\.atlas$/i.test(file)?file:file.slice(0,file.lastIndexOf('.'))+'.atlas'
 let bytes,pages=[],message=''
 try{
  if(!valid(atlas))throw Error()
  bytes=file===atlas?data:await reads.bytes(atlas,2*1024*1024)
  if(bytes.length>2*1024*1024)throw Error()
  pages=parseAtlas(atlas,clean(bytes))
 }catch(e){message=e.code==='ENOENT'?'未找到同名图集。':/^图集|^未找到图集/.test(e.message)?e.message:'图集不可读、超过 2 MiB 或编码无效。'}
 const hash=bytes&&fingerprint(bytes)
 if(page!==undefined){
  if(!Number.isInteger(page)||!pages[page]?.path||!Number.isSafeInteger(offset)||offset<0||offset%chunkSize||offset>=sizeLimit)throw Error('图集页或分段位置无效。')
  if(atlasDigest!==hash)stale()
  const p=pages[page].path
  const image=await reads.bytes(p,sizeLimit)
  if(fingerprint(image)!==pageDigest||offset>=image.length)stale()
  const type=imageType(image)
  if(!type||type!==path.extname(p).slice(1).toLowerCase().replace(/^jpg$/,'jpeg'))throw Error('贴图损坏或格式与扩展名不符。')
  await guard()
  const next=Math.min(offset+chunkSize,image.length)
  return {content:image.toString('base64',offset,next),next,mime:'image/'+type,done:next===image.length}
 }
 const info=await skeletonInfo(file,data,reads)
 await guard()
 return {atlas,atlasDigest:hash,pages,message,...info}
}
