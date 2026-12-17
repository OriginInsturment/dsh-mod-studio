import {pictureKinds,isPicture,isAudio} from './media-model.mjs'
export const isGodot=p=>/\.(tscn|tres|anim|gdshader|gdshaderinc)$/i.test(p)
export const supportedFiles='.png,.jpg,.jpeg,.webp,.wav,.ogg,.mp3,.tscn,.tres,.anim,.gdshader,.gdshaderinc'
export const folders={tscn:'scenes',tres:'resources',anim:'animations',gdshader:'shaders',gdshaderinc:'shaders'}
export const suffix=p=>p.slice(p.lastIndexOf('.')+1).toLowerCase()
export const extension=p=>p.slice(p.lastIndexOf('.'))
export const projectName=name=>name.replace(/\.anim$/i,'.tres')
export const keyFor=p=>p.normalize('NFC').toLowerCase()
const badName=/[\\/:*?"<>|\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u
const reserved=/^(?:aux|prn|con|nul|com[0-9¹²³]|lpt[0-9¹²³]|bin|obj|node_modules|build|dist|packages|artifacts|cache|vendor)(?: *\.|$)/i
export function validFile(name){
 return typeof name==='string'&&!!name&&name.length<=160&&!badName.test(name)&&!reserved.test(name)&&
   !/^[. ]|[. ]$/.test(name)&&name.isWellFormed()&&!/(?:^|[._-])(?:client[_-]?secret|secrets?|credentials?|auth|tokens?|api[_-]?keys?|private[_-]?keys?|passwords?|keystore)(?:[._-]|$)/i.test(name)
}
export function suggestedName(original){
 const ext=extension(original)
 let stem=original.slice(0,-ext.length).normalize('NFC').replace(/[\\/:*?"<>|\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/gu,'_').replace(/^[. ]+|[. ]+$/g,'')
 if(reserved.test(stem+ext))stem='_'+stem
 stem=Array.from(stem).slice(0,72).join('')
 return validFile(stem+ext)?stem+ext:'media'+ext
}
export function defaultCategory(filename,tab){
 if(isAudio(filename))return tab==='sfx'?'sfx':'music'
 if(isPicture(filename))return pictureKinds.includes(tab)?tab:'images'
 if(isGodot(filename))return 'scene'
 return ''
}
export function folderFor(filename,category){
 if(isAudio(filename)){
  if(!['music','sfx'].includes(category))throw Error('音频分类仅限音乐或音效。')
  return 'audio/'+category
 }
 if(isGodot(filename)){
  if(category!=='scene')throw Error('请选择 Godot 场景与资源分类。')
  return folders[suffix(filename)]
 }
 if(!isPicture(filename))throw Error(unsupported(filename))
 if(!pictureKinds.includes(category))throw Error('请选择有效的图片分类。')
 return 'images'+(category==='images'?'':'/'+category)
}
export function folderChoice(file,folder,mod,tab){
 const fallback={category:defaultCategory(file,tab),subfolder:''}
 if(!folder||!folder.startsWith(mod+'/'))return fallback
 const [,base,...parts]=folder.split('/')
 if(isPicture(file)&&base==='images'){
   const category=pictureKinds.includes(parts[0])&&parts[0]!=='images'?parts.shift():'images'
   return {category,subfolder:parts.join('/')}
 }
 if(isAudio(file)&&base==='audio'&&['music','sfx'].includes(parts[0]))return {category:parts[0],subfolder:parts.slice(1).join('/')}
 if(isGodot(file)&&folders[suffix(file)]===base)return {category:'scene',subfolder:parts.join('/')}
 return fallback
}
export function unsupported(name){
 const ext=suffix(name)
 if(['scn','res'].includes(ext))return '二进制场景与资源请在 Godot 中另存为 .tscn 或 .tres 文本文件。'
 if(['gd','cs','dll','exe','godot','pck','gdextension','import','uid','ctex'].includes(ext))return '请选原始素材，不导入脚本、工程配置、导出包或 Godot 缓存文件。'
 if(['m4a','flac','aac','wma','opus','aiff','mp4'].includes(ext))return '请先将音频转换为 MP3、Ogg Vorbis 或 PCM WAV，不能只改扩展名。'
 return '暂不支持该格式，请选择图片、音频或 Godot 文本资源。'
}
export function freshName(name,exists){
 const ext=extension(name),base=name.slice(0,-ext.length)
 let next=name
 for(let n=2;exists(next);n++)next=base+'_'+n+ext
 return next
}
