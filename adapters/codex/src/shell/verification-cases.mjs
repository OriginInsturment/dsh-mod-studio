export function casesOf(rule){
 if(!rule?.test?.trim()||!rule?.text?.trim())return []
 if(!rule.cases)return [{id:null,name:'默认验收',expected:rule.test}]
 return rule.cases.filter(c=>!c.excluded)
}
export function casesIssue(cases){
 if(cases===undefined)return ''
 if(!Array.isArray(cases)||cases.length>100)return '每条细则最多可设置 100 个玩法用例。'
 const ids=new Set(),names=new Set()
 const valid=(s,n=2000)=>typeof s==='string'&&!!s.trim()&&s.length<=n
 for(const c of cases){
  if(!valid(c?.id,100)||ids.has(c.id)||!valid(c.name,100)||names.has(c.name.trim()))return '请核对玩法用例名称和标识，名称应唯一且不超过 100 字。'
  ids.add(c.id);names.add(c.name.trim())
  if(!valid(c.steps)||!valid(c.input)||!valid(c.expected))return '请填写步骤、输入和期望，每项不超过 2000 字。'
  if(c.excluded!==undefined&&typeof c.excluded!=='boolean'||c.excluded&&(!valid(c.reason)||!valid(c.author,100)))return '排除用例需要填写原因和记录人。'
 }
 return ''
}
export const matchesCase=(event,c)=>(event.caseId??null)===c.id
