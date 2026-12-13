// One physical-line policy for the outline, card pass and batch parser.
// Never delete excluded text: its offsets are needed when navigating back.
export function excludedLines(lines){
  let fence,comment,depth=0,sample=false
  return lines.map(line=>{
    const s=line.trim()
    if(fence){
      if(s.startsWith(fence)&&!s.replace(fence[0]==='~'?/^~+/:/^\x60+/,'').trim())fence=null
      return true
    }
    if(comment){
      if(s.includes(comment))comment=null
      return true
    }
    fence=/^(?:\x60{3,}|~{3,})/.exec(s)?.[0]
    if(fence)return true
    const close=s.startsWith('/*')?'*/':s.startsWith('<!--')?'-->':null
    if(close){
      if(!s.includes(close,s.startsWith('/*')?2:4))comment=close
      return true
    }
    const heading=/^(#{1,6})\s+(.+)/.exec(s)
    if(heading&&heading[1].length<=depth)depth=0
    if(heading&&!depth&&/^(?:示例|样例|范例|示范|例子|举例|例如|代码示例|参考(?:资料)?|废案|examples?)(?:卡牌|角色|事件|遗物|如下|说明)?(?:$|[:：\s（(\d一二三四五六七八九十])/i.test(heading[2]))depth=heading[1].length
    if(!s||heading)sample=false
    if(/^(?:\/\/\s*)?(?:示例|样例|范例|示范|例子|举例|例如|代码示例|examples?)(?:卡牌|角色|事件|遗物|如下|说明)?(?:\s*[:：]|\s*$)/i.test(s))sample=true
    return !!depth||sample
  })
}
