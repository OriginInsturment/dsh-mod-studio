// Restrict assignments to explicit project configuration. No package manifests,
// localization tables or generated data. Keep JSON byte ranges rather than
// serializing the document so untouched large numbers and whitespace survive.
export function configFile(file,modId){
 return typeof file==='string'&&/\.json$/i.test(file)&&
  (file.startsWith('Scripts/Config/')||file.startsWith(modId+'/config/'))&&
  file.split('/').every(p=>p&&p[0]!=='.'&&!/[\\:]/.test(p))
}
export function jsonSlots(source){
 const raw=source.replace(/^\uFEFF/,'')
 JSON.parse(raw)
 const slots=new Map(),tokens=/"(?:[^"\\]|\\.)*"|[{}[\],:]|[^\s{}[\],:"]+/gy
 let i=source.length-raw.length
 function next(){
  while(/\s/.test(source[i]))i++
  tokens.lastIndex=i
  const m=tokens.exec(source)
  if(!m)throw Error('配置文件格式错误。')
  i=tokens.lastIndex
  return m[0]
 }
 function visit(path,token,depth){
  if(depth>48)throw Error('配置层级过深。')
  if(token==='{'||token==='['){
   const object=token==='{',seen=new Set()
   let key=next(),n=0
   if(key==='}'||key===']')return
   do{
    if(object){
     const name=JSON.parse(key)
     if(seen.has(name))throw Error('配置存在重复键，请先核对。')
     seen.add(name)
     next()
     visit(path+'/'+name.replaceAll('~','~0').replaceAll('/','~1'),next(),depth+1)
    }else visit(path+'/'+n++,key,depth+1)
    if(next()!==',')break
    key=next()
   }while(true)
  }else if(path&&token!=='null'){
   slots.set(path,{start:i-token.length,end:i,before:token,type:typeof JSON.parse(token)})
  }
 }
 if(!raw.trimStart().startsWith('{'))throw Error('配置文件的根必须是对象。')
 visit('',next(),0)
 return slots
}
