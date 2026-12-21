// Static Godot text and decompiled C# references. No filesystem reads or engine loads.
const leafTypes = [
 ['贴图', /\.(?:png|jpe?g|webp|svg|exr|bmp|tga|hdr|dds|ico|ktx|tpsheet)$/i],
 ['音频', /\.(?:ogg|mp3|wav|bank|flac|opus)$/i],
 ['字体', /\.(?:ttf|otf|woff2?|fnt|font)$/i],
 ['Spine', /\.(?:atlas|skel|spine-json|spine-binary)$|^project\/animations\/.*\.json$/i],
 ['动画', /\.(?:anim|animation)$/i],
 ['材质', /\.(?:material|mat)$/i],
 ['模型', /\.(?:gltf|glb|obj|fbx|mesh)$/i],
 ['着色器', /\.(?:gdshader|gdshaderinc|shader)$/i],
 ['脚本', /\.gd$/i],
 ['其他资源', /\.(?:res|scn|theme)$/i],
]
const base = path => path.slice(path.lastIndexOf('/') + 1)
const category = type =>
 /PackedScene/.test(type) ? '场景' :
 /Spine/.test(type) ? 'Spine' :
 /Material/.test(type) ? '材质' :
 /Shader/.test(type) ? '着色器' :
 /Font/.test(type) ? '字体' :
 /Texture|Image/.test(type) ? '贴图' :
 /Script/.test(type) ? '脚本' :
 /Audio/.test(type) ? '音频' :
 /Animation|SpriteFrames/.test(type) ? '动画' :
 /Mesh/.test(type) ? '模型' : '其他资源'

