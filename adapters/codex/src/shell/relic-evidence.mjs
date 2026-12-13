// View-only transcription, never a candidate or a preset patch. Parse the
// verified excerpt, not an AI summary, so older batches have the same aid.
const marker=/(?:^|[,，;；。！？!?：:\n])[ \t]*((?:(?:每个?|本次|首个|第[一二三四五六七八九十\d]+个?)?(?:战斗|回合)(?:开始|结束|胜利)(?:之前|之后|时|前|后)?|拾取时?|获得时))/gu
const amount=/(?:获得|给予|施加|增加|回复|恢复|失去|造成|抽取?)\s*([0-9０-９一二三四五六七八九十百两]+\s*(?:层|张|点|枚|个|次))/gu

export function relicEvidence(item){
  if(item?.kind!=='relics'||typeof item.excerpt!=='string')return
  const text=item.excerpt.replace(/\r\n?/g,'\n')
  const marks=[...text.matchAll(marker)]
  if(!marks.length)return
  const parts=marks.map((match,i)=>{
    const timing=match[1]
    const effect=text.slice(match.index+match[0].length,marks[i+1]?.index)
      .replace(/^[\s,，:：]+/,'').trim()
    return {timing,effect}
  })
  const effects=parts.map(p=>p.effect).filter(Boolean)
  const amounts=effects.flatMap(s=>[...s.matchAll(amount)].map(m=>m[1]))
  const hints={timing:parts.length>1?parts.length+' 段触发':parts[0].timing}
  if(effects.length)hints.effect=parts.length>1?'分段效果':'原文有效果说明'
  if(amounts.length)hints.value=amounts.length>4?amounts.length+' 处数量':amounts.join('、')
  if(amounts.some(x=>x.endsWith('层'))||effects.some(s=>/施加状态|层数/.test(s)))
    hints.powerName='状态效果，类名待确认'
  return {parts,hints}
}
