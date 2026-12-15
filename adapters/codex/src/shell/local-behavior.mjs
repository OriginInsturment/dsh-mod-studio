// Evidence is scoped to one preview. Only the caller holding the matching
// proposal may supply compilation or playtest evidence.
export function coverage({expected,body,compiled,played}){
  if(!expected)return '无需实现'
  if(body==='missing'||body==='stub')return '待实现'
  if(body!=='changed')return '待核对'
  return !compiled?'待编译':played?'已实测':'待实测'
}

const manual=new Set(['base-character-needs-pools','base-potion-manual','base-enchantment-manual','vanilla-manual'])
// Shared with the host parser. Optional OnUpgrade and arbitrary helper names
// are not evidence of a missing gameplay hook.
export const behaviorHooks=Object.freeze([
  'OnPlay','OnUse','AfterObtained','BeforeCombatStart','AfterCombatStart','AfterCombatVictory','AfterCombatEnd',
  'BeforeTurnStart','AfterTurnStart','BeforeTurnEnd','AfterTurnEnd','AfterPlayerTurnStart','AfterPlayerTurnEnd',
  'AfterSideTurnStart','AfterSideTurnEnd','AfterCardDrawn','BeforeCardPlayed','AfterCardPlayed'
])
const placeholder=/^(?:(?:await|return)\s+)?(?:System\.Threading\.Tasks\.)?(?:ValueTask|Task)\.CompletedTask$|^return$|^throw\s+new\s+(?:System\.)?NotImplementedException\([^()]*\)$/

// Only read the simple methods emitted by the local generator. Skip complex
// C# rather than interpreting comments, strings or nested blocks as effects.
function hooks(text){
  if(typeof text!=='string'||/"""|@"|^\s*#(?!nullable\b)/m.test(text))return
  const source=text.replace(/\/\/[^\r\n]*|\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\\r\n])*"|'(?:\\.|[^'\\\r\n])'/g,' ')
  if(/["']|\/\*|\*\//.test(source))return
  const methods=[]
  for(const match of source.matchAll(/\b(?:public|protected|internal)\s+(?:(?:override|static|async)\s+)*\w+\s+(\w+)\s*\([^(){};]*\)\s*(?:\{([^{}]*)\}|=>\s*([^{};]*;))/g)){
    const [,name,block,arrow]=match,logic=(block??arrow).trim()
    if(!behaviorHooks.includes(name)||logic&&!logic.endsWith(';'))continue
    methods.push({name,statements:logic.split(';').map(s=>s.trim()).filter(Boolean)})
  }
  const empty=methods.filter(m=>m.statements.every(s=>placeholder.test(s)))
  if(empty.length)return {body:'stub',name:empty.map(m=>m.name).join('、')}
  if(methods.length!==1){
    if(methods.length||/\b(?:OnPlay|OnUse|Before\w+|After\w+)\s*\(/.test(source))return
    if(/\bclass\s+\w+/.test(source)&&!/\b\w+\s+\w+\s*\([^()]*\)\s*(?:\{|=>)/.test(source))return {body:'missing'}
    return
  }
  const [{name,statements}]=methods
  if(statements.slice(0,-1).some(s=>/^(return|throw)\b/.test(s)))return
  const actions=statements.filter(s=>!placeholder.test(s))
  if(actions.some(s=>!/[\w>]\s*\(/.test(s)||/Description|HoverTip|\b(?:if|while|switch|throw|base|new|for|foreach|nameof)\b/.test(s)))return
  return {body:'changed',name,logic:actions.join(';').replace(/\s+/g,'')}
}

export function localBehavior({type,reason,section,path,before,generated,after=generated,expected=true}){
  const result=(body,reason)=>({body,status:coverage({expected,body}),reason,compiled:false,played:false})
  if(!expected)return result('uncertain','这项本地变更不涉及玩法钩子。')
  if(manual.has(reason))return result('missing','当前框架跳过了生成，请核对依赖或手动实现。')
  if(type==='conflict')return result('uncertain','文件冲突，保留原文，请核对差异。')
  if(type==='remove')return result('uncertain','计划删除此文件，请核对关联行为。')
  if(section==='localization'||/\.json$/i.test(path))
    return result('missing','仅涉及描述或本地化，无法据此确认行为。')
  const current=hooks(after)
  if(current?.body==='missing')return result('missing','未找到行为方法，请核对是否需要手动实现。')
  if(current?.body==='stub')return result('stub',current.name+' 钩子为空或仅有占位语句。')
  if(current){
    const old=hooks(before)
    if(type==='create'||old&&(old.body!=='changed'||old.name===current.name&&old.logic!==current.logic))
      return result('changed','钩子中有执行语句变化，效果仍需验证。')
  }
  return result('uncertain','无法确认行为变化，请核对原文件和拟写入内容。')
}
