// Read text only. This routine deliberately does not instantiate a scene or
// resolve inherited node trees, scripts or arbitrary resource paths.
const attr=(line,key)=>line.match(new RegExp('(?:^|\\s)'+key+'\\s*=\\s*"([^"]*)"'))?.[1]
const extId=s=>s?.match(/ExtResource\(\s*"([^"]+)"\s*\)/)?.[1]
const allowed=/^[^\x00-\x1f\\:]+$/
const trim=s=>String(s||'').slice(0,130)
export function energyScene(text,filename){
 const refs=new Map(),nodes=[]
 let current=null
 const lines=text.split(/\r?\n/)
 for(let i=0;i<lines.length;i++){
  const line=lines[i].trim()
  if(line.startsWith('[')){
   current=null
   if(line.startsWith('[ext_resource ')){
    const id=attr(line,'id'),path=attr(line,'path')
    if(id&&path?.startsWith('res://')&&allowed.test(path.slice(6))&&!path.slice(6).split('/').some(p=>['','.','..'].includes(p)))refs.set(id,path.slice(6))
   }
   if(line.startsWith('[node ')){
    if(nodes.length>5000)return null
    const name=attr(line,'name')||'',parent=attr(line,'parent')
    current={name,parent,type:attr(line,'type'),line:i+1,instance:extId(line),vars:Object.create(null)}
    nodes.push(current)
   }
  }else if(current){
   const m=line.match(/^(\w+|theme_override_font_sizes\/font_size)\s*=\s*(.*)$/)
   if(m)current.vars[m[1]]=m[2]
  }
 }
 const root=nodes[0]
 if(!root)return null
 const script=refs.get(extId(root.vars.script))
 const identity=[filename?.split('/').at(-1),root.name,script?.split('/').at(-1)].join(' ')
 if(/star[_ -]?counter|星星计数/i.test(identity)||!/energy[_ -]?counter|能量表盘/i.test(identity))return null
 const requirements=['Label','Layers','RotationLayers','EnergyVfxBack','EnergyVfxFront']
 const checks=requirements.map(name=>{
  const unique=name!=='Label'
  const found=nodes.filter(n=>n.name===name&&(unique||n.parent==='.'))
  const active=unique?found.filter(n=>n.vars.unique_name_in_owner==='true'):found
  const n=active[0]||found[0]
  let issue=!n?'未见显式节点':!active.length?'未声明唯一名称':active.length>1?'多处同名':''
  if(!issue&&name==='Label'&&!/\/MegaLabel\.cs$/i.test(refs.get(extId(n.vars.script))||''))issue='需确认 MegaLabel 脚本'
  if(!issue&&['Layers','RotationLayers'].includes(name)&&n.type!=='Control')issue='核对 Control 类型'
  if(!issue&&name.startsWith('EnergyVfx')&&!n.instance&&!n.vars.script)issue='需确认粒子容器'
  return {name:(unique?'%':'')+name,line:n?.line,issue,kind:trim(n?.type||refs.get(n?.instance)?.split('/').pop()||'')}
 })
 const matches=nodes.filter(n=>n.name==='RotationLayers'&&n.vars.unique_name_in_owner==='true')
 const rotation=matches.length===1?matches[0]:null
 const parent=rotation&&(rotation.parent==='.'?'':rotation.parent+'/')+rotation.name
 const rotating=rotation?nodes.filter(n=>n.parent===parent):[]
 const layers=[]
 for(const n of nodes){
  const index=rotating.indexOf(n)
  if(index<0&&!n.vars.texture)continue
  const file=refs.get(extId(n.vars.texture))
  layers.push({name:trim(n.name),line:n.line,index:index<0?null:index,texture:trim(file?.split('/').pop()),pivot:trim(n.vars.pivot_offset),
    issue:index>=0&&!['Control','TextureRect','ColorRect','Panel','Label','NinePatchRect'].includes(n.type)?'核对 Control 类型':''})
 }
 const label=nodes.find(n=>n.name==='Label'&&n.parent==='.')
 return {name:trim(root.name),script:trim(script?.split('/').pop()),inherited:!!root.instance,checks,
  layers:layers.slice(0,64),count:layers.length,rotating:rotating.length,
  font:trim(label?.vars['theme_override_font_sizes/font_size']),min:trim(label?.vars.MinFontSize),max:trim(label?.vars.MaxFontSize)}
}

export function energyRules(source){
 if(!source)return null
 const refs=[],lines=source.text.split('\n')
 function ref(label,expression){
  const idx=lines.findIndex(l=>expression.test(l))
  if(idx>=0)refs.push({label,path:source.path,line:idx+1})
  return idx>=0?lines[idx]:''
 }
 ref('由角色场景创建',/GetScene\(player\.Character\.EnergyCounterPath\)/)
 ref('表盘节点',/_label = GetNode<MegaLabel>/)
 ref('数值与上限',/_label\.SetTextAutoSize/)
 ref('零能量文字色',/FontColor.*Energy == 0.*StsColors\.red.*StsColors\.cream/)
 ref('数字描边',/FontOutlineColor.*Energy == 0/)
 ref('暗化材质',/Energy == 0.*energy_orb_dark\.tres/)
 ref('能量增加时重启特效',/if \(oldEnergy < newEnergy\)/)
 const rate=ref('旋转基速',/float num = .*Energy == 0/).match(/Energy == 0\)\s*\?\s*(\d+)f\s*:\s*(\d+)f/)
 const linear=ref('逐层倍速',/_rotationLayers\.GetChild<Control>\(i\)\.RotationDegrees \+= .*delta \* num \* .*?\(i \+ 1\)/)
 return {refs,...(rate&&linear?{zero:+rate[1],normal:+rate[2]}:{})}
}
