// Shared by the host and the browser. Only undefined means no observation.
// Complex values are JSON fields from the review ledger, never code to evaluate.
const equal=(a,b)=>Object.is(a,b)||a===b||(
  a!==null&&b!==null&&typeof a==='object'&&typeof b==='object'&&JSON.stringify(a)===JSON.stringify(b))

export function resolveField({base,doc,form,code,unique,auto,external}){
  const changes=[doc,form,code].filter(value=>value!==undefined&&!equal(value,base))
  if(!changes.length)return {action:'same'}
  const [value]=changes
  if(changes.some(other=>!equal(value,other)))return {action:'conflict'}
  const allowed=unique===true&&auto===true&&!external&&Number.isSafeInteger(base)&&Number.isSafeInteger(value)
  return {action:allowed?'draft':'suggest',value}
}

// Round the decimal shown in the form. Binary multiplication would make
// floor(100 * 1.15) equal 114, and a fixed epsilon breaks adjacent values.
function fraction(value){
  const [digits,exponent='0']=String(value).split('e')
  const scale=(digits.split('.')[1]?.length??0)-Number(exponent)
  const coefficient=BigInt(digits.replace('.',''))
  return scale>0?[coefficient,10n**BigInt(scale)]:[coefficient*10n**BigInt(-scale),1n]
}

export function balanceValue(value,{operation,amount,rounding='round'}){
  if(!Number.isFinite(value)||!Number.isFinite(amount))throw Error('平衡调整需要有效的数值。')
  if(!['add','multiply','set'].includes(operation))throw Error('请选择平衡调整方式。')
  if(!['round','floor','ceil'].includes(rounding))throw Error('请选择取整方式。')
  const [a,b]=fraction(value),[c,d]=fraction(amount)
  const [n,den]=operation==='add'?[a*d+b*c,b*d]:operation==='multiply'?[a*c,b*d]:[c,d]
  const remainder=(n%den+den)%den
  const floor=(n-remainder)/den
  const up=rounding==='ceil'?remainder>0n:rounding==='round'&&2n*remainder>=den
  const result=Number(up?floor+1n:floor)
  if(!Number.isSafeInteger(result))throw Error('平衡结果超出安全整数范围。')
  return result
}
