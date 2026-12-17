import {inspectGodot} from './godot-media.mjs'
import {isGodot} from './shell/import-model.mjs'
import {parseAtlas} from './spine-read.mjs'
import {jsonSlots} from './shell/mapped-json.mjs'
import {fingerprint} from './entry-transaction.mjs'

function localization(text){
 const result=new Map()
 for(const [key,s] of jsonSlots(text)){
  if(s.type!=='string')continue
  const fields=JSON.parse(s.before).match(/\{[^{}\r\n]+\}|%(?:\d+\$)?[dsf]/g)||[]
  result.set(key,fields.sort().join(' '))
 }
 return result
}
export async function inspectResource(file,paths,refs,reads){
 const notes=[]
 if(!file.digest)return notes
 const suffix=file.path.split('.').at(-1).toLowerCase()
 if(['res','scn','skel','spine-binary'].includes(suffix))return ['二进制内容，无法确认运行时依赖。请在对应编辑器核对。']
 if(suffix==='spine-json')return ['可查看骨骼元数据、动画名及同名图集。']
 if(file.type==='音频')return ['原始音频仅供手动试听，未验证循环点或游戏音频事件。']
 if(isGodot(file.path)){
   try{
    const bytes=await reads.bytes(file.path,512*1024)
    if(fingerprint(bytes)!==file.digest)return ['文件已变化，请重新扫描。']
    const result=inspectGodot(file.path,bytes)
    notes.push('Godot 文本 · '+result.dependencies.length+' 个静态依赖',...result.notes)
    for(const dep of result.dependencies)notes.push((paths.get(dep)?.digest?'已索引 · ':'未核实 · ')+dep)
    return notes
   }catch(e){notes.push('静态导入检查 · '+e.message)}
 }
 if(!['atlas','tres','tscn','gdshader','gdshaderinc','anim'].includes(suffix)&&file.type!=='本地化')return []
 try{
  const text=suffix==='atlas'?(await reads.bytes(file.path,2*1024*1024)).toString('utf8'):(await reads.text(file.path)).text
  if(fingerprint(text)!==file.digest)return ['文件已变化，请重新扫描。']
  if(file.type==='本地化'){
   const slots=localization(text)
   notes.push('字符串键 · '+slots.size)
   const normalize=p=>p.replace(/\/localization\/[^/]+\//i,'/localization/*/')
   for(const other of paths.values()){
    if(other.path===file.path||normalize(other.path)!==normalize(file.path)||!other.digest)continue
    try{
     const {text:raw}=await reads.text(other.path)
     if(fingerprint(raw)!==other.digest)throw Error('已变化，请重新扫描。')
     const compare=localization(raw)
     const diffs=[]
     for(const k of new Set([...compare.keys(),...slots.keys()])){
      if(!slots.has(k))diffs.push('当前缺少 '+k)
      else if(!compare.has(k))diffs.push('对方缺少 '+k)
      else if(slots.get(k)!==compare.get(k))diffs.push('占位符不一致 '+k+' · '+(slots.get(k)||'无')+' / '+(compare.get(k)||'无'))
     }
     notes.push(other.path+' · '+diffs.length+' 项差异',...diffs.slice(0,32))
     if(diffs.length>32)notes.push('只显示前 32 项。')
    }catch(e){notes.push(other.path+' · 未能比较 · '+e.message)}
   }
   return notes
  }
  const isAtlas=suffix==='atlas'
  const known=new Set([...paths.keys(),...refs])
  const pages=isAtlas?parseAtlas(file.path,text):[]
  if(isAtlas){
   notes.push('图集 · '+pages.length+' 页 · '+pages.reduce((n,p)=>n+p.regions.length,0)+' 个区域')
   for(const p of pages)if(!p.path)notes.push('路径或格式不支持 · '+p.name)
  }
  const targets=isAtlas?pages.map(p=>p.path).filter(Boolean):
   [...text.matchAll(/["']res:\/\/([^"'\r\n]+)["']/g)].map(x=>x[1])
  for(const uid of new Set(text.match(/uid:\/\/[\da-z]+/gi)||[]))notes.push('UID · '+uid)
  for(const target of new Set(targets)){
   const detail=paths.get(target)
   const found=known.has(target)&&!detail?.missing&&!detail?.unknown
   notes.push((found?'已索引 · ':isAtlas?'缺少贴图或无法读取 · ':'未核实 · ')+target)
  }
  notes.push(isAtlas?'仅检查图集贴图候选，未验证骨骼版本或播放。':'按文本路径核对，未运行脚本或加载场景。')
 }catch(e){notes.push('未完成检查 · '+e.message)}
 return notes
}
