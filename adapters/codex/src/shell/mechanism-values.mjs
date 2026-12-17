export const fieldKinds=['文本','数字','是非','枚举','对象引用','多行文本','公式','整数','小数','百分比','多选枚举','对象列表','效果列表','条件表达式','图片资源','代码引用']
export const blank=v=>v===undefined||v===null||v===''||Array.isArray(v)&&v.length===0
export const enumValues=f=>String(f.options??'').split(/[，,\n]/).map(s=>s.trim()).filter(Boolean)
export const inherits=(f,x)=>!Object.hasOwn(x.values||{},f.id)
export function resolvedValue(f,x){
 return inherits(f,x)?f.defaultValue:x.values[f.id]
}
export function displayValue(f,v,items){
 if(blank(v))return '待补充'
 if(Array.isArray(v)){
  if(f.kind==='效果列表')return v.map((x,i)=>(i+1)+'. '+[x?.condition,x?.target,x?.action,x?.params,x?.failure].filter(Boolean).join(' · ')).join(' → ')
  if(f.kind==='对象列表')return v.map(id=>displayValue({kind:'对象引用'},id,items)).join(' → ')
  return v.map(id=>enumLabel(f,id)).join('、')
 }
 if(f.kind==='枚举')return enumLabel(f,v)
 if(f.kind==='百分比')return v+'%'
 if(isNumberField(f)&&f.unit)return v+' '+f.unit
 if(f.kind==='对象引用')return items.find(x=>x.id===v)?.name||'引用失效 · '+v
 if(f.kind==='是非'&&typeof v==='boolean')return v?'是':'否'
 return String(v)
}
function numeric(v){
 return /^(?:0|-?[1-9]\d*)(?:\.\d+)?$|^-0\.\d+$/.test(String(v))&&Number.isFinite(Number(v))&&String(Number(v))===String(v)
}
export function valueProblem(f,v,items=[]){
 if(blank(v))return ''
 if(f.kind==='多选枚举'||f.kind==='对象列表'||f.kind==='效果列表'){
  if(!Array.isArray(v))return '需要列表，旧值已保留'
  if(f.kind==='效果列表'){
   if(!v.every(e=>e?.id&&e.action?.trim()&&e.target?.trim()))return '逐项填写动作与目标'
   if(new Set(v.map(e=>e.id)).size!==v.length)return '效果 ID 重复'
  }else{
   if(new Set(v).size!==v.length)return '存在重复项'
   if(f.kind==='多选枚举'&&v.some(id=>!enumValues(f).includes(id)))return '枚举项已失效'
   if(f.kind==='对象列表'&&v.some(id=>!items.some(x=>x.id===id)))return '未找到目标对象'
  }
  return ''
 }
 if(typeof v==='object')return '不能将结构化数据转换为单值'
 if(isNumberField(f)){
  if(f.kind==='百分比'&&(Number(v)<0||Number(v)>100))return '百分比须介于 0 和 100'
  if(!blank(f.precision)&&(String(v).split('.')[1]||'').length>Number(f.precision))return '超出允许小数位数'
  if(!blank(f.step)&&numeric(f.step)&&Number(f.step)>0&&numeric(v)&&numeric(f.min||0)){
   const [a,b,c]=[v,f.min||0,f.step].map(s=>String(s))
   const places=Math.max(...[a,b,c].map(s=>(s.split('.')[1]||'').length))
   const scaled=s=>BigInt(s.replace('.','')+'0'.repeat(places-(s.split('.')[1]||'').length))
   if((scaled(a)-scaled(b))%scaled(c)!==0n)return '不符合步长 '+f.step
  }
  if(!numeric(v))return '需要可无损保留的十进制数字'
  if((f.kind==='整数'||f.integer)&&!Number.isSafeInteger(Number(v)))return '需要安全整数'
  if(!blank(f.min)&&Number(v)<Number(f.min))return '小于下限 '+f.min
  if(!blank(f.max)&&Number(v)>Number(f.max))return '大于上限 '+f.max
 }
 if(f.kind==='是非'&&!['是','否',true,false].includes(v))return '需要是或否'
 if(f.kind==='对象引用'&&!items.some(x=>x.id===v))return '未找到目标对象'
 if(f.kind==='枚举'&&!enumValues(f).includes(v))return '不在枚举选项中'
 if(f.kind==='文本'&&/[\r\n]/.test(v))return '多行内容请使用多行文本'
 return ''
}
export function fieldProblem(f,items=[]){
 if(!fieldKinds.includes(f.kind))return '未知字段类型'
 if(['枚举','多选枚举'].includes(f.kind)){
  const values=enumValues(f)
  if(new Set(values.map(id=>enumLabel(f,id))).size!==values.length)return '枚举标签不能重复'
  if(!values.length||values.length!==new Set(values).size)return '枚举需至少一项且不能重复'
 }
 if(isNumberField(f)){
  if(!blank(f.step)&&(!numeric(f.step)||Number(f.step)<=0))return '步长应为正数'
  if(!blank(f.precision)&&!/^(?:[0-9]|1[0-5])$/.test(String(f.precision)))return '小数位数应在 0 到 15 之间'
  if([f.min,f.max].some(v=>!blank(v)&&!numeric(v)))return '数值范围格式无效'
  if(!blank(f.min)&&!blank(f.max)&&Number(f.min)>Number(f.max))return '下限不能大于上限'
 }
 return valueProblem(f,f.defaultValue,items)
}
export function updateValue(x,f,v,inherit=false){
 const values={...x.values}
 if(inherit)delete values[f.id]
 else values[f.id]=v??''
 return values
}

