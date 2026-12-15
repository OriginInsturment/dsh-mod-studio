// Material uses the same physical line numbers (including blank lines) as checkAnswers.
export function batches(lines){
  const spans=[]
  for(let i=0;i<lines.length;){
    const start=i
    let size=0
    do{size+=lines[i++][1].length+1}
    while(i<lines.length&&i-start<64&&size+lines[i][1].length<=3500)
    spans.push({from:start+1,to:i,lines:lines.slice(Math.max(0,start-12),i+12)})
  }
  return spans
}

export function recognitionEstimate({options,docs,sendIds,reuseIds}){
  if(!options?.mode||!sendIds.length)return ''
  const cli=options.transport==='cli',multi=sendIds.length>1,quick=options.mode==='quick'
  const result=[]
  if(cli){
    const count=sendIds.reduce((sum,id)=>{
      if(options.mode!=='deep')return sum+(quick?1:4)
      const doc=docs.find(d=>d.id===id)
      if(typeof doc?.content!=='string')return NaN
      return sum+2+batches(doc.content.split(/\r?\n/).map((line,i)=>[i+1,line])).length
    },0)
    result.push(Number.isFinite(count)?'预计 '+count+' 次模型请求':'按稿件长度分批')
  }
  if(quick)result.push('快速模式不做独立终审')
  if(multi)result.push(cli||quick?'跨稿引用仅在本地核对':'本次发送的稿件将共同终审')
  if(reuseIds.length)result.push('缓存稿件不发送')
  return result.join(' · ')
}
