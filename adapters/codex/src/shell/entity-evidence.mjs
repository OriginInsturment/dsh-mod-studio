const safe=p=>typeof p==='string'&&!/[\\:]/.test(p)&&!p.split('/').some(x=>!x||x.startsWith('.')||/^(bin|obj|node_modules|vendor)$/i.test(x))
export async function readEvidence(ctx,row){
  const {root,designFiles}=ctx.state
  const allowed=new Set(designFiles?.map(f=>f.path).filter(safe))
  const design=row.design||null,files=[],missing=[],references=[]
  const extra=[...allowed].filter(p=>/(?:^|\/)localization\/zhs\/(?:ancients|monsters|orbs|events|relics)\.json$/i.test(p)).slice(0,10)
  const linked=new Set([...(row.files||[]),...extra])
  const dirs=row.kind==='orb'?/(?:^|\/)(cards|relics)\//i:row.kind==='monster'?/(?:^|\/)encounters\//i:null
  const candidates=dirs&&row.className?[...allowed].filter(p=>!linked.has(p)&&dirs.test(p)&&/\.cs$/i.test(p)):[]
  let incomplete=candidates.length>32
  for(const path of [...linked,...candidates.slice(0,32)]){
    if(!allowed.has(path)){missing.push(path);continue}
    if(ctx.state.root!==root||ctx.state.designFiles!==designFiles||ctx.isCurrentProject?.()===false)return null
    try{
      const file=await ctx.api('project-file-read',{projectRoot:root,path})
      if(file.path!==path||typeof file.text!=='string')throw Error()
      if(linked.has(path))files.push(file)
      else if(file.text.includes(row.className))references.push(file)
    }catch{if(linked.has(path))missing.push(path);else incomplete=true}
    if(ctx.state.root!==root||ctx.state.designFiles!==designFiles||ctx.isCurrentProject?.()===false)return null
  }
  return {design,files,missing,...(row.className?{className:row.className,references,incomplete}:{})}
}
