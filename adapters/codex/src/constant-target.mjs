import {assertWritable,resolvedValue,valueProblem} from './shell/mechanism-values.mjs'
import {fingerprint} from './entry-transaction.mjs'
export function constantEdit(library,itemId,fieldId,file,source){
 const item=library.items.find(x=>x.id===itemId)
 const field=library.types.find(t=>t.id===item?.kind)?.fields.find(f=>f.id===fieldId)
 const target=item?.mappingOverrides?.[fieldId]||field?.mapping
 if(!field||!target?.member||item.needsSourceReview||item.sources.some(s=>s.stale)||file?.path!==target.file||file?.parseFailed||!target.fingerprint||fingerprint(source)!==target.fingerprint)throw Error('来源、映射或代码已变化，请重新绑定。')
 assertWritable(library,item,field)
 const matches=file.declarations.filter(d=>d.className===target.className&&d.namespace===target.namespace).flatMap(d=>d.members.filter(m=>m.kind==='字段'&&m.name===target.member))
 if(matches.length!==1)throw Error('未找到唯一字段。')
 for(const obj of library.items){
  const type=library.types.find(t=>t.id===obj.kind)
  for(const f of type?.fields||[]){
   if(obj.id===itemId&&f.id===fieldId)continue
   const t=obj.mappingOverrides?.[f.id]||f.mapping
   if(t?.file===target.file&&t.namespace===target.namespace&&t.className===target.className&&t.member===target.member)throw Error('写入位置与其他对象或字段冲突。')
  }
 }
 const value=resolvedValue(field,item)
 if(value==null||value===''||valueProblem(field,value,library.items))throw Error('请先补齐并核对字段值。')
 const index=matches[0].line-1,lines=source.split(/(\r\n|\r|\n)/),before=lines[2*index]
 const parts=before?.match(/^(\s*(?:public|internal|private|protected)\s+const\s+(int|bool|string)\s+([A-Za-z_]\w*)\s*=\s*)(-?\d+|true|false|"(?:[^"\\]|\\.)*")(\s*;\s*)$/)
 const name=({文本:'string',数字:'int',整数:'int',是非:'bool'})[field.kind]
 if(!parts||parts[2]!==name||parts[3]!==target.member)throw Error('只允许唯一的 int、bool 或 string 常量。')
 let literal
 if(name==='int'){
  if(!/^-?(0|[1-9]\d*)$/.test(String(value))||Number(value)<-2147483648||Number(value)>2147483647)throw Error('需要 32 位整数。')
  literal=String(value)
 }else if(name==='bool')literal=[true,'是'].includes(value)?'true':'false'
 else literal=JSON.stringify(String(value)).replace(/[\u0085\u2028\u2029]/g,s=>'\\u'+s.charCodeAt(0).toString(16).padStart(4,'0'))
 const after=parts[1]+literal+parts[5]
 if(before===after)throw Error('常量已与设计一致。')
 lines[2*index]=after
 return {before,after,line:index+1,text:lines.join('')}
}
