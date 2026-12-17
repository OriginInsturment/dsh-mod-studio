export const layoutKinds={
 characters:'角色',cards:'卡牌',powers:'状态',relics:'遗物',potions:'药水',events:'事件',enchantments:'附魔',ancients:'先古',monsters:'怪物',orbs:'充能球',keywords:'词条',dynamicVars:'动态变量',pools:'池',enums:'枚举',mechanisms:'机制',ui:'界面',patches:'补丁',persistence:'存档',effects:'特效',utils:'工具',images:'图片',scenes:'场景',audio:'音频',localization:'本地化'
}
export const templates={minimal:'极简',standard:'通用角色',classified:'分类角色',complex:'复杂机制'}
export function layoutDefaults(type='standard'){
 const modules={}
 for(const key of Object.keys(layoutKinds)){
  const resource=['images','scenes','audio','localization'].includes(key)
  const core=['characters','cards','powers','relics'].includes(key)
  const folder=key==='ui'?'UI':key[0].toUpperCase()+key.slice(1)
  const dir=resource?key:'Scripts/'+(type==='complex'&&(core||key==='mechanisms')?'Core/':'')+folder
  const mode=type!=='minimal'&&core||type==='complex'&&key==='mechanisms'||['images','localization'].includes(key)?'pre':'auto'
  modules[key]={dir,mode,ns:''}
 }
 return {type,modules}
}
export function validateLayout(value){
 if(value==null)return null
 if(!Object.hasOwn(templates,value.type)||!value.modules)throw Error('未知工程模板')
 const layout=layoutDefaults(value.type)
 for(const key of Object.keys(layoutKinds)){
  const {dir,mode,ns}=value.modules[key]||{}
  const resource=!layout.modules[key].dir.startsWith('Scripts/')
  if(typeof dir!=='string'||dir.length>150||!(resource?/^[A-Za-z_]\w*(\/[A-Za-z_]\w*){0,4}$/:/^Scripts(\/[A-Za-z_]\w*){1,5}$/).test(dir)||dir.split('/').some(x=>/^(con|prn|nul|aux|com[1-9]|lpt[1-9])$/i.test(x)))throw Error(layoutKinds[key]+'的目录格式无效，请使用英文标识符子目录。')
  if(typeof ns!=='string'||ns.length>150||ns&&!/^[A-Za-z_]\w*(\.[A-Za-z_]\w*)*$/.test(ns))throw Error(layoutKinds[key]+'的命名空间格式无效。')
  if(!['pre','auto','off'].includes(mode))throw Error('无效的目录策略')
  if(['localization','images'].includes(key)&&(mode!=='pre'||dir!==key))throw Error('基础资源路径由框架固定。')
  layout.modules[key]={dir,mode,ns}
 }
 return layout
}
function layoutHelpers(){
 return 'const layoutKinds='+JSON.stringify(layoutKinds)+';const templates='+JSON.stringify(templates)+';\n'+layoutDefaults.toString()+'\n'+validateLayout.toString()+'\n'
}
function patch(source,from,to){
 if(source.split(from).length!==2)throw Error('工程模板接入位置有变化：'+from)
 return source.replace(from,()=>to)
}
export function transformScaffold(source){
 return layoutHelpers()+patch(source,'    await writeFiles(temporary, files)',`    const layout=validateLayout(input.layout)
    if(layout){
      files['.modstudio/layout.json']=JSON.stringify(layout,null,2)+'\\n'
      for(const [kind,setting] of Object.entries(layout.modules)){
        if(setting.mode!=='pre')continue
        const group=setting.dir.startsWith('Scripts/')?setting.dir:modId+'/'+setting.dir
        await fs.mkdir(path.join(temporary,group),{recursive:true})
        if(kind==='cards'&&layout.type==='classified')for(const sub of ['Basic','Common','Uncommon','Rare','Special'])await fs.mkdir(path.join(temporary,group,sub),{recursive:true})
      }
    }
    await writeFiles(temporary, files)`)
}
function layoutTarget(project,kind,filename,card,scan){
 const item=project?.layout?.modules?.[kind]
 let dir=item?.dir||GENERATED_DIRS[kind]
 const existing=item&&(scan||project.layoutScan)?.items?.find(x=>x.isGenerated&&x.className+'.cs'===filename&&x.file.startsWith('Scripts/')&&x.file.endsWith('/'+filename))
 if(existing){
  project.layoutTargets?.set(existing.file,{kind,ns:existing.namespace})
  return existing.file
 }
 if(kind==='cards'&&project?.layout?.type==='classified'){
  const rarity=card?.rarity||'Common'
  dir+='/'+(['Basic','Common','Uncommon','Rare'].includes(rarity)?rarity:'Special')
 }
 const relative=dir+'/'+filename
 project?.layoutTargets?.set(relative,{kind,ns:item?.ns})
 return relative
}
function applyLayout(project,files){
 if(!project.layout)return
 const spaces=new Set()
 for(const [file,text] of files){
  const {kind,ns}=project.layoutTargets.get(file)||{}
  if(project.layout.modules[kind]?.mode==='off')throw Error(layoutKinds[kind]+'已停用，请先启用该生成目录。')
  if(!ns||text.includes('namespace '+ns+';'))continue
  files.set(file,text.replace(/^namespace [\w.]+;/m,'namespace '+ns+';'))
  spaces.add(ns)
  spaces.add(project.namespace)
 }
 if(spaces.size)for(const [file,text] of files){
  const imports=[...spaces].filter(ns=>!text.includes('namespace '+ns+';')&&!text.includes('using '+ns+';'))
  if(imports.length)files.set(file,text.replace(/^namespace /m,imports.map(ns=>'using '+ns+';').join('\n')+'\nnamespace '))
 }
}
export function transformProjectLayout(source){
 let s=source
 s=patch(s,'project = { ...project, hoverTipFields: new Map() }','project = { ...project, layoutScan:scan,layoutTargets:new Map(), hoverTipFields: new Map() }')
 s=s.replaceAll('deletionScope(project, {','deletionScope({...project,layoutScan:scan}, {')
 s=patch(s,'async function createPool(input = {}) {',"async function createPool(input = {}) {\n    if(project?.layout?.modules.pools.mode==='off')throw Error('池目录已停用。')")
 s=patch(s,'const relative = await writeQuickFile(project.root, generatedPath(', "if(project.layout?.modules.enums.mode==='off')throw Error('枚举目录已停用。')\n              const relative = await writeQuickFile(project.root, generatedPath(")
 s=patch(s,'const directory = input.directory ??', "if(project.layout?.modules.mechanisms.mode==='off')throw Error('机制目录已停用。')\n    const directory = input.directory ??")
 s=patch(s,'    namespace,\n    version: modJson',`    namespace,
    layout: validateLayout(await readJsonObject(await safeProjectPath(root,'.modstudio/layout.json'), null)),
    version: modJson`)
 s=s.replaceAll('generatedPath(', 'generatedPath(project, ')
 s=patch(s,'function generatedPath(project, kind, ...segments) {\n  return [GENERATED_DIRS[kind], ...segments].join(\'/\')\n}', 'const generatedPath=layoutTarget')
 s=s.replaceAll('characterOutputs(', 'characterOutputs(project, ')
 s=patch(s,'function preserveCharacterAliases(previous, next, manifest)', 'function preserveCharacterAliases(previous, next, manifest, project)')
 s=patch(s,'preserveCharacterAliases(drafts, next, manifest)', 'preserveCharacterAliases(drafts, next, manifest, project)')
 s=patch(s,"generatedPath(project, 'cards', \`${card.className}.cs\`)", "generatedPath(project, 'cards', \`${card.className}.cs\`, card, scan)")
 s=patch(s,"generatedPath(project, 'cards', card.className + '.cs')","generatedPath(project, 'cards', card.className + '.cs',card,scan)")
 s=patch(s,'  const templates=legacyTemplates.get(scan?.items)','  applyLayout(project,files)\n  const templates=legacyTemplates.get(scan?.items)')
 s=patch(s,'input.directory ?? GENERATED_DIRS.mechanisms','input.directory ?? project.layout?.modules.mechanisms.dir ?? GENERATED_DIRS.mechanisms')
 s=patch(s,'input.namespace || project.namespace || project.modId','input.namespace || project.layout?.modules.mechanisms.ns || project.namespace || project.modId')
 return layoutHelpers()+layoutTarget.toString()+'\n'+applyLayout.toString()+'\n'+s
}
