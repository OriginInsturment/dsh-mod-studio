import {useState,useEffect,useLayoutEffect,useRef} from 'react'
import {h,hint,btn} from './design-ui.mjs'
import {PI} from './prototype.mjs'
import {names} from './design-model.mjs'
import {EntryEditor,DesignCopy,entryCall} from './entry-editor.mjs'

// Keep the selected ref (not the current list row) throughout preview, save and
// undo: changing the source paragraph invalidates the row in the verified list.
export function entityEdits(open,entry,design){
  return {entry,excerpt:design?.excerpt,
    editSource:ref=>open({mode:'source',entry:ref,design}),
    editDesign:ref=>open({mode:'design',entry:{...ref,file:undefined},design}),
    copy:()=>open({mode:'copy',entry,design})}
}
const sections={
  ancient:[['出现条件','出现条件','出现率与次数'],['选项池','选项池与权重','遗物奖励'],['对话','首次对话','再次对话','角色专属对话']],
  monster:[['生命与进阶','生命与进阶','招式与伤害'],['行动循环','行动循环','遭遇与章节'],['规则','关联规则']],
  monsterRule:[['适用范围','适用对象','例外与限制'],['通用规则','规则','取值']],
  orb:[['被动','被动时机','被动效果与数值'],['激发','激发效果与数值','集中影响'],['获得方式','引导来源','加入随机球池']],
  mechanism:[['触发条件','触发条件','执行时机'],['机制规则','规则','影响对象','例外与限制','关联内容']]
}
const icons={ancient:'ancient',monster:'monster',monsterRule:'scroll',orb:'orb',mechanism:'code'}
const safeFields=fields=>fields.filter(f=>!f.readOnly&&f.value!=null&&
  (f.key.startsWith('locale:')&&typeof f.value==='string'||f.type==='number'&&Number.isFinite(f.value)))
export function copyText(entry,fields){
  const lines=safeFields(fields).map(f=>f.label+'：'+f.value)
  const prompts=sections[entry.kind].flatMap(([, ...labels])=>labels.map(label=>label+'：'))
  return ['## '+names[entry.kind],'### '+entry.name,...(lines.length?lines:prompts)].join('\n')
}
function SourceCopy({ctx,entry,close,renderPage}){
  const [result,set]=useState(null)
  useEffect(()=>{
    let live=true
    entryCall(ctx,entry,'entry-read',{mode:'source'}).then(
      data=>{if(live)set(data)},()=>{if(live)set({fields:[]})})
    return ()=>{live=false}
  },[])
  if(!result)return h('div',{role:'status'},btn('← 返回库',close),' 正在核对可带入的文案与数值…')
  const fields=safeFields(result.fields||[])
  return h(DesignCopy,{ctx,entry,close,excerpt:copyText(entry,fields),
    renderPage:props=>renderPage({...props,fields,missing:!fields.length})})
}
export function EntityEntry({ctx,entry,mode,design,close}){
  const excerpt=design?.excerpt
  const renderPage=props=>h(EntityEntryPage,{...props,mode,entry,excerpt,design})
  const props={ctx,entry,close,renderPage}
  if(mode!=='copy')return h(EntryEditor,{...props,mode,type:names[entry.kind]})
  if(!excerpt&&entry.file)return h(SourceCopy,props)
  return h(DesignCopy,{...props,excerpt:excerpt||copyText(entry,[])})
}

// Structured controls edit a single exact line of the same paragraph, never
// serialize the recognition result. A verified excerpt can end mid-line:
// appending here could join its suffix or leave the old excerpt valid.
export function designLine(content,label,{copy=false}={}){
  const pattern=new RegExp('^([ \\t]*(?:[-*] )?'+label+'[ \\t]*[：:][ \\t]*)(.*)$','gm')
  const matched=[...content.matchAll(pattern)]
  if(matched.length>1)return null
  if(!matched.length&&!copy)return undefined
  const newline=content.match(/\r?\n/)?.[0]||'\n'
  if(!matched.length)return {value:'',replace:value=>content+(!content||content.endsWith('\n')?'':newline)+label+'：'+value}
  const match=matched[0],start=match.index+match[1].length
  return {value:match[2],replace:value=>content.slice(0,start)+value+content.slice(start+match[2].length)}
}
const block=(label,...nodes)=>h('section',{className:'ee-block ms2-section',key:label},
  h('div',{className:'ms2-sectionTitle'},label),...nodes)
