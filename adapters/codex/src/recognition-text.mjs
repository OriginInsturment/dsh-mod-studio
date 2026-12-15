import {randomUUID} from 'node:crypto'
import {lstat,mkdir,readFile,realpath,writeFile,rename,unlink,rmdir} from 'node:fs/promises'
import path from 'node:path'
import {names,displayGroup} from './shell/design-model.mjs'
import {modelFields} from './shell/review-fields.mjs'

const labels=new Map(Object.keys(names).flatMap(kind=>modelFields(kind).map(f=>[f.key,f.label])))
const label=key=>({description:'说明',stageText:'阶段正文',option:'选项',subtype:'子类',starterCount:'起始牌数量'})[key]||labels.get(key)||key
const oneLine=s=>String(s||'').replace(/[\r\n\t]+/g,' ').trim()
const checkName=key=>({effect:'效果',target:'目标范围',starterCount:'起始牌数量',act:'事件幕次'})[key]||'关键词'

// Plain text only: retain the author's exact values and line references.
// Do not serialize host IDs, model JSON, private settings or other documents.
export function recognitionText(pages){
  if(pages.length!==1)throw Error('每个 TXT 只能包含一篇文档。')
  const lines=[]
  for(const {title,items,issues,message} of pages){
    lines.push('《'+oneLine(title||'未命名文档')+'》','')
    for(const item of items){
      const group=displayGroup(item)
      lines.push('【'+(names[group]||group)+'】'+oneLine(item.name)+'  ·  第 '+item.line+' 行')
      const fields=item.modelEvidence?.fields||[]
      for(const f of fields){
        if(f.key!=='subtype')lines.push('  '+label(f.key)+'：'+oneLine(f.value)+'  (第 '+f.line+' 行)')
      }
      if(!fields.some(f=>['description','stageText'].includes(f.key))&&item.excerpt?.trim()!==item.name)
        lines.push('  原文：'+item.excerpt.trim().replace(/\r?\n/g,'\n        '))
      for(const part of item.eventParts||[])lines.push('  阶段：'+oneLine(part.name)+'  (第 '+part.line+' 行)')
      if(item.checks?.length)lines.push('  待核对：'+[...new Set(item.checks.map(checkName))].join('、'))
      lines.push('')
    }
    if(issues?.length){
      lines.push('【需核对的原文】')
      for(const issue of issues)lines.push((issue.line?'第 '+issue.line+' 行 · ':'')+oneLine(issue.name)+'：'+oneLine(issue.reason))
    }else if(!items.length)lines.push(oneLine(message||'本篇没有可复核条目。'))
    lines.push('')
  }
  return '\uFEFF'+lines.join('\n').trimEnd().replace(/\r?\n/g,'\r\n')+'\r\n'
}

export function textExporter(dataRoot,guardData){
  return async (page,label,stableId)=>{
    const folder=path.join(dataRoot,'codex','recognition-text')
    await mkdir(await guardData(folder),{recursive:true})
    if(path.relative(folder,await realpath(folder)))throw Error('识别结果目录不可用。')
    if(stableId!==undefined&&!/^[a-f0-9]{64}$/.test(stableId))throw Error('识别批次无效。')
    const batch=await guardData(path.join(folder,stableId??randomUUID()))
    const safeTitle=Array.from(oneLine(label||page.title).replace(/[^\p{L}\p{N} _·-]/gu,'_')).slice(0,52).join('').trim()
    const name=(safeTitle&&!/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(safeTitle)?safeTitle:'识别结果')+'.txt'
    const file=await guardData(path.join(batch,name))
    if(/[\r\n<>]/.test(file))throw Error('识别结果路径无效。')
    const text=recognitionText([page])
    // Publish only a complete file. A concurrent recovery may already have
    // published the same report, whose contents must match byte for byte.
    const tmp=await guardData(path.join(folder,randomUUID()+'.tmp'))
    await mkdir(tmp,{mode:0o700})
    const staged=await guardData(path.join(tmp,name))
    try{
      await writeFile(staged,text,{flag:'wx',mode:0o600})
      try{await rename(tmp,batch)}catch(e){
        if(!stableId||!['EEXIST','ENOTEMPTY','EPERM','EACCES'].includes(e.code))throw e
      }
    }finally{
      await unlink(staged).catch(()=>{})
      await rmdir(tmp).catch(()=>{})
    }
    if(!(await lstat(batch)).isDirectory()||path.relative(batch,await realpath(batch)))throw Error('结果目录不匹配。')
    await guardData(file)
    const st=await lstat(file)
    if(!st.isFile()||st.nlink!==1||await readFile(file,'utf8')!==text)throw Error('无法核对识别文本。')
    return {name,path:file,link:'['+name+'](<'+file.replaceAll('\\','/')+'>)'}
  }
}