function attributes(line) {
 const fields = Object.create(null)
 for (const [,key,quoted,plain] of line.matchAll(/(\w+)\s*=\s*(?:"((?:\\.|[^"\\])*)"|([^\s\]]+))/g))
  fields[key] = quoted?.replace(/\\(["\\])/g,'$1') ?? plain
 return fields
}

function projectPath(from, raw) {
 if (!raw || /^(?:\/|[a-z]:|uid:)|\\/.test(raw)) return null
 const rooted = raw.startsWith('res://')
 const parts = rooted ? ['project'] : from.split('/').slice(0,-1)
 for (const part of (rooted ? raw.slice(6) : raw).split('/')) {
  if (!part || part === '.') continue
  if (part === '..') {
   if (parts.length < 2) return null
   parts.pop()
  } else parts.push(part)
 }
 return parts.join('/')
}

function unique(map,key,value) {
 if (key) map.set(key, map.has(key) && map.get(key) !== value ? null : value)
}

// Keep line offsets intact when excluding comments from code and shader directives.
function codeLines(text) {
 return text.replace(/"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|\/\/[^\n]*|\/\*[\s\S]*?\*\//g,
  part => part.startsWith('/') ? part.replace(/[^\n]/g,' ') : part).split('\n')
}

function readCode(file, scripts, scriptLines, references) {
 if (!/res:\/\/|uid:\/\/|SceneHelper/.test(file.text)) return
 codeLines(file.text).forEach((source,i) => {
  const line = i+1, path = file.path
  for (const [_,raw] of source.matchAll(/\[\s*ScriptPath\s*\(\s*"(res:\/\/[^"]+)"/g)) {
   unique(scripts, projectPath('',raw), path)
   scriptLines.set(path,line)
  }
  if (/\[\s*ScriptPath\s*\(/.test(source)) return
  for (const m of source.matchAll(/\bSceneHelper\.(?:GetScenePath|Instantiate(?:<[^>]+>)?)\s*\(\s*(?:"([^"]+)"\s*\))?/g)) {
   const raw = m[1] ? 'res://scenes/'+m[1].replace(/^\//,'')+'.tscn' : ''
   references.push({path,line,raw,label:'SceneHelper',dynamic:!raw})
  }
  for (const m of source.matchAll(/"((?:res|uid):\/\/[^"]*)"/g)) {
   const raw=m[1]
   const dynamic = /[{}]|\/$/.test(raw) || /^\s*\+/.test(source.slice(m.index+m[0].length))
   references.push({path,line,raw,label:'C# 字符串',dynamic})
  }
 })
}

function parseGodot(file,row,dependency,stats) {
 const externals = new Map(), locals = new Map()
 let root='', owner='', property='', nodes=0
 const here = (line,label) => row.links.push({path:file.path,line,label})
 file.text.split('\n').forEach((source,i) => {
  const line=i+1, text=source.trim()
  if (!text || text.startsWith(';') || text.startsWith('#')) return
  const tag = /^\[(\w+)(?:\s|\])/.exec(text)?.[1]
  if (tag) {
   const a=attributes(text)
   if (tag === 'gd_scene' || tag === 'gd_resource') return
   property=''
   if (tag === 'ext_resource') {
    stats.externals++
    const target = dependency(row,line,a.path,a.uid,(a.type || 'Resource')+' #'+a.id)
    if (target) stats.resolvedExternals++
    externals.set(a.id, (target?.name || a.path || a.uid || '未解析')+' #'+a.id)
    return
   }
   if (tag === 'node') {
    nodes++
    const parent=a.parent && a.parent!=='.' ? a.parent : ''
    owner=[root,parent,a.name].filter(Boolean).join('/')
    if (!root) root=a.name
    here(line,'节点 '+owner+' · '+(a.type || (a.instance ? '场景实例' : '继承节点')))
    property='instance'
   } else if (tag === 'sub_resource') {
    owner=(a.type || 'Resource')+' #'+a.id
    locals.set(a.id,owner)
    stats.subresources++
    here(line,'内嵌 '+owner)
   } else {
    owner=tag==='resource' ? row.name : ''
   }
  }
  const key=/^([^=\s]+)\s*=/.exec(text)?.[1]
  if (key) property=key
  if (!/Resource|NodePath|res:\/\/|uid:\/\//.test(text)) return
  const context = [owner,property].filter(Boolean).join(' · ')
  // Match full strings and comments too, so their contents cannot produce fake uses.
  for (const m of text.matchAll(/;.*|\b(ExtResource|SubResource|NodePath)\s*\(\s*(?:"((?:\\.|[^"\\])*)"|(\d+))\s*\)|"((?:\\.|[^"\\])*)"/g)) {
   const [,kind,quoted,number,raw]=m
   if (kind) {
    const id=quoted ?? number
    if (kind==='NodePath' && !id) continue
    const value=kind==='NodePath' ? id : (kind==='ExtResource' ? externals : locals).get(id)
    if (!value) stats.brokenIds++
    here(line,context+' → '+(value || '未解析 '+kind+' #'+id))
   } else if (/^(?:res|uid):\/\//.test(raw)) {
    dependency(row,line,raw,null,raw.startsWith('uid://') ? 'UID 引用' : '路径字符串')
   }
  }
 })
 stats.nodes+=nodes
 return root ? root+' · '+nodes+' 个节点' : ''
}

export function indexScenes(files,allPaths) {
 const byPath=new Map(), scripts=new Map(), scriptLines=new Map(), uids=new Map(), refs=[]
 const stats={scenes:0,resources:0,shaders:0,nodes:0,subresources:0,externals:0,resolvedExternals:0,resolved:0,
  missing:0,unresolvedUids:0,brokenIds:0,scripts:0,codeReferences:0,dynamic:0,leaves:0}
 const paths=new Set(allPaths.filter(path => !/(^|\/)\.(?:godot|import|autoconverted)(\/|$)|\.(?:import|uid)$/i.test(path)))
 const make=(path,group,detail,line=1)=>{
  if (!byPath.has(path)) byPath.set(path,{id:'scene:'+path,name:base(path),group,detail,path,line,links:[]})
  return byPath.get(path)
 }
 const sources=[]
 for (const file of files) {
  const {path,text}=file
  if (/^code\/.*\.cs$/i.test(path)) {
   readCode(file,scripts,scriptLines,refs)
   continue
  }
  if (!paths.has(path) || !/^project\/.*\.(?:tscn|tres|gdshader)$/i.test(path)) continue
  const scene=/\.tscn$/i.test(path), shader=/\.gdshader$/i.test(path)
  const header=shader ? null : /^[\t \uFEFF]*\[gd_(?:resource|scene)\b[^\n]*/m.exec(text)
  const fields=header ? attributes(header[0]) : {}
  const line=header?.index ? text.slice(0,header.index).split('\n').length : 1
  const type=scene ? 'PackedScene' : shader ? 'Shader' : fields.type || 'Resource'
  const row=make(path,category(type),'类型 '+type,line)
  unique(uids,fields.uid,path)
  stats[scene?'scenes':shader?'shaders':'resources']++
  sources.push({file,row,shader})
 }
 // Restored metadata can contain just a UID. Accept an alias only when every
 // available declaration agrees on the path, including the resource's own header.
 for (const {file,shader} of sources) {
  if (shader) continue
  for (const [declaration] of file.text.matchAll(/^[ \t]*\[ext_resource\b[^\n]*/gm)) {
   const a=attributes(declaration)
   const path=projectPath(file.path,a.path)
   if (a.uid && path && (paths.has(path) || scripts.has(path))) unique(uids,a.uid,path)
  }
 }
 for (const path of paths) {
  if (!path.startsWith('project/') || byPath.has(path)) continue
  const group=leafTypes.find(([,pattern])=>pattern.test(path))?.[0]
  if (group) make(path,group,'资源文件')
 }

 for (const [path,line] of scriptLines) make(path,'脚本','C# ScriptPath',line)

 function resolve(from,raw,uid) {
  const path=projectPath(from,raw)
  const id=raw?.startsWith('uid://') ? raw : uid
  if (scripts.get(path)) return scripts.get(path)
  if (paths.has(path)) return path
  const alias=uids.get(id)
  return scripts.get(alias) || (paths.has(alias) ? alias : null)
 }
 function dependency(row,line,raw,uid,type) {
  const path=resolve(row.path,raw,uid)
  if (!path) {
   const uidOnly=!raw && uid || raw?.startsWith('uid://')
   stats[uidOnly?'unresolvedUids':'missing']++
   row.links.push({path:row.path,line,label:(uidOnly?'UID 未解析 ':'缺失 ')+(raw || uid || type)})
   return
  }
  stats.resolved++
  const target=make(path,category(type),'类型 '+type,scriptLines.get(path))
  const label=target.group+' · '+type
  row.links.push({path,line:target.line,label:label+' → '+target.name+' · 声明行 '+line})
  target.links.push({path:row.path,line,label:'引用自 '+row.name+' · '+type})
  return target
 }
 for (const {file,row,shader} of sources) {
  if (shader) {
   codeLines(file.text).forEach((text,i)=>{
    const include=/^\s*#\s*include\s+"([^"]+)"/.exec(text)
    if (include) dependency(row,i+1,include[1],null,'Shader #include')
   })
  } else {
   const root=parseGodot(file,row,dependency,stats)
   if (root) row.detail=root
  }
 }
 for (const {path,line,raw,label,dynamic} of refs) {
  const target=dynamic ? null : resolve(path,raw)
  if (!target) {
   if (!dynamic && raw.startsWith('res://') && !base(raw).includes('.')) continue // Directory literal
   const uid=raw.startsWith('uid://')
   stats[dynamic?'dynamic':uid?'unresolvedUids':'missing']++
   const reason=dynamic?'动态路径或前缀':uid?'UID 未解析':'缺失'
   const source=make(path,'待核对','C# 路径待核对',line)
   if (source.group==='脚本' && !source.detail.includes('待核对')) source.detail+=' · 存在待核对路径'
   source.links.push({path,line,label:reason+' · '+label+' '+raw})
   continue
  }
  stats.codeReferences++
  const dest=make(target,'其他资源','代码路径')
  dest.links.push({path,line,label:label+' · '+base(path)})
  const source=make(path,'脚本','C# 资源引用',line)
  if (source.group==='待核对') {
   source.group='脚本'
   source.detail='C# 资源引用 · 存在待核对路径'
  }
  source.links.push({path:target,line:dest.line,label:label+' → '+dest.name+' · 行 '+line})
 }
 const rows=[...byPath.values()]
 for (const row of rows) {
  if (row.links.length===0) row.detail+=' · 未发现静态引用'
 }
 stats.scripts=rows.filter(row=>row.group==='脚本').length
 stats.leaves=rows.length-sources.length-rows.filter(row=>row.group==='待核对').length
 const warnings=['静态引用仅覆盖场景和资源文本、着色器 include、C# 路径字面量和 SceneHelper 字符串参数。动态加载、继承后的完整节点树及运行时效果需另行验证。']
 if (stats.dynamic) warnings.push(stats.dynamic+' 处动态路径或前缀未绑定到具体文件。')
 if (stats.unresolvedUids) warnings.push(stats.unresolvedUids+' 处仅有 UID 的引用没有唯一目标。')
 if (stats.missing || stats.brokenIds) warnings.push('未找到 '+stats.missing+' 个文件引用和 '+stats.brokenIds+' 个文件内资源编号的目标。')
 return {rows,stats,warnings}
}
