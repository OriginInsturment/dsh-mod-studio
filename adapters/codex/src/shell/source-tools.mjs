export function literalPattern(query,exact,words){
 if(typeof query!=='string'||!query||query.length>512||/[\u0000\r\n]/.test(query))throw Error('查找内容须为 1–512 个字符的单行文本。')
 const token=query.replace(/[.*+?^$()|[\]\\]/g,'\\$&')
 return new RegExp(words?'(?<![\\p{L}\\p{N}\\p{M}_])'+token+'(?![\\p{L}\\p{N}\\p{M}_])':token,exact?'gu':'giu')
}
export function replaceLiteral(text,{query,exact,words,replacement}){
 if(typeof replacement!=='string'||replacement.length>4096||/[\u0000\r\n\uFEFF\uFFFD]/.test(replacement)||!replacement.isWellFormed())throw Error('请使用有效的单行替换文本。')
 let limit=0
 return text.replace(literalPattern(query,exact,words),()=>{
  limit+=replacement.length
  if(limit>1048576)throw Error('替换超出限制。')
  return replacement
 })
}
// Group matching line runs without attempting to guess an alignment after
// insertions. Unequal line counts require explicit whole-block resolution.
export function mergeBlocks(base,disk,draft){
 const split=s=>s.match(/[^\r\n]*(?:\r\n|\r|\n|$)/g).filter(Boolean)
 const a=split(base),b=split(disk),c=split(draft)
 if(a.length!==b.length||b.length!==c.length)return [{base,disk,draft,line:1,kind:'conflict'}]
 const runs=[]
 for(let i=0;i<a.length;i++){
  const kind=b[i]===c[i]?'same':a[i]===c[i]?'disk':a[i]===b[i]?'draft':'conflict'
  if(runs.at(-1)?.kind!==kind)runs.push({kind,line:i+1,base:'',disk:'',draft:''})
  const x=runs.at(-1)
  x.base+=a[i];x.disk+=b[i];x.draft+=c[i]
 }
 return runs
}