export const isNumberField=f=>['数字','整数','小数','百分比'].includes(f.kind)
export function enumLabel(f,key){return f.labels?.find(x=>x.key===key)?.name?.trim()||String(key)}
export function percentTarget(f,value){
 if(blank(value)||valueProblem(f,value))return ''
 if(f.scale==='100')return String(value)
 if(f.scale!=='1')return '请选择写入单位'
 const [whole,part='']=String(value).split('.')
 return (whole.padStart(3,'0').slice(0,-2)+'.'+whole.padStart(2,'0').slice(-2)+part).replace(/0+$/,'').replace(/\.$/,'')
}
export function visibleField(field,item,fields){
 const path=new Set()
 let f=field
 while(f?.conditionId){
  if(path.has(f.id))return null
  path.add(f.id)
  const parent=fields.find(p=>p.id===f.conditionId)
  if(!parent||blank(f.conditionValue))return null
  const value=resolvedValue(parent,item)
  if(blank(value)||typeof value==='object')return null
  if((typeof value==='boolean'?value?'是':'否':String(value))!==String(f.conditionValue))return false
  f=parent
 }
 return true
}
export function schemaIssue(type){
 if(!type)return ''
 if(type.generation?.mode&&!modes.includes(type.generation.mode))return '未知生成方式'
 for(const field of type.fields){
  const seen=new Set()
  let f=field
  while(f?.conditionId){
   if(seen.has(f.id))return field.name+' 的显示条件存在循环'
   seen.add(f.id)
   if(blank(f.conditionValue))return f.name+' 的条件值为空'
   f=type.fields.find(x=>x.id===f.conditionId)
   if(!f||['多选枚举','对象列表','效果列表'].includes(f.kind))return field.name+' 的条件字段已失效'
  }
 }
 return ''
}
export function objectIssue(type,item,items,writing=false){
 if(!type)return ''
 for(const f of type.fields){
  const visible=visibleField(f,item,type.fields)
  if(visible===false)continue
  if(visible===null&&writing)return f.name+' 的条件待核对'
  const value=resolvedValue(f,item)
  if(blank(value)){
   if(f.required&&writing)return f.name+' 为必填项'
   continue
  }
  const err=valueProblem(f,value,items)
  if(err)return f.name+' · '+err
  if(f.unique&&items.some(y=>y.kind===type.id&&y.id!==item.id&&visibleField(f,y,type.fields)!==false&&
   !blank(resolvedValue(f,y))&&displayValue(f,resolvedValue(f,y),items)===displayValue(f,value,items)))return f.name+' 在同类型已有重复值'
 }
 return ''
}
export const modes=['仅设计','独立类','继承公共基类','配置数据','绑定已有代码','混合实现']
export function assertWritable(library,item,field){
 const t=library.types.find(x=>x.id===item.kind)
 if(!t||t.disabled||t.generation?.mode==='仅设计'||visibleField(field,item,t.fields)!==true)throw Error('已停用、仅设计或隐藏的字段不能写入。')
 const problem=schemaIssue(t)||fieldProblem(field,library.items)||objectIssue(t,item,library.items,true)
 if(problem)throw Error(problem)
}
