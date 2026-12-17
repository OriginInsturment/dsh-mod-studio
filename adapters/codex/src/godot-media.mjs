import {readableProjectPart} from '../../../design.js'
import {sensitive} from './collaboration-safety.mjs'

const godot=/\.(?:tscn|tres|anim|gdshader|gdshaderinc)$/i
const media=/\.(?:png|jpe?g|webp|svg|ogg|mp3|wav|ttf|otf|woff2?|atlas|skel|spine-json|spine-binary)$/i
const unsafe=/(?:^|\/)(?:project\.godot|\.godot|\.import)(?:\/|$)|\.(?:gd|gdc|gde|cs|csx|dll|exe|so|dylib|gdextension|gdnlib|gdns|bat|cmd|ps1|js|vbs|sh|py|pck|msi|com|scr)(?:$|::)/i
const scriptType=/^(?:\w*Script|GDExtension|GDScriptNativeClass|NativeScript|ScriptExtension|ScriptLanguage|Expression)$/i
const privatePath=/(?:^|["'\s=])(?:[a-z]:[\\/]|\\\\|file:\/+|\/(?:home|Users|root|tmp|private|mnt)\/)/i
const validPart=s=>readableProjectPart(s)&&!unsafe.test(s)&&!/%[a-f\d]{2}/i.test(s)
const syntax=()=>{throw Error('Godot 文本格式不完整或不支持，请从编辑器重新保存文本资源。')}

function dependency(file,raw){
 if(!raw||raw.length>1024||raw!==raw.trim()||/^(?:\/|~|[a-z]:|uid:)/i.test(raw)||raw.includes('\\')||unsafe.test(raw))
  throw Error('Godot 引用须使用工程内资源路径，不能使用绝对路径、脚本、缓存、配置或仅有 UID 的引用。')
 const root=raw.startsWith('res://'),parts=root?[]:file.split('/').slice(0,-1)
 for(const part of (root?raw.slice(6):raw).split('/')){
  if(part==='.')continue
  if(part==='..'){
   if(!parts.length)throw Error('Godot 依赖路径越出工程目录。')
   parts.pop()
  }else{
   if(!validPart(part))throw Error('Godot 依赖路径无效。请使用 res:// 或工程内相对路径。')
   parts.push(part)
  }
 }
 const target=parts.join('/')
 if(!godot.test(target)&&!media.test(target))throw Error('Godot 依赖仅支持可核对的文本资源、图片、音频、字体及骨骼素材。')
 if(target===file)throw Error('Godot 文件不能引用自身。')
 return target
}

// Hide strings and comments before checking delimiters. Keep quoted values separate
// so a comment or a string containing a fake section cannot satisfy a header check.
function tokenize(text,shader){
 const values=[],stack=[],close={'(':')','[':']','{':'}'}
 let code='',start=0
 for(let i=0;i<text.length;i++){
  const c=text[i]
  if(c==='"'){
   code+=text.slice(start,i)
   const from=i++
   while(i<text.length&&text[i]!=='"'){
    if(text[i]==='\\')i++
    i++
   }
   if(i>=text.length)syntax()
   const raw=text.slice(from,i+1)
   if(shader&&/[\\\n]/.test(raw))syntax()
   let value
   try{value=JSON.parse(raw.replaceAll('\n','\\n').replaceAll('\t','\\t'))}catch{syntax()}
   if(sensitive.test(value))throw Error('Godot 文本中疑似含有凭据或私密信息。')
   code+='"'+values.push(value)+'"'
   start=i+1
  }else if(shader?c==='/'&&text[i+1]==='/':c===';'){
   code+=text.slice(start,i)
   start=text.indexOf('\n',i)
   if(start<0){start=text.length;break}
   i=start-1
  }else if(shader&&c==='/'&&text[i+1]==='*'){
   code+=text.slice(start,i)+' '
   const end=text.indexOf('*/',i+2)
   if(end<0)syntax()
   i=end+1
   start=i+1
  }else if(Object.hasOwn(close,c)){
   if(stack.length>=128)syntax()
   stack.push(close[c])
  }else if(')]}'.includes(c)){
   if(stack.pop()!==c)syntax()
  }else if(c==='\n'&&!shader&&stack.length){
   code+=text.slice(start,i)+' '
   start=i+1
  }
 }
 if(stack.length)syntax()
 return {code:code+text.slice(start),values}
}

function inspectShader(text,include,add,embedded=false){
 const {code,values}=tokenize(text,true)
 let count=0
 for(const line of code.split('\n')){
  if(!/#\s*include\b/.test(line))continue
  const match=line.match(/^\s*#\s*include\s*"(\d+)"\s*$/)
  if(!match)throw Error('着色器 #include 必须直接指定双引号中的 .gdshaderinc 文件。')
  const path=values[Number(match[1])-1]
  if(!/\.gdshaderinc$/i.test(path)||embedded&&!path.startsWith('res://'))
   throw Error('着色器只能包含 .gdshaderinc，内嵌着色器还须使用 res:// 路径。')
  add(path)
  count++
 }
 if(count!==values.length||code.includes('\\')||/\b(?:extends|func|class_name|GDScript|CSharpScript)\b|@tool\b/.test(code))syntax()
 if(!include&&!/^\s*shader_type\s+(?:canvas_item|spatial|particles|sky|fog)\s*;/.test(code))
  throw Error('Godot 着色器缺少有效的 shader_type 声明。')
 if(include&&!/[;{}]|^\s*#\s*(?:define|include|if|ifndef|ifdef|pragma)\b/m.test(code))
  throw Error('着色器包含文件为空或格式无法识别。')
}

function section(line,values){
 const match=line.match(/^\[(\w+)(.*)\]$/)
 if(!match)syntax()
 const kind=match[1],rest=match[2].trimEnd(),attrs=Object.create(null)
 const key=/\s+(\w+)\s*=\s*/y
 let pos=0,uidIndex
 while(pos<rest.length){
  key.lastIndex=pos
  const m=key.exec(rest)
  if(!m||Object.hasOwn(attrs,m[1]))syntax()
  pos=key.lastIndex
  let end=pos,depth=0
  for(;end<rest.length;end++){
   if(!depth&&/\s/.test(rest[end]))break
   if('([{'.includes(rest[end]))depth++
   if(')]}'.includes(rest[end]))depth--
  }
  const value=rest.slice(pos,end)
  const quoted=/^"\d+"$/.test(value)
  if(!value||!quoted&&['name','path','uid','type'].includes(m[1]))syntax()
  const index=quoted?Number(value.slice(1,-1))-1:undefined
  if(m[1]==='uid')uidIndex=index
  attrs[m[1]]=quoted?values[index]:value
  pos=end
 }
 if(scriptType.test(attrs.type)||'script_class' in attrs||'script' in attrs)throw Error('请移除 Godot 脚本及脚本类后导入。')
 return {kind,attrs,uidIndex}
}

function inspectResource(file,text,add){
 const {code,values}=tokenize(text,false),scene=/\.tscn$/i.test(file)
 const ids={ExtResource:new Set(),SubResource:new Set()},uids=new Set(),embedded=new Set()
 if(/\b(?:Object|Callable|GDScript|CSharpScript)\s*\(/i.test(code)||/\b(?:script|script_class|script\/source)\s*=/i.test(code))
  throw Error('请移除脚本、可调用对象或内嵌程序后导入。')
 if(code.includes('\\')||code.includes("'"))syntax()
 let current,root=false,header
 for(const source of code.split('\n')){
  const line=source.trim()
  if(!line)continue
  if(line.startsWith('[')){
   current=section(line,values)
   const {kind,attrs}=current
   if(current.uidIndex!==undefined){
    if(!/^uid:\/\/[a-z\d]+$/i.test(attrs.uid))syntax()
    uids.add(current.uidIndex)
   }
   if(!header){
    if(kind!==(scene?'gd_scene':'gd_resource')||!scene&&!attrs.type||attrs.format&&!/^[234]$/.test(attrs.format))
     throw Error('Godot 文件头与扩展名不匹配，请核对 gd_scene 或 gd_resource。')
    if(/\.anim$/i.test(file)&&attrs.type!=='Animation')throw Error('.anim 仅支持 Godot 文本 Animation 资源。')
    header=attrs
   }else if(kind==='ext_resource'||kind==='sub_resource'){
    const ext=kind==='ext_resource',declared=ids[ext?'ExtResource':'SubResource']
    if(root||!attrs.type||!attrs.id||declared.has(attrs.id))syntax()
    declared.add(attrs.id)
    if(ext)add(attrs.path,attrs.uid)
   }else if(kind==='node'&&scene){
    if(!attrs.name||!root&&(!attrs.type&&!attrs.instance||attrs.parent!==undefined))syntax()
    root=true
   }else if(kind==='resource'&&!scene&&!root)root=true
   else if(!scene||!root||!['connection','editable'].includes(kind))syntax()
  }else{
   if(!['node','resource','sub_resource'].includes(current?.kind))syntax()
   const m=line.match(/^([^\s=]+)\s*=\s*(.+)$/)
   if(!m)syntax()
   const key=m[1].replace(/^"(\d+)"$/,(_,n)=>values[n-1])
   if(/(?:^|\/)(?:script|script_class|script\/source)$/i.test(key))
    throw Error('请移除脚本、可调用对象或内嵌程序后导入。')
   if(key==='code'){
    const shader=current.kind==='resource'?header.type:current.attrs.type
    const quoted=m[2].match(/^"(\d+)"$/)
    if(!quoted||!['Shader','ShaderInclude'].includes(shader))syntax()
    embedded.add(Number(quoted[1])-1)
    inspectShader(values[quoted[1]-1],shader==='ShaderInclude',add,true)
   }
  }
 }
 if(!root)throw Error('Godot 文件缺少根节点 [node] 或资源段 [resource]。')
 for(const [,kind,quoted,num] of code.matchAll(/\b(ExtResource|SubResource|Resource)\s*\(\s*(?:"(\d+)"|(\d+))\s*\)/g)){
  const value=quoted?values[quoted-1]:num
  if(kind==='Resource')add(value)
  else if(!ids[kind].has(value))throw Error('Godot 文件引用了未声明的外部或内部资源 ID。')
 }
 const nodes=new Set(Array.from(code.matchAll(/\bNodePath\s*\(\s*"(\d+)"\s*\)/g),m=>Number(m[1])-1))
 for(const [index,value] of values.entries()){
  if(nodes.has(index)&&value.startsWith('/root/')&&!value.includes('..'))continue
  if(embedded.has(index)||uids.has(index))continue
  if(/^(?:[a-z]:[\\/]|\/|\\|~\/|[a-z]+:\/\/)/i.test(value)&&!value.startsWith('res://')||unsafe.test(value))
   throw Error('Godot 资源含脚本、外部路径、配置或缓存引用。')
  if(value.startsWith('res://')||/^\.\.?\/.*\.\w+$/.test(value))add(value)
 }
 return header.uid?.toLowerCase()
}

export function inspectGodot(file,bytes,onReference){
 if(!godot.test(file)||!file.split('/').every(validPart))throw Error('请使用工程内的 Godot 文本素材路径。')
 let text
 try{text=new TextDecoder('utf-8',{fatal:true}).decode(bytes).replace(/\r\n?/g,'\n')}catch{throw Error('Godot 文件必须是有效的 UTF-8 文本。')}
 if(!text.trim()||/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(text))throw Error('Godot 文件为空或含有二进制内容。')
 if(sensitive.test(text))throw Error('Godot 文本中疑似含有凭据或私密信息。')
 if(privatePath.test(text.replace(/\bNodePath\s*\(\s*"\/root\/[^"\\\r\n]+"\s*\)/g,'')))throw Error('Godot 文本中含有本地绝对路径，请移除或替换为工程内路径。')
 const deps=new Set(),add=(raw,uid)=>{
  const path=dependency(file,raw)
  deps.add(path)
  if(uid)onReference?.(path,uid.toLowerCase())
 }
 let uid
 if(/\.gdshader(?:inc)?$/i.test(file))inspectShader(text,/\.gdshaderinc$/i.test(file),add)
 else uid=inspectResource(file,text,add)
 return {...(uid?{uid}:{}),dependencies:[...deps],notes:['仅检查文本结构和静态引用，请在 Godot 中复核 UID、依赖和实际效果。']}
}

export function inspectGodotBatch(rows,paths){
 const available=new Set(rows.map(r=>r.file)),result=new Map(),references=[],owners=new Map()
 for(const {file,bytes} of rows){
  if(!godot.test(file))continue
  const info=inspectGodot(file,bytes,(path,uid)=>references.push({file,path,uid}))
  const missing=info.dependencies.filter(p=>!available.has(p)&&!paths.get(p)?.digest)
  if(missing.some(p=>/\.anim$/i.test(p)&&available.has(p.replace(/\.anim$/i,'.tres'))))
   throw Error(file+' 引用了 .anim，请先在 Godot 中将动画引用改为 .tres。')
  if(missing.length)throw Error(file+' 缺少可读取的依赖 '+missing.slice(0,8).join('、')+'。请按原路径一同导入，或在 Godot 中修正引用后重试。')
  if(info.uid&&owners.has(info.uid))throw Error('同批 Godot 文件 UID 重复，请在 Godot 中重新保存副本。')
  if(info.uid)owners.set(info.uid,file)
  result.set(file,info)
 }
 for(const {file,path,uid} of references){
  const target=result.get(path)?.uid,owner=owners.get(uid)
  if((target&&target!==uid)||(owner&&owner!==path))
   throw Error(file+' 的引用 UID '+uid+' 与路径 '+path+' 不一致，请在 Godot 中修正引用。')
 }
 const active=new Set(),done=new Set()
 function visit(file){
  if(active.has(file))throw Error('Godot 文件存在循环引用，请核对 '+file)
  if(done.has(file)||!result.has(file))return
  active.add(file)
  for(const path of result.get(file).dependencies)visit(path)
  active.delete(file)
  done.add(file)
 }
 for(const file of result.keys())visit(file)
 return result
}
