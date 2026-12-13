// Fixed option pairs from the five-model compact panel, cross-checked with
// the desktop catalog. Never interpret an arbitrary project string as a CLI argument.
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
