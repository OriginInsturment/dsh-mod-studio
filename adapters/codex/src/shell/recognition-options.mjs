// Stable allowlist for saved model settings and cache signatures. Live
// choices are intersected with the execution host's model/list response.
export const effortLabels=Object.freeze({low:'Low',medium:'Medium',high:'High',xhigh:'XHigh',max:'Max',ultra:'Ultra',persistent:'Persistent'})
const option=(id,label,limit)=>Object.freeze({id,label,efforts:Object.freeze(Object.keys(effortLabels).slice(0,limit))})
export const recognitionModels=Object.freeze([
  option('gpt-6.2-sol','GPT-6.2 Sol',6),
  option('gpt-6.3-astra','GPT-6.3 Astra',7),
  option('gpt-6.2-astra','GPT-6.2 Astra',6),
  option('gpt-6.1-terra','GPT-6.1 Terra',5),
  option('gpt-6-luna','GPT-6 Luna',5)
])
export const defaultOptions=Object.freeze({model:recognitionModels[0].id,effort:'low',instruction:''})
export function cliModelLabel(id){
  return recognitionModels.find(m=>m.id===id)?.label??String(id).replace(/^gpt-/,'GPT-').replace(/-([a-z])/g,(_,c)=>' '+c.toUpperCase())
}
export function normalizeCliSettings(value=defaultOptions){
  const model=value?.model,effort=value?.effort
  if(model==="dsh-native"&&effort==="medium")return {model,effort}
  if(typeof model!=='string'||!/^gpt-[a-z0-9][a-z0-9.-]{0,78}$/.test(model)||
    typeof effort!=='string'||!Object.hasOwn(effortLabels,effort)||effort==='persistent')
    throw Error('请重新选择 CLI 模型和强度。')
  return {model,effort}
}
export function normalizeCliOptions(value=defaultOptions){
  const choice=normalizeCliSettings(value)
  if(Object.keys(value).length!==3||!Object.hasOwn(value,'instruction'))throw Error('识别选项不完整。')
  const {instruction}=normalizeOptions({...defaultOptions,instruction:value.instruction})
  return {...choice,instruction}
}
export const modelLabel=id=>recognitionModels.find(m=>m.id===id)?.label||'所选模型'
// Desktop choices are preferences for manual confirmation, not evidence of
// the active host settings. Exclude the CLI-only persistent effort.
export function desktopModels(){
  return recognitionModels.map(model=>({...model,efforts:model.efforts.filter(e=>e!=='persistent')}))
}
export function normalizeDesktopSettings(value=defaultOptions){
  const model=value?.model??defaultOptions.model,effort=value?.effort??defaultOptions.effort
  if(!desktopModels().find(item=>item.id===model)?.efforts.includes(effort))
    throw Error('桌面新聊天不支持所选模型或推理强度，请重新选择。')
  return {model,effort}
}
export function normalizeOptions(value=defaultOptions){
  if(!value||typeof value!=='object'||Array.isArray(value)||
     Object.keys(value).length!==3||!Object.keys(defaultOptions).every(k=>Object.hasOwn(value,k)))
    throw Error('识别选项不完整，请重新选择。')
  const {model,effort,instruction}=value
  if(!recognitionModels.find(item=>item.id===model)?.efforts.includes(effort))
    throw Error('当前模型不支持所选推理强度，请重新选择。')
  if(typeof instruction!=='string'||instruction.length>4000||instruction.includes('\0')||!instruction.isWellFormed())
    throw Error('请检查本次识别要求，最多 4000 个字符。')
  return {model,effort,instruction:instruction.replaceAll('\r\n','\n').trim()}
}