const text=(value)=>h('div',{className:'ee-text'},value)
function control(f,value,change,disabled){
  const props={'data-entry-field':f.key,'aria-label':f.label,className:'ms2-input'+(f.type==='textarea'?' ms2-textarea':''),value:value??'',disabled,onChange:e=>change(e.target.value)}
  return h('label',{key:f.key,className:'ee-field ms2-field'},h('span',{className:'ms2-label'},f.label),
    f.readOnly?text((f.value??'未知')+' · 只读 · '+(f.reason||'无法证明唯一归属')):
    f.type==='textarea'?h('textarea',{...props,rows:f.key==='content'?9:4}):
    f.type==='select'?h('select',props,...f.options.map(v=>h('option',{key:v,value:v},v))):
    h('input',{...props,type:f.type==='number'?'number':'text'}),
    f.file&&hint([f.file,f.line&&'第 '+f.line+' 行',!f.readOnly&&f.reason].filter(Boolean).join(' · ')))
}
function sourceGroup(kind,key){
  if(key.startsWith('locale:'))return key.includes('.dialogues.')?'对话':'名称与说明'
  if(kind==='orb')return key==='PassiveVal'?'被动':'激发'
  return {monster:'生命与进阶',monsterRule:'通用规则',mechanism:'机制参数',ancient:'选项池'}[kind]
}
function sourceControls(kind,fields,values,update,disabled){
  const groups=new Map()
  for(const f of fields){
    const group=sourceGroup(kind,f.key)
    if(!groups.has(group))groups.set(group,[])
    groups.get(group).push(control(f,values[f.key]??f.value,v=>update(f.key,v),disabled))
  }
  return Array.from(groups,([name,items])=>block(name,...items))
}
function designControls(kind,body,content,write,copy,value,change,disabled){
  if(!body)return []
  return [
    block(copy?'独立设计文档':'设计原文',
      copy&&control({label:'标题',key:'title'},value.title,title=>change({title}),disabled),
      control(body,content,write,disabled),
      hint(copy?'下方字段直接修改正文中的同名行。空白项仅在填写后追加，其他文字保持原样。':
        '下方字段只修改原段落中已有且唯一的同名行。新增字段或调整重复项，请在设计文档的完整正文中编辑。')),
    ...sections[kind].map(([title,...labels])=>{
      const controls=[],manual=[]
      for(const label of labels){
        const field=designLine(content,label,{copy})
        const original=copy||body.value===content?field:designLine(body.value,label)
        if(field&&original)controls.push(control({label,key:'line:'+label},field.value,v=>write(field.replace(v)),disabled))
        else manual.push(label)
      }
      return block(title,...controls,manual.length>0&&hint('在正文中编辑：'+manual.join('、')))
    })
  ]
}
const rows=(fields,values)=>fields.map(f=>h('div',{key:f.key,className:'ee-row'},h('span',null,f.label),text((f.readOnly?f.value:values[f.key]??f.value)??'未识别')))
const detailLabels={
  ancient:{acts:'出现幕',visits:'出现次数',pools:'选项池',dialogues:'对话'},
  monster:{tiers:'生命与进阶',moves:'行动循环',encounters:'遭遇'},
  monsterRule:{appliesTo:'适用对象',values:'取值'},
  orb:{passive:'被动',evoke:'激发',channels:'引导来源',randomPool:'随机球池'},
  mechanism:{trigger:'触发条件',timing:'执行时机',effect:'效果',rules:'规则'}
}
const parts={name:'名称',weight:'权重',relics:'奖励',drawRule:'抽取规则',character:'角色',group:'情形',lines:'行数',
  hp:'生命',damage:'伤害',hits:'次数',intent:'意图',next:'后续',act:'幕',others:'同场',timing:'时机',
  effect:'效果',value:'数值',focus:'受集中影响',kind:'类型',count:'数量'}
function describe(value,depth=0){
  if(depth>3||value==null)return ''
  if(Array.isArray(value))return value.map(item=>describe(item,depth+1)).join('、')
  if(typeof value==='object')return Object.entries(value).map(([k,v])=>
    (Object.hasOwn(parts,k)?parts[k]:k)+' '+describe(v,depth+1)).join(' · ')
  return typeof value==='boolean'?value?'是':'否':String(value)
}
function evidence(kind,details){
  if(!details)return null
  const list=Object.entries(detailLabels[kind]).map(([key,label])=>({key,label,value:describe(details[key])})).filter(row=>row.value)
  return list.length?block('原识别属性 · 仅供核对',rows(list,{})):null
}
export function EntityEntryPage({entry,mode,excerpt,design,fields=[],values={},update,value,change,status,actions,diff,disabled,missing}){
  const {kind,name}=entry,type=names[kind],copy=mode==='copy',source=mode==='source'
  const anchor=useRef(null)
  useLayoutEffect(()=>{anchor.current?.closest('main')?.scrollTo(0,0)},[diff])
  const body=copy?{key:'content',type:'textarea',label:'正文'}:fields.find(f=>f.key==='content')
  const content=copy?value.content:values.content??body?.value??''
  const write=content=>copy?change({content}):update('content',content)
  const controls=source?sourceControls(kind,fields,values,update,disabled):
    designControls(kind,body,content,write,copy,value,change,disabled||body?.readOnly)
  const original=source||copy?excerpt:body?.value??excerpt
  const preview=source?rows(fields,values):text(content)
  return h('section',{className:'entity-entry-page ct-editor ct-full','data-entry-kind':kind,'data-entry-mode':mode},
    h('header',{className:'ct-editActions',ref:anchor},
      h('h2',{className:'ct-editTitle',title:name},(copy?'以此新建':'编辑')+type+' · '+name),actions),
    h('div',{className:'ee-columns ms2-presetGrid'},
      h('div',{className:'ee-stack ms2-presetMain'},
        h('div',{className:'ee-stack ms2-card ms2-form'},
          h('div',{className:'ms2-cardTitle'},h(PI,{name:icons[kind],size:16}),
            copy?'独立设计文档 · 草稿':source?'原文件 · '+(entry.file||entry.key||name):'原设计段落 · 保存后待重新识别'),
          status,missing&&hint('未定位可带入的文案或数值。已按原名称和类型列出待补充项。'),!diff&&controls)),
      h('aside',{className:'ee-stack ms2-presetSide','aria-label':type+'实时预览'},
        h('div',{className:'ms2-liveCard'},h('div',{className:'ms2-liveBody'},
          h('small',{className:'ms2-label'},type+' · 实时预览'),h('strong',null,copy?value.title:name),preview)),
        original&&block('原始设计摘录',text(original)),
        evidence(kind,design?.details),
        fields.length>0&&(source||copy)&&block('原有文案与数值',rows(fields,{})))))
}
